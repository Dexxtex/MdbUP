"""Create/refresh JustWatch collections for the providers mapped to the source.

The JustWatch endpoint identifies providers by a short code (``nfx``, ``prv``),
while the app uses canonical slugs (``netflix``, ``prime-video``). The mapping
below was verified against the live ``packages(country: IT, platform: WEB)``
answer on 2026-11-18: a mapping counts as verified only when **both** the
``shortName`` and the ``technicalName`` match, because name matching is
ambiguous (``Apple TV`` is ``atp``/``appletvplus``, not the Apple TV Store
``itu``; ``Amazon Prime Video`` is not ``Amazon Prime Video with Ads``).

The mapping row stays unique per ``(source, country, external id)``: the
per-media-type ids and flags live in ``metadata`` (``movie_external_id``,
``tv_external_id``, ``movie_verified``, ``tv_verified``), mirroring the TMDb
mapping. JustWatch verifies one package for both types, so the two flags always
agree today; keeping them separate lets a future package split without a
schema change.

One live package request feeds the whole sync: mappings, verification, the
payment profile of every provider and the collection plan. The ``FLATRATE``
assumption is gone: rent/buy/ads providers (Rakuten TV ``wki``) are no longer
skipped, they get collections whose allowed offer types come from a measured
profile (one extra cached request per provider,
:meth:`JustWatchConnector.offer_type_profile`). The same profile derives the
provider ``kind``, so nobody types the payment model by hand.

Upserting a collection only refreshes its metadata and filters: the existing
snapshot chain and ``last_valid_snapshot_id`` are never touched.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.connectors.base import SourceCollection
from app.connectors.justwatch.connector import JustWatchConnector
from app.connectors.registry import create_connector
from app.core.config import Settings
from app.core.logging import get_logger
from app.db.models import Provider
from app.domain.enums import CollectionKind, CollectionOrigin, DateBasis
from app.domain.errors import ValidationError
from app.domain.justwatch import (
    MAPPING_BY_SLUG,
    MAPPING_VERIFIED_AT,
    PROVIDER_MAPPINGS,
    JustWatchProviderMapping,
)
from app.domain.monetization import (
    collection_offer_types,
    derive_provider_kind,
    profile_order,
)
from app.integrations.justwatch.client import JustWatchError
from app.integrations.justwatch.models import JustWatchPackage
from app.repositories import collections as collections_repo
from app.repositories import providers as providers_repo
from app.repositories import sources as sources_repo

logger = get_logger(__name__)

JUSTWATCH_SOURCE_KEY = "justwatch"

_SLUG_SUFFIX = {
    CollectionKind.CATALOG: "",
    CollectionKind.CHART: "-chart",
    CollectionKind.RECENTLY_ADDED: "-new",
    CollectionKind.UPCOMING: "-upcoming",
}

_DESCRIPTION = {
    CollectionKind.CATALOG: "Catalogo JustWatch per il provider in Italia.",
    CollectionKind.CHART: "Classifica JustWatch (rank dell'aggregatore, non Top 10 ufficiale).",
    CollectionKind.RECENTLY_ADDED: "Novità JustWatch (etichette relative, nessuna data).",
    CollectionKind.UPCOMING: "In arrivo su JustWatch (non disponibili, fuori dal catalogo).",
}


@dataclass(frozen=True)
class JustWatchSyncOutcome:
    mappings: int
    collections_created: int
    collections_updated: int
    skipped_providers: tuple[str, ...] = ()
    unverified_providers: tuple[str, ...] = ()
    unmapped_packages: tuple[str, ...] = ()


def sync_collections(
    db: Session,
    settings: Settings,
    *,
    country_code: str = "IT",
    provider_slugs: list[str] | None = None,
) -> JustWatchSyncOutcome:
    """Verify the provider mappings and upsert their collections."""
    source = sources_repo.get_source_by_key(db, JUSTWATCH_SOURCE_KEY)
    if source is None:
        raise ValidationError(
            "Fonte JustWatch non trovata: eseguire prima 'seed-providers'.",
            code="SOURCE_MISSING",
        )

    wanted = provider_slugs or list(MAPPING_BY_SLUG)
    connector = create_connector(db, settings, JUSTWATCH_SOURCE_KEY)
    if not isinstance(connector, JustWatchConnector):
        raise ValidationError(
            "Il connettore JustWatch non è disponibile.", code="CONNECTOR_MISSING"
        )
    try:
        # One live request for the whole sync: every check below reads it.
        packages = list(connector.list_packages(country_code))
        by_short = {package.short_name: package for package in packages}
        verified_slugs: list[str] = []
        unverified: list[str] = []
        verified_external_ids: set[str] = set()
        for slug in wanted:
            mapping = MAPPING_BY_SLUG.get(slug)
            if mapping is None:
                unverified.append(slug)
                continue
            package = by_short.get(mapping.short_name)
            if package is None or not _matches(package, mapping):
                unverified.append(mapping.short_name)
                continue
            verified_slugs.append(slug)
            verified_external_ids.add(mapping.short_name)
        # Measured payment profile, one cached request per verified provider.
        # This replaces the old "no FLATRATE -> skip the provider" rule.
        profiles: dict[str, dict[str, int]] = {}
        for short_name in sorted(verified_external_ids):
            try:
                profiles[short_name] = connector.offer_type_profile(country_code, short_name)
            except JustWatchError as exc:
                logger.warning(
                    "justwatch_payment_profile_failed",
                    package=short_name,
                    error=type(exc).__name__,
                )
                profiles[short_name] = {}
        _upsert_mappings(db, source.id, country_code, verified_slugs, by_short, profiles)
        _apply_provider_kinds(db, verified_slugs, profiles)
        planned = connector.list_collections(
            country_code,
            [package for package in packages if package.short_name in verified_external_ids],
        )
    finally:
        connector.close()

    by_external = _providers_by_external_id(db, source.id, country_code)
    created = 0
    updated = 0
    skipped: list[str] = []
    for collection in planned:
        if collection.provider_external_id not in verified_external_ids:
            continue
        provider = by_external.get(collection.provider_external_id)
        if provider is None:
            if collection.provider_external_id not in skipped:
                skipped.append(collection.provider_external_id)
            continue
        slug = _collection_slug(provider.slug, collection)
        existed = collections_repo.get_collection_by_slug(db, slug) is not None
        package = by_short.get(collection.provider_external_id)
        offer_types = collection_offer_types(
            profiles.get(collection.provider_external_id, {}),
            package.monetization_types if package is not None else None,
        )
        collections_repo.upsert_collection(
            db,
            slug=slug,
            source_id=source.id,
            provider_id=provider.id,
            country_code=country_code,
            media_type=collection.media_type.value,
            kind=collection.kind.value,
            origin=CollectionOrigin.AGGREGATOR.value,
            date_basis=DateBasis.UNKNOWN.value,
            name=collection.name,
            description=_DESCRIPTION[collection.kind],
            source_collection_key=collection.key,
            source_url=None,
            offer_types=offer_types,
            filters={**dict(collection.metadata), "offer_types": offer_types},
            is_active=True,
        )
        if existed:
            updated += 1
        else:
            created += 1
    curated_short_names = {mapping.short_name for mapping in PROVIDER_MAPPINGS}
    return JustWatchSyncOutcome(
        mappings=len(verified_slugs),
        collections_created=created,
        collections_updated=updated,
        skipped_providers=tuple(skipped),
        unverified_providers=tuple(unverified),
        unmapped_packages=tuple(
            sorted(
                package.short_name
                for package in packages
                if package.short_name not in curated_short_names
            )
        ),
    )


def _matches(package: JustWatchPackage | None, mapping: JustWatchProviderMapping) -> bool:
    """A mapping is verified only when shortName and technicalName both match."""
    if package is None:
        return False
    return (
        package.short_name == mapping.short_name
        and (package.technical_name or "").strip().lower() == mapping.technical_name
    )


def _upsert_mappings(
    db: Session,
    source_id: uuid.UUID,
    country_code: str,
    provider_slugs: list[str],
    packages: dict[str, JustWatchPackage],
    profiles: dict[str, dict[str, int]],
) -> int:
    verified_at = datetime.now(UTC).isoformat()
    count = 0
    for slug in provider_slugs:
        mapping = MAPPING_BY_SLUG[slug]
        package = packages[mapping.short_name]
        provider = providers_repo.get_provider_by_slug(db, slug)
        if provider is None:
            continue
        verified = _matches(package, mapping)
        profile = profiles.get(mapping.short_name) or {}
        providers_repo.upsert_mapping(
            db,
            provider_id=provider.id,
            source_id=source_id,
            country_code=country_code,
            external_provider_id=mapping.short_name,
            external_name=package.name,
            is_primary=True,
            is_verified=verified,
            metadata={
                "seed": "app/services/justwatch_collections.py",
                "provider_slug": slug,
                "technical_name": package.technical_name,
                "clear_name": package.name,
                "monetization_types": list(package.monetization_types),
                # Measured, catalog-side truth: titles per offer type, biggest
                # first. ``monetization_types`` above is what the package
                # declares; they disagree on 8 of the 12 biggest IT providers.
                "monetization_profile": dict(profile),
                "verified_at": verified_at,
                "verified_on": MAPPING_VERIFIED_AT,
                # Stesso shortName per entrambi i tipi, ma salvato separatamente
                # come per i mapping TMDb: una riga sola, nessun duplicato.
                "movie_external_id": mapping.short_name,
                "tv_external_id": mapping.short_name,
                "movie_verified": verified,
                "tv_verified": verified,
            },
        )
        count += 1
    return count


def _apply_provider_kinds(
    db: Session,
    provider_slugs: list[str],
    profiles: dict[str, dict[str, int]],
) -> None:
    """Set each provider kind from its measured payment profile.

    The kind used to be a hand-picked label ("SVOD — Abbonamento" in the form).
    It is a property of the catalog, so it is derived: the leading offer type of
    the measured profile decides. A provider with no measurable profile keeps
    whatever the operator or the seed set.
    """
    for slug in provider_slugs:
        mapping = MAPPING_BY_SLUG[slug]
        order = profile_order(profiles.get(mapping.short_name) or {})
        if not order:
            continue
        provider = providers_repo.get_provider_by_slug(db, slug)
        if provider is None:
            continue
        provider.kind = derive_provider_kind(order)
    db.flush()


def _providers_by_external_id(
    db: Session,
    source_id: uuid.UUID,
    country_code: str,
) -> dict[str, Provider]:
    result: dict[str, Provider] = {}
    for mapping in providers_repo.list_mappings(db, source_id=source_id, country_code=country_code):
        provider = providers_repo.get_provider(db, mapping.provider_id)
        if provider is not None:
            result.setdefault(mapping.external_provider_id, provider)
    return result


def _collection_slug(provider_slug: str, collection: SourceCollection) -> str:
    suffix = _SLUG_SUFFIX.get(collection.kind, "")
    return f"{provider_slug}-{collection.media_type.value.lower()}-justwatch{suffix}"
