"""Read-only provider discovery for the manual provider picker.

TMDb and the public JustWatch endpoint are availability sources. TheTVDB is a
metadata catalogue: its streaming companies are offered as an additional
identifier source, never as proof of Italian availability.
"""

from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.logging import get_logger
from app.domain.enums import ContentScope, MediaType
from app.integrations.justwatch.client import JustWatchClient, JustWatchError
from app.integrations.tmdb.client import TMDbClient, TMDbError
from app.services import credentials as credentials_service
from app.services.credentials import CredentialKind

logger = get_logger(__name__)

SUPPORTED_COUNTRY = "IT"
_SOURCE_ORDER = ("tmdb", "justwatch", "tvdb")

# Sample size for the media probe: one page of popularTitles per call.
_MEDIA_PROBE_PAGE_SIZE = 100

# Observed media scope per country: (monotonic timestamp, scopes). The client
# cache dies with the client instance (one per request), so the service keeps
# the probe result alive for the cache TTL. Concurrent catalog opens may probe
# twice (benign: same answer, no lock held during network).
_MEDIA_SCOPE_CACHE: dict[str, tuple[float, dict[str, PackageObservation]]] = {}
_MEDIA_SCOPE_LOCK = threading.Lock()


def clear_media_scope_cache() -> None:
    """Test hook: module state, cleared per test by the settings fixture."""
    with _MEDIA_SCOPE_LOCK:
        _MEDIA_SCOPE_CACHE.clear()


@dataclass(frozen=True)
class PackageObservation:
    """What the probe actually saw of one package in the sampled titles.

    ``offer_types`` are the monetization types observed on its offers (most
    carried first). The declared ``Package.monetizationTypes`` is deliberately
    not merged in: that field diverges from the catalog on 8 of 12 big Italian
    packages (see ``app.domain.monetization``), so the picker filter follows
    the measurement. A package with no observation stays ``unknown`` and the
    picker keeps it visible under every choice.
    """

    scope: ContentScope
    offer_types: tuple[str, ...]


@dataclass(frozen=True)
class SourceDiscovery:
    source_key: str
    status: str
    message: str
    count: int = 0

    def as_dict(self) -> dict[str, object]:
        return {
            "source_key": self.source_key,
            "status": self.status,
            "message": self.message,
            "count": self.count,
        }


@dataclass(frozen=True)
class ProviderCandidate:
    key: str
    name: str
    suggested_slug: str
    sources: tuple[str, ...]
    source_key: str
    tmdb_movie_id: str | None = None
    tmdb_tv_id: str | None = None
    justwatch_short_name: str | None = None
    justwatch_technical_name: str | None = None
    justwatch_monetization_types: tuple[str, ...] = ()
    tvdb_company_id: str | None = None
    logo_url: str | None = None
    country_code: str | None = None
    available_in_country: bool | None = None
    content_scope: ContentScope | None = None
    observed_offer_types: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, object]:
        return {
            "key": self.key,
            "name": self.name,
            "suggested_slug": self.suggested_slug,
            "sources": list(self.sources),
            "source_key": self.source_key,
            "tmdb_movie_id": self.tmdb_movie_id,
            "tmdb_tv_id": self.tmdb_tv_id,
            "justwatch_short_name": self.justwatch_short_name,
            "justwatch_technical_name": self.justwatch_technical_name,
            "justwatch_monetization_types": list(self.justwatch_monetization_types),
            "tvdb_company_id": self.tvdb_company_id,
            "logo_url": self.logo_url,
            "country_code": self.country_code,
            "available_in_country": self.available_in_country,
            "content_scope": self.content_scope,
            "observed_offer_types": list(self.observed_offer_types),
        }


@dataclass(frozen=True)
class ProviderCatalog:
    items: tuple[ProviderCandidate, ...]
    sources: tuple[SourceDiscovery, ...]


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.casefold()).strip("-")
    return slug[:80] or "provider"


def _classify_scope(*, movie: bool, tv: bool) -> ContentScope:
    if movie and tv:
        return ContentScope.BOTH
    if movie:
        return ContentScope.MOVIE
    if tv:
        return ContentScope.TV
    return ContentScope.UNKNOWN


def _collect_offers(page: Any, observed: set[str], type_counts: dict[str, dict[str, int]]) -> int:
    """Record the page's offers; return how many package short names were new."""
    before = len(observed)
    for title in page.titles:
        for offer in title.offers:
            short = offer.package_short_name
            if not short:
                continue
            observed.add(short)
            offer_type = str(offer.monetization_type or "").upper()
            if offer_type:
                counts = type_counts.setdefault(short, {})
                counts[offer_type] = counts.get(offer_type, 0) + 1
    return len(observed) - before


def _probe_media_scope(
    client: JustWatchClient,
    *,
    country: str,
    language: str,
    short_names: frozenset[str],
    max_rounds: int,
) -> dict[str, PackageObservation]:
    """Observe which packages serve films/series and how they monetize them.

    JustWatch has no package-per-media endpoint (measured: ``packages`` is
    media-agnostic), so scope comes from sampling ``popularTitles`` per media:
    one unfiltered page, then filtered pages over the unobserved packages —
    their smaller universe surfaces their own long tail at the top. The same
    pass counts the monetization types on the offers, so the payment filter
    costs no extra calls. Measured live on IT (138 packages, 8 calls): movie
    88, tv 62, both 52, movie-only 36, tv-only 10; the unobserved rest is
    ``unknown`` and the picker keeps it visible under both choices.
    """
    if not short_names:
        return {}
    observed: dict[MediaType, set[str]] = {MediaType.MOVIE: set(), MediaType.SHOW: set()}
    type_counts: dict[str, dict[str, int]] = {}
    for media in (MediaType.MOVIE, MediaType.SHOW):
        try:
            page = client.popular_titles(
                country, language, limit=_MEDIA_PROBE_PAGE_SIZE, object_type=media
            )
            _collect_offers(page, observed[media], type_counts)
            for _ in range(max(0, max_rounds)):
                remaining = short_names - observed[media]
                if not remaining:
                    break
                page = client.popular_titles(
                    country,
                    language,
                    limit=_MEDIA_PROBE_PAGE_SIZE,
                    object_type=media,
                    packages=sorted(remaining),
                )
                if _collect_offers(page, observed[media], type_counts) == 0:
                    break
        except JustWatchError as exc:
            # The catalog stays usable: whatever stayed unobserved is unknown.
            logger.warning(
                "provider_catalog_justwatch_media_probe_failed",
                error=type(exc).__name__,
            )
            break
    observations: dict[str, PackageObservation] = {}
    for name in short_names:
        counts = type_counts.get(name, {})
        observations[name] = PackageObservation(
            scope=_classify_scope(
                movie=name in observed[MediaType.MOVIE],
                tv=name in observed[MediaType.SHOW],
            ),
            offer_types=tuple(
                value for value, _ in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
            ),
        )
    return observations


def _media_scope_cached(
    client: JustWatchClient,
    *,
    country: str,
    settings: Settings,
    short_names: frozenset[str],
) -> dict[str, PackageObservation]:
    key = country.upper()
    with _MEDIA_SCOPE_LOCK:
        hit = _MEDIA_SCOPE_CACHE.get(key)
        if hit and time.monotonic() - hit[0] < settings.justwatch_cache_ttl_seconds:
            return hit[1]
    scopes = _probe_media_scope(
        client,
        country=country,
        language=settings.justwatch_language,
        short_names=short_names,
        max_rounds=settings.justwatch_media_probe_rounds,
    )
    with _MEDIA_SCOPE_LOCK:
        _MEDIA_SCOPE_CACHE[key] = (time.monotonic(), scopes)
    return scopes


def _tmdb_candidates(
    db: Session, settings: Settings, country: str
) -> tuple[list[tuple[str, dict[str, Any]]], SourceDiscovery]:
    try:
        token = credentials_service.get_secret(db, settings, CredentialKind.TMDB)
    except Exception as exc:  # Credentials are optional for discovery.
        logger.info("provider_catalog_tmdb_credential_missing", error=type(exc).__name__)
        return [], SourceDiscovery(
            "tmdb", "MISSING_CREDENTIAL", "Configura la TMDb API key nelle Impostazioni."
        )
    client = TMDbClient(
        token,
        timeout=float(settings.http_timeout_seconds),
        max_retries=settings.http_max_retries,
        backoff_base_seconds=settings.http_backoff_base_ms / 1000,
        backoff_max_seconds=settings.http_backoff_max_ms / 1000,
        jitter_ratio=settings.http_jitter_ratio,
    )
    try:
        movie = {item.provider_id: item for item in client.list_movie_providers(country)}
        tv = {item.provider_id: item for item in client.list_tv_providers(country)}
    except TMDbError as exc:
        logger.warning("provider_catalog_tmdb_failed", error=type(exc).__name__)
        return [], SourceDiscovery("tmdb", "ERROR", "TMDb non ha risposto correttamente.")
    finally:
        client.close()
    rows: list[tuple[str, dict[str, Any]]] = []
    for provider_id in sorted(set(movie) | set(tv)):
        provider = movie.get(provider_id) or tv.get(provider_id)
        assert provider is not None
        logo = f"https://image.tmdb.org/t/p/w92{provider.logo_path}" if provider.logo_path else None
        rows.append(
            (
                provider.name,
                {
                    "source": "tmdb",
                    "tmdb_movie_id": str(movie[provider_id].provider_id)
                    if provider_id in movie
                    else None,
                    "tmdb_tv_id": str(tv[provider_id].provider_id) if provider_id in tv else None,
                    "logo_url": logo,
                    "country_code": country,
                    "available": True,
                    # TMDb states the media directly: the provider is in the
                    # movie list, the tv list, or both.
                    "content_scope": _classify_scope(
                        movie=provider_id in movie, tv=provider_id in tv
                    ),
                },
            )
        )
    return rows, SourceDiscovery("tmdb", "OK", "Provider TMDb per il paese.", len(rows))


def _justwatch_candidates(
    settings: Settings, country: str
) -> tuple[list[tuple[str, dict[str, Any]]], SourceDiscovery]:
    client = JustWatchClient(
        settings.justwatch_base_url,
        timeout=float(settings.http_timeout_seconds),
        max_retries=settings.http_max_retries,
        backoff_base_seconds=settings.http_backoff_base_ms / 1000,
        backoff_max_seconds=settings.http_backoff_max_ms / 1000,
        jitter_ratio=settings.http_jitter_ratio,
        min_interval_seconds=settings.justwatch_min_interval_ms / 1000,
        cache_ttl_seconds=settings.justwatch_cache_ttl_seconds,
        cache_max_entries=settings.justwatch_cache_max_entries,
        redis_url=settings.redis_url,
    )
    try:
        # Coverage gate: ``packages`` returns a fallback set even for countries
        # with no locale, so the endpoint's own locale list decides. One cached
        # call; without it, 111 ISO codes would show 5 phantom providers each.
        covered = client.list_locale_countries()
        if country.upper() not in covered:
            return [], SourceDiscovery(
                "justwatch",
                "UNSUPPORTED_COUNTRY",
                "JustWatch non copre questo paese.",
                0,
            )
        packages = client.list_packages(country)
        short_names = frozenset(package.short_name for package in packages)
        # Per-package observation from the probe (cached per country): media
        # scope plus the monetization types seen on its offers.
        observations = _media_scope_cached(
            client, country=country, settings=settings, short_names=short_names
        )
    except JustWatchError as exc:
        logger.warning("provider_catalog_justwatch_failed", error=type(exc).__name__)
        return [], SourceDiscovery("justwatch", "ERROR", "JustWatch non ha risposto correttamente.")
    finally:
        client.close()
    rows = []
    for package in packages:
        observation = observations.get(package.short_name)
        rows.append(
            (
                package.name,
                {
                    "source": "justwatch",
                    "justwatch_short_name": package.short_name,
                    "justwatch_technical_name": package.technical_name,
                    "justwatch_monetization_types": tuple(package.monetization_types),
                    "country_code": country,
                    "available": True,
                    "content_scope": observation.scope if observation else ContentScope.UNKNOWN,
                    "observed_offer_types": observation.offer_types if observation else (),
                },
            )
        )
    return rows, SourceDiscovery("justwatch", "OK", "Package JustWatch per il paese.", len(rows))


def _tvdb_candidates(
    db: Session, settings: Settings
) -> tuple[list[tuple[str, dict[str, Any]]], SourceDiscovery]:
    """TVDB is manual/search-only: it has no streaming company listing endpoint."""
    try:
        credentials_service.get_secret(db, settings, CredentialKind.TVDB)
    except Exception as exc:  # Credentials are optional for discovery.
        logger.info("provider_catalog_tvdb_credential_missing", error=type(exc).__name__)
        return [], SourceDiscovery(
            "tvdb", "MISSING_CREDENTIAL", "Configura la TheTVDB API key nelle Impostazioni."
        )
    return [], SourceDiscovery(
        "tvdb",
        "MANUAL_ONLY",
        "TheTVDB non espone un elenco streaming: cerca per nome o inserisci il Company ID.",
        0,
    )


def _candidate_from_row(
    name: str,
    row: dict[str, Any],
    *,
    country: str,
    slug: str,
) -> ProviderCandidate:
    source = str(row.get("source") or "")
    if source == "tmdb":
        key = f"tmdb:{row.get('tmdb_movie_id') or row.get('tmdb_tv_id')}"
    elif source == "justwatch":
        key = f"justwatch:{row.get('justwatch_short_name') or _slugify(name)}"
    else:
        key = f"tvdb:{row.get('tvdb_company_id') or _slugify(name)}"
    return ProviderCandidate(
        key=key,
        name=name,
        suggested_slug=slug,
        sources=(source,),
        source_key=source,
        tmdb_movie_id=row.get("tmdb_movie_id"),
        tmdb_tv_id=row.get("tmdb_tv_id"),
        justwatch_short_name=row.get("justwatch_short_name"),
        justwatch_technical_name=row.get("justwatch_technical_name"),
        justwatch_monetization_types=tuple(row.get("justwatch_monetization_types") or ()),
        tvdb_company_id=row.get("tvdb_company_id"),
        logo_url=row.get("logo_url"),
        country_code=country if row.get("available") is True else None,
        available_in_country=row.get("available"),
        content_scope=row.get("content_scope"),
        observed_offer_types=tuple(row.get("observed_offer_types") or ()),
    )


def discover_providers(
    db: Session, settings: Settings, *, country: str = SUPPORTED_COUNTRY
) -> ProviderCatalog:
    """Return candidates grouped by source, never merged across sources.

    A TMDb row and a JustWatch row for the same service are two distinct
    choices: the operator decides which mapping to configure. This keeps the
    provenance visible and prevents a discovered name from silently becoming a
    cross-source claim.
    """
    source_rows: list[tuple[str, dict[str, Any]]] = []
    statuses: list[SourceDiscovery] = []
    for rows, status in (
        _tmdb_candidates(db, settings, country),
        _justwatch_candidates(settings, country),
        _tvdb_candidates(db, settings),
    ):
        source_rows.extend(rows)
        statuses.append(status)

    used_slugs: set[str] = set()
    used_names: set[str] = set()
    items: list[ProviderCandidate] = []
    for name, row in sorted(
        source_rows,
        key=lambda item: (
            _SOURCE_ORDER.index(str(item[1].get("source") or "tvdb")),
            item[0].casefold(),
        ),
    ):
        base = _slugify(name)
        slug = base
        if base in used_names:
            source = str(row.get("source") or "provider")
            slug = f"{base}-{source}"
        suffix = 2
        while slug in used_slugs:
            slug = f"{base}-{suffix}"
            suffix += 1
        used_slugs.add(slug)
        used_names.add(base)
        items.append(_candidate_from_row(name, row, country=country, slug=slug))
    return ProviderCatalog(items=tuple(items), sources=tuple(statuses))
