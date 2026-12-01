"""Provider seed: the Italian providers and their movie/TV TMDb mapping metadata."""

from __future__ import annotations

from app.domain.enums import SourceStatus
from app.services.seed import PROVIDER_SEED, SOURCE_SEED, TMDB_PROVIDER_SEED

# Providers requested for the Phase 7 expansion; they must already be seeded
# with verified TMDb ids (no invented identifiers).
EXPECTED_PROVIDERS = {
    "prime-video": ("119", "119"),
    "disney-plus": ("337", "337"),
    "now": ("39", "39"),
    "paramount-plus": ("531", "531"),
    "raiplay": ("222", "222"),
}

# Infinity+ has no TV coverage in Italy: the movie id is the only mapping.
MOVIE_ONLY_PROVIDERS = {"infinity-plus"}

# Marketplace providers added on 2026-11-30: JustWatch-driven by design, no
# TMDb watch-provider id (the operator can add one later via the catalog).
JUSTWATCH_ONLY_PROVIDERS = {"amazon-video", "apple-tv-store", "chili", "plex"}


def test_seed_contains_the_phase7_providers() -> None:
    slugs = {seed.slug for seed in PROVIDER_SEED}
    assert set(EXPECTED_PROVIDERS) <= slugs


def test_expected_providers_keep_their_tmdb_ids() -> None:
    mappings = {seed.slug: seed for seed in TMDB_PROVIDER_SEED}
    for slug, (movie_id, tv_id) in EXPECTED_PROVIDERS.items():
        assert mappings[slug].external_id == movie_id
        assert mappings[slug].tv_external_id == tv_id


def test_seed_contains_the_combined_local_source() -> None:
    sources = {seed.key: seed for seed in SOURCE_SEED}
    combined = sources["combined"]
    assert combined.name == "Combinata locale"
    assert combined.status is SourceStatus.OK
    assert combined.origin_default.value == "CUSTOM"
    assert combined.capabilities["catalog"] is True
    assert combined.capabilities["combined_local"] is True
    assert combined.requires_contract is False


def test_every_provider_has_at_least_one_mapping_source() -> None:
    """TMDb ids or a JustWatch mapping: a provider with neither has no sync."""
    providers = {seed.slug for seed in PROVIDER_SEED}
    tmdb = {seed.slug for seed in TMDB_PROVIDER_SEED}
    from app.domain.justwatch import PROVIDER_MAPPINGS

    justwatch = {mapping.slug for mapping in PROVIDER_MAPPINGS}

    assert providers == tmdb | justwatch | (providers - tmdb - justwatch)
    assert not providers - tmdb - justwatch, "provider senza alcuna mappa"
    assert providers - tmdb == JUSTWATCH_ONLY_PROVIDERS
    assert justwatch >= JUSTWATCH_ONLY_PROVIDERS


def test_tmdb_mappings_are_complete_where_present() -> None:
    """Every TMDb mapping carries a movie id, and a TV id unless movie-only."""
    for seed in TMDB_PROVIDER_SEED:
        assert seed.external_id.isdigit(), f"{seed.slug}: id film TMDb mancante"
        if seed.slug in MOVIE_ONLY_PROVIDERS:
            assert seed.tv_external_id is None, f"{seed.slug}: nessuna copertura TV attesa"
        else:
            assert seed.tv_external_id is not None, f"{seed.slug}: id serie TMDb mancante"
            assert seed.tv_external_id.isdigit(), f"{seed.slug}: id serie TMDb non numerico"


def test_seed_installs_the_verified_justwatch_mappings(db, seeded) -> None:
    from sqlalchemy import select

    from app.db.models import ProviderMapping
    from app.db.session import get_session_factory
    from app.repositories import sources as sources_repo

    session = get_session_factory()()
    try:
        from app.domain.justwatch import PROVIDER_MAPPINGS

        source = sources_repo.get_source_by_key(session, "justwatch")
        assert source is not None
        mappings = session.scalars(
            select(ProviderMapping).where(ProviderMapping.source_id == source.id)
        ).all()
        assert len(mappings) == len(PROVIDER_MAPPINGS) == 16
        assert all(mapping.is_verified for mapping in mappings)
        assert {mapping.external_provider_id for mapping in mappings} >= {"nfx", "prv", "dnp"}
    finally:
        session.close()
