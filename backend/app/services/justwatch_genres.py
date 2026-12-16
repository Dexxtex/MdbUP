"""JustWatch categories (genres) read live from the public endpoint.

The ``genres`` query is the only source of truth. The *value* is measured, not
assumed: ``TitleFilter.genres`` accepts the ``shortName`` (``act``), while the
technical name (``action``) and the localized slug (``azione-e-avventura``) are
rejected with ``genre not found``. The API therefore hands out short names and
validates input against the live list instead of keeping a copy that can drift
from the source.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.core.config import Settings
from app.domain.errors import ValidationError
from app.integrations.justwatch.client import JustWatchClient, JustWatchError


@dataclass(frozen=True)
class JustWatchGenre:
    """One category as the endpoint returns it."""

    short_name: str
    name: str
    technical_name: str | None = None
    slug: str | None = None


def _client(settings: Settings) -> JustWatchClient:
    return JustWatchClient(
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


def list_genres(settings: Settings, *, language: str | None = None) -> list[JustWatchGenre]:
    """Localized categories from the live endpoint (never a local copy)."""
    client = _client(settings)
    try:
        rows = client.list_genres(language or settings.justwatch_language)
    except JustWatchError as exc:
        raise ValidationError(
            "Impossibile leggere le categorie JustWatch in questo momento: riprova.",
            code="JUSTWATCH_GENRES_UNAVAILABLE",
            details={"reason": type(exc).__name__},
        ) from exc
    finally:
        client.close()
    genres: list[JustWatchGenre] = []
    for row in rows:
        short = str(row.get("shortName") or "").strip()
        if not short:
            continue
        genres.append(
            JustWatchGenre(
                short_name=short,
                name=str(row.get("translation") or row.get("slug") or short),
                technical_name=row.get("technicalName") or None,
                slug=row.get("slug") or None,
            )
        )
    if not genres:
        raise ValidationError(
            "JustWatch non ha restituito categorie: nessun filtro da validare.",
            code="JUSTWATCH_GENRES_UNAVAILABLE",
        )
    return genres


def canonical_genres(settings: Settings, values: list[str]) -> list[str]:
    """Validate the requested categories against the live list; return short names.

    Accepts whatever the endpoint or the UI may send (short name, technical
    name, localized slug, translated label) and stores the only spelling the
    title filter honours.
    """
    requested = [str(value).strip() for value in values if str(value).strip()]
    if not requested:
        return []
    genres = list_genres(settings)
    lookup: dict[str, str] = {}
    for genre in genres:
        for key in (genre.short_name, genre.technical_name, genre.slug, genre.name):
            if key:
                lookup[str(key).casefold()] = genre.short_name
    resolved: list[str] = []
    invalid: list[str] = []
    for raw in requested:
        short = lookup.get(raw.casefold())
        if short is None:
            invalid.append(raw)
        elif short not in resolved:
            resolved.append(short)
    if invalid:
        raise ValidationError(
            "Categoria JustWatch non riconosciuta.",
            code="JUSTWATCH_GENRE_UNKNOWN",
            details={"invalid": invalid, "allowed": [genre.short_name for genre in genres]},
        )
    return resolved
