"""Title search across the configured sources (TMDb and TVDB).

TMDb returns movies and shows with a TMDb id and a poster; TVDB returns series
with a TVDB id and a poster. Nothing is persisted: the search only feeds the
"add to static collection" flow, which then calls ``POST /collections/{id}/items``
with the identifiers. Missing credentials surface as ``CREDENTIAL_MISSING``.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.domain.enums import MediaType
from app.domain.errors import ValidationError
from app.integrations.justwatch.client import JustWatchClient, JustWatchError
from app.integrations.tmdb.client import TMDbClient
from app.services import credentials as credentials_service
from app.services import tvdb as tvdb_service
from app.services.credentials import CredentialKind

TMDB_POSTER_BASE = "https://image.tmdb.org/t/p/w300"


JW_POSTER_BASE = "https://images.justwatch.com"


@dataclass(frozen=True)
class SearchItem:
    source: str
    title: str
    media_type: str | None = None
    tmdb_id: int | None = None
    imdb_id: str | None = None
    tvdb_id: int | None = None
    year: int | None = None
    overview: str | None = None
    poster_url: str | None = None


def _poster_path(raw: dict[str, object]) -> str | None:
    value = raw.get("poster_path")
    if isinstance(value, str) and value:
        return f"{TMDB_POSTER_BASE}{value}"
    return None


def search_tmdb(
    db: Session,
    settings: Settings,
    *,
    query: str,
    media_type: str,
    page: int = 1,
) -> tuple[list[SearchItem], int]:
    token = credentials_service.get_secret(db, settings, CredentialKind.TMDB)
    client = TMDbClient(
        token,
        timeout=float(settings.http_timeout_seconds),
        max_retries=settings.http_max_retries,
        backoff_base_seconds=settings.http_backoff_base_ms / 1000,
        backoff_max_seconds=settings.http_backoff_max_ms / 1000,
        jitter_ratio=settings.http_jitter_ratio,
    )
    try:
        result = client.search(MediaType(media_type), query, page)
    finally:
        client.close()
    items = [
        SearchItem(
            source="tmdb",
            media_type=media_type,
            tmdb_id=item.tmdb_id,
            title=item.title,
            year=item.release_year,
            overview=item.overview,
            poster_url=_poster_path(item.raw or {}),
        )
        for item in result.items
    ]
    return items, result.total_results


def search_tvdb(db: Session, settings: Settings, *, query: str) -> list[SearchItem]:
    rows = tvdb_service.search_series(db, settings, query)
    items: list[SearchItem] = []
    for row in rows:
        try:
            tvdb_id = int(row.item_id)
        except (TypeError, ValueError):
            continue
        year: int | None = None
        if row.year and str(row.year).strip().isdigit():
            year = int(str(row.year).strip())
        items.append(
            SearchItem(
                source="tvdb",
                media_type=MediaType.SHOW.value,
                tvdb_id=tvdb_id,
                title=row.name,
                year=year,
                overview=row.overview,
                poster_url=row.image,
            )
        )
    return items


def _justwatch_poster(template: str | None) -> str | None:
    """Resolve the API poster template (``{profile}``/``{format}`` placeholders)."""
    if not template:
        return None
    return f"{JW_POSTER_BASE}{template}".replace("{profile}", "s166").replace("{format}", "jpg")


def search_justwatch(
    settings: Settings,
    *,
    query: str,
    country: str = "IT",
    media_type: str | None = None,
    first: int = 20,
) -> tuple[list[SearchItem], int]:
    """Free-text JustWatch search: mixed movies and shows, no credential needed."""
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
        page = client.search_titles(query, country, settings.justwatch_language, first=first)
    except JustWatchError as exc:
        raise ValidationError(
            "JustWatch non ha risposto alla ricerca: riprova.",
            code="JUSTWATCH_SEARCH_UNAVAILABLE",
            details={"reason": type(exc).__name__},
        ) from exc
    finally:
        client.close()
    items = [
        SearchItem(
            source="justwatch",
            media_type=item.media_type.value,
            tmdb_id=item.tmdb_id,
            imdb_id=item.imdb_id,
            title=item.title,
            year=item.year,
            poster_url=_justwatch_poster(item.poster_template),
        )
        for item in page.items
        if media_type is None or item.media_type.value == media_type
    ]
    return items, (len(items) if media_type is not None else page.total)
