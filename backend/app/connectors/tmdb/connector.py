"""TMDb source connector.

TMDb exposes *current* availability only: there is no provider add date, so
every collection is ``AGGREGATOR`` with ``date_basis=UNKNOWN`` and
``source_date_created=None``.

Discover is capped at 500 pages and, sorted by popularity, re-ranks between
page requests: the same title lands on two pages while another never appears
(measured on MUBI IT: 49 duplicates and 49 missing titles on 503). The walk is
therefore done with a deterministic sort over release-year partitions (see
:mod:`app.connectors.year_ranges`), and the collected set is ordered locally by
the collection's configured sort before being served page by page.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime

from app.connectors.base import (
    ConnectorCapabilities,
    HealthStatus,
    NormalizedItem,
    Page,
    RawItem,
    SourceCollection,
    SourceProvider,
)
from app.domain.enums import (
    CollectionKind,
    CollectionOrigin,
    DateBasis,
    MediaType,
    OfferType,
)
from app.integrations.tmdb.client import TMDbClient
from app.integrations.tmdb.models import TMDbDiscoverItem, TMDbDiscoverPage, TMDbProvider

MAX_DISCOVER_PAGES = 500
TMDB_SOURCE_KEY = "tmdb"
# TMDb discover has a fixed page size of 20.
DISCOVER_PAGE_SIZE = 20
# A single deterministic walk is trusted up to this many items (~20 pages).
# Bigger catalogues are split into release-year ranges: popularity lists drift
# between page requests, and smaller queries keep any drift out of the snapshot.
RANGE_SPLIT_ITEMS = 400
MIN_YEAR = 1870
# Deterministic sort used for the *fetch*: the configured sort (popularity) is
# applied locally afterwards, so the imported order does not change.
STABLE_SORT = {MediaType.MOVIE: "title.asc", MediaType.SHOW: "name.asc"}

CAPABILITIES = ConnectorCapabilities(
    catalog=True,
    recently_added=False,
    upcoming=False,
    charts=False,
    ordering=False,
    added_dates=False,
    seasons_episodes=True,
    full_pagination=False,
    data_export=False,
    requires_credentials=True,
    requires_contract=False,
    max_page_size=20,
    notes="Aggregatore: nessuna data di aggiunta, cap 500 pagine, flatrate.",
)

_FLATRATE = frozenset({OfferType.FLATRATE.value})


class TMDbConnector:
    """``SourceConnector`` implementation backed by :class:`TMDbClient`."""

    key = TMDB_SOURCE_KEY
    capabilities = CAPABILITIES

    def __init__(self, client: TMDbClient, *, max_year: int | None = None) -> None:
        self._client = client
        self._max_year = max_year or datetime.now(UTC).year + 2
        self._plans: dict[tuple[object, ...], tuple[tuple[RawItem, ...], dict[str, object]]] = {}

    def healthcheck(self) -> HealthStatus:
        return self._client.healthcheck()

    def list_providers(self, country_code: str = "IT") -> Sequence[SourceProvider]:
        providers: dict[int, TMDbProvider] = {}
        for provider in self._client.list_movie_providers(country_code):
            providers.setdefault(provider.provider_id, provider)
        for provider in self._client.list_tv_providers(country_code):
            providers.setdefault(provider.provider_id, provider)
        ordered = sorted(
            providers.values(),
            key=lambda item: (item.display_priority or 10_000, item.name.lower()),
        )
        return [
            SourceProvider(
                external_id=str(provider.provider_id),
                name=provider.name,
                country_code=country_code,
            )
            for provider in ordered
        ]

    def list_collections(self, country_code: str = "IT") -> Sequence[SourceCollection]:
        collections: list[SourceCollection] = []
        for provider in self.list_providers(country_code):
            for media_type in (MediaType.MOVIE, MediaType.SHOW):
                collections.append(self._build_collection(provider, media_type, country_code))
        return collections

    def _build_collection(
        self,
        provider: SourceProvider,
        media_type: MediaType,
        country_code: str,
    ) -> SourceCollection:
        label = "Film" if media_type is MediaType.MOVIE else "Serie"
        return SourceCollection(
            key=f"{provider.external_id}:{media_type.value}",
            name=f"{provider.name} — {label}",
            provider_external_id=provider.external_id,
            media_type=media_type,
            kind=CollectionKind.CATALOG,
            origin=CollectionOrigin.AGGREGATOR,
            date_basis=DateBasis.UNKNOWN,
            source_url=None,
            metadata={
                "provider_id": int(provider.external_id),
                "media_type": media_type.value,
                "offer_types": sorted(_FLATRATE),
                "watch_region": country_code,
            },
        )

    def fetch_collection_page(
        self,
        collection: SourceCollection,
        cursor: str | None,
        page_size: int,
    ) -> Page:
        """Serve the catalog page by page from the deduplicated, sorted plan.

        The remote walk is year-partitioned and deterministically sorted (see
        ``_discover_all``); pages here are slices of that plan, so cursor and page
        size never take part in how TMDb is queried.
        """
        size = max(1, min(page_size or DISCOVER_PAGE_SIZE, DISCOVER_PAGE_SIZE))
        offset = _parse_cursor(cursor)
        items, meta = self._plan(collection)
        window = items[offset : offset + size]
        next_offset = offset + len(window)
        has_more = bool(window) and next_offset < len(items)
        total_pages = (len(items) + size - 1) // size if items else None
        return Page(
            items=window,
            next_cursor=str(next_offset) if has_more else None,
            total_pages=total_pages,
            total_items=len(items),
            raw=dict(meta),
        )

    def _plan(self, collection: SourceCollection) -> tuple[tuple[RawItem, ...], dict[str, object]]:
        key = _plan_key(collection)
        cached = self._plans.get(key)
        if cached is not None:
            return cached
        provider_id = _provider_id(collection)
        country = str(collection.metadata.get("watch_region") or "IT")
        genres = _genre_ids(collection)
        filters = collection.metadata.get("filters")
        sort_by = (
            str(filters.get("sort_by"))
            if isinstance(filters, dict) and filters.get("sort_by")
            else "popularity.desc"
        )
        discovered, meta = self._discover_all(collection.media_type, provider_id, country, genres)
        ordered = _ordered(discovered, sort_by)
        items = tuple(
            RawItem(
                source_item_id=str(item.tmdb_id),
                media_type=item.media_type,
                title=item.title,
                year=item.release_year,
                tmdb_id=item.tmdb_id,
                imdb_id=None,
                source_date_created=None,
                offer_types=_FLATRATE,
                source_payload=dict(item.raw),
            )
            for item in ordered
        )
        meta = {**meta, "sort_by": sort_by, "items": len(items)}
        plan = (items, meta)
        self._plans[key] = plan
        return plan

    def _discover_all(
        self,
        media_type: MediaType,
        provider_id: int,
        country: str,
        genres: list[int] | None,
    ) -> tuple[list[TMDbDiscoverItem], dict[str, object]]:
        """Collect every item once, walking year ranges when the catalogue is big.

        A catalogue up to ``RANGE_SPLIT_ITEMS`` is walked in one pass without a
        date filter: titles with no release date stay in. Above that, the walk
        is partitioned by release year, each leaf deterministically sorted, so
        no query runs long enough for TMDb's popularity re-ranking to make pages
        overlap, and the 500-page cap of a single query is never reached.
        """
        stable_sort = STABLE_SORT.get(media_type, "title.asc")
        collected: dict[int, TMDbDiscoverItem] = {}
        probe = self._discover(media_type, provider_id, country, 1, genres, stable_sort, None)
        if probe.total_results <= RANGE_SPLIT_ITEMS:
            self._absorb(collected, probe)
            for page_number in range(2, _reachable_pages(probe) + 1):
                self._absorb(
                    collected,
                    self._discover(
                        media_type, provider_id, country, page_number, genres, stable_sort, None
                    ),
                )
            return list(collected.values()), {"ranges": [], "truncated": False}

        pending: list[tuple[int, int]] = [(MIN_YEAR, self._max_year)]
        ranges: list[list[int]] = []
        truncated = False
        while pending:
            lo, hi = pending.pop(0)
            first = self._discover(
                media_type, provider_id, country, 1, genres, stable_sort, (lo, hi)
            )
            if first.total_results > RANGE_SPLIT_ITEMS and lo < hi:
                mid = (lo + hi) // 2
                pending[:0] = [(lo, mid), (mid + 1, hi)]
                continue
            if first.total_pages > MAX_DISCOVER_PAGES:
                # Un solo anno oltre il tetto dell'endpoint: il resto non è
                # raggiungibile e va dichiarato, non nascosto.
                truncated = True
            ranges.append([lo, hi, first.total_results])
            self._absorb(collected, first)
            for page_number in range(2, _reachable_pages(first) + 1):
                self._absorb(
                    collected,
                    self._discover(
                        media_type,
                        provider_id,
                        country,
                        page_number,
                        genres,
                        stable_sort,
                        (lo, hi),
                    ),
                )
        return list(collected.values()), {"ranges": ranges, "truncated": truncated}

    def _discover(
        self,
        media_type: MediaType,
        provider_id: int,
        country: str,
        page: int,
        genres: list[int] | None,
        sort_by: str,
        year_range: tuple[int, int] | None,
    ) -> TMDbDiscoverPage:
        if media_type is MediaType.MOVIE:
            return self._client.discover_movies(
                provider_id, country, page, genres, sort_by, year_range
            )
        return self._client.discover_tv(provider_id, country, page, genres, sort_by, year_range)

    @staticmethod
    def _absorb(target: dict[int, TMDbDiscoverItem], page: TMDbDiscoverPage) -> None:
        for item in page.items:
            target.setdefault(item.tmdb_id, item)

    def normalize_item(self, raw: RawItem) -> NormalizedItem:
        return NormalizedItem(
            media_type=raw.media_type,
            tmdb_id=raw.tmdb_id,
            imdb_id=raw.imdb_id,
            title=raw.title,
            year=raw.year,
            offer_types=frozenset(raw.offer_types or _FLATRATE),
            source_date_created=None,
            date_basis=DateBasis.UNKNOWN,
            raw=dict(raw.source_payload),
        )

    def close(self) -> None:
        self._plans.clear()
        self._client.close()


def _parse_cursor(cursor: str | None) -> int:
    """Item offset inside the plan; garbage starts from the beginning."""
    if cursor is None:
        return 0
    try:
        return max(0, int(cursor))
    except (TypeError, ValueError):
        return 0


def _reachable_pages(page: TMDbDiscoverPage) -> int:
    """Pages of one discover query that can actually be requested."""
    return max(0, min(page.total_pages, MAX_DISCOVER_PAGES))


def _plan_key(collection: SourceCollection) -> tuple[object, ...]:
    filters = collection.metadata.get("filters")
    genres = _genre_ids(collection)
    sort_by = (
        str(filters.get("sort_by"))
        if isinstance(filters, dict) and filters.get("sort_by")
        else "popularity.desc"
    )
    return (
        collection.key,
        _provider_id(collection),
        collection.media_type.value,
        str(collection.metadata.get("watch_region") or "IT"),
        tuple(genres or ()),
        sort_by,
    )


def _as_float(value: object) -> float:
    return float(value) if isinstance(value, (int, float)) else 0.0


def _measure(item: TMDbDiscoverItem, field: str) -> float | str:
    raw = item.raw or {}
    if field in {"title", "name"}:
        return (item.title or "").casefold()
    if field in {"release_date", "primary_release_date", "first_air_date"}:
        return str(raw.get("release_date") or raw.get("first_air_date") or "")
    if field == "vote_average":
        return _as_float(raw.get("vote_average"))
    if field == "vote_count":
        return _as_float(raw.get("vote_count"))
    return _as_float(item.popularity)


def _ordered(items: Sequence[TMDbDiscoverItem], sort_by: str) -> list[TMDbDiscoverItem]:
    """Order the collected set by the collection's sort, ties by TMDb id.

    The fetch itself is deterministically sorted (``title.asc``/``name.asc``);
    this restores the configured order (popularity by default) without ever
    paginating by it. Unknown fields fall back to popularity.
    """
    field, _, direction = sort_by.partition(".")
    ascending = direction == "asc"
    by_id = sorted(items, key=lambda item: item.tmdb_id)
    return sorted(by_id, key=lambda item: _measure(item, field), reverse=not ascending)


def _genre_ids(collection: SourceCollection) -> list[int] | None:
    filters = collection.metadata.get("filters") or {}
    raw = filters.get("with_genres") if isinstance(filters, dict) else None
    if raw is None:
        return None
    values = raw if isinstance(raw, (list, tuple)) else str(raw).split(",")
    parsed: list[int] = []
    for value in values:
        try:
            genre_id = int(value)
        except (TypeError, ValueError):
            continue
        if genre_id > 0:
            parsed.append(genre_id)
    return parsed or None


def _provider_id(collection: SourceCollection) -> int:
    raw = collection.metadata.get("provider_id", collection.provider_external_id)
    try:
        return int(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"provider_id TMDb non valido per la collezione '{collection.key}'."
        ) from exc
