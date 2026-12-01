"""JustWatch collection sync: mappings, per-provider collections, idempotency."""

from __future__ import annotations

import json

import httpx
import respx
from sqlalchemy import func, select

from app.db.models import Collection, Provider, ProviderMapping
from app.db.session import session_scope
from app.repositories import sources as sources_repo
from app.services import justwatch_collections

BASE = "https://apis.justwatch.com/graphql"

_PACKAGES = [
    {
        "shortName": "nfx",
        "technicalName": "netflix",
        "clearName": "Netflix",
        "monetizationTypes": ["FLATRATE"],
    },
    {
        "shortName": "prv",
        "technicalName": "amazonprimevideo",
        "clearName": "Amazon Prime Video",
        "monetizationTypes": ["FLATRATE", "FREE"],
    },
    {
        "shortName": "dnp",
        "technicalName": "disneyplus",
        "clearName": "Disney Plus",
        "monetizationTypes": ["FLATRATE"],
    },
    # Verified, without FLATRATE: it now gets collections like everybody else.
    {
        "shortName": "wki",
        "technicalName": "wuaki",
        "clearName": "Rakuten TV",
        "monetizationTypes": ["ADS", "BUY", "RENT"],
    },
    # Unmapped on purpose: must be reported, never guessed.
    {"shortName": "zzz", "technicalName": "zzz", "clearName": "Unknown", "monetizationTypes": []},
]


#: Measured catalogue-side profile per package, one entry per title.
_PROFILE = {
    "nfx": ("FLATRATE", "FLATRATE"),
    "prv": ("FLATRATE", "FLATRATE", "FREE"),
    "dnp": ("FLATRATE",),
    "wki": ("RENT", "RENT", "BUY"),
}


# The four marketplaces added on 2026-11-30: declared capability and top-100
# measured sample per package.
_MARKETPLACE_PACKAGES = [
    {
        "shortName": "amz",
        "technicalName": "amazon",
        "clearName": "Amazon Video",
        "monetizationTypes": ["BUY", "RENT"],
    },
    {
        "shortName": "itu",
        "technicalName": "itunes",
        "clearName": "Apple TV Store",
        "monetizationTypes": ["BUY", "FLATRATE", "FREE", "RENT"],
    },
    {
        "shortName": "chi",
        "technicalName": "chili",
        "clearName": "CHILI",
        "monetizationTypes": ["BUY", "RENT"],
    },
    {
        "shortName": "plx",
        "technicalName": "plex",
        "clearName": "Plex",
        "monetizationTypes": ["ADS", "RENT"],
    },
]

_MARKETPLACE_PROFILES = {
    "amz": ("BUY", "BUY", "RENT"),
    "itu": ("BUY", "RENT"),
    "chi": ("RENT", "RENT", "BUY"),
    "plx": ("ADS",),
}


def _profile_payload(packages: list[str]) -> dict:
    short_name = packages[0] if packages else ""
    types = _PROFILE.get(short_name, ())
    edges = [
        {
            "node": {
                "id": f"{short_name}-{index}",
                "objectType": "MOVIE",
                "content": {
                    "title": f"{short_name} title {index}",
                    "originalReleaseYear": 2020,
                    "fullPath": f"/it/movie/{short_name}-{index}",
                    "runtime": 100,
                    "externalIds": {"imdbId": None, "tmdbId": 1000 + index},
                },
                "offers": [
                    {
                        "monetizationType": monetization,
                        "presentationType": "HD",
                        "standardWebURL": "https://example.invalid/watch",
                        "package": {"clearName": short_name, "shortName": short_name},
                    }
                ],
            }
        }
        for index, monetization in enumerate(types)
    ]
    return {
        "data": {
            "popularTitles": {
                "totalCount": len(edges),
                "pageInfo": {"hasNextPage": False, "endCursor": None},
                "edges": edges,
            }
        }
    }


def _mock_packages() -> None:
    """Answer both calls the sync makes: the package list and the profile page."""

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode() or "{}")
        query = str(payload.get("query") or "")
        variables = payload.get("variables") or {}
        if "popularTitles" in query:
            packages = (variables.get("filter") or {}).get("packages") or []
            return httpx.Response(200, json=_profile_payload([str(value) for value in packages]))
        return httpx.Response(200, json={"data": {"packages": _PACKAGES}})

    respx.post(BASE).mock(side_effect=handler)


@respx.mock
def test_sync_creates_mappings_and_collections(db, seeded, app_settings) -> None:
    _mock_packages()
    with session_scope() as session:
        outcome = justwatch_collections.sync_collections(session, app_settings)

    # Four packages verify (shortName + technicalName), Rakuten included: the
    # old "no FLATRATE -> no collections" rule is gone.
    assert outcome.mappings == 4
    assert outcome.collections_created == 4 * 8
    assert outcome.collections_updated == 0
    assert outcome.skipped_providers == ()
    assert "zzz" in outcome.unmapped_packages

    with session_scope() as session:
        source = session.scalar(select(Collection.source_id).limit(1))
        assert source is not None
        mappings = session.scalar(
            select(func.count())
            .select_from(ProviderMapping)
            .where(ProviderMapping.external_provider_id.in_(["nfx", "prv", "dnp"]))
        )
        assert mappings == 3
        netflix_mapping = session.scalar(
            select(ProviderMapping).where(ProviderMapping.external_provider_id == "nfx")
        )
        assert netflix_mapping is not None
        assert netflix_mapping.is_verified is True
        metadata = netflix_mapping.metadata_json
        assert metadata["technical_name"] == "netflix"
        assert metadata["clear_name"] == "Netflix"
        assert metadata["monetization_types"] == ["FLATRATE"]
        assert metadata["verified_at"]
        assert metadata["movie_external_id"] == "nfx"
        assert metadata["tv_external_id"] == "nfx"
        assert metadata["movie_verified"] is True
        assert metadata["tv_verified"] is True
        # One row per external id: the per-type ids live in metadata.
        nfx_rows = session.scalar(
            select(func.count())
            .select_from(ProviderMapping)
            .where(ProviderMapping.external_provider_id == "nfx")
        )
        assert nfx_rows == 1
        justwatch = session.scalars(
            select(Collection).where(Collection.slug.like("%-justwatch%"))
        ).all()
        assert len(justwatch) == 4 * 8
        netflix = next(c for c in justwatch if c.slug == "netflix-movie-justwatch")
        assert netflix.source_collection_key == "nfx:MOVIE"
        assert netflix.filters["packages"] == ["nfx"]
        assert netflix.origin == "AGGREGATOR"
        assert netflix.date_basis == "UNKNOWN"
        assert netflix.kind == "CATALOG"
        chart = next(c for c in justwatch if c.slug == "netflix-movie-justwatch-chart")
        assert chart.kind == "CHART"
        assert chart.source_collection_key == "chart:nfx:MOVIE"
        # The measured profile lands on the collection, biggest catalog first.
        assert netflix.offer_types == ["FLATRATE"]
        prime = next(c for c in justwatch if c.slug == "prime-video-movie-justwatch")
        assert prime.offer_types == ["FLATRATE", "FREE"]
        rakuten = next(c for c in justwatch if c.slug == "rakuten-tv-movie-justwatch")
        # Measured order first (RENT, BUY), declared capability appended (ADS):
        # the top-100 sample cannot see a tail-only type.
        assert rakuten.offer_types == ["RENT", "BUY", "ADS"]
        assert rakuten.filters["offer_types"] == ["RENT", "BUY", "ADS"]


@respx.mock
def test_sync_is_idempotent(db, seeded, app_settings) -> None:
    _mock_packages()
    with session_scope() as session:
        first = justwatch_collections.sync_collections(session, app_settings)
    with session_scope() as session:
        second = justwatch_collections.sync_collections(session, app_settings)

    assert first.collections_created == 32
    assert second.collections_created == 0
    assert second.collections_updated == 32
    with session_scope() as session:
        total = session.scalar(
            select(func.count()).select_from(Collection).where(Collection.slug.like("%-justwatch%"))
        )
        assert total == 32


@respx.mock
def test_sync_can_be_limited_to_one_provider(db, seeded, app_settings) -> None:
    _mock_packages()
    with session_scope() as session:
        outcome = justwatch_collections.sync_collections(
            session, app_settings, provider_slugs=["netflix"]
        )
    assert outcome.mappings == 1
    assert outcome.collections_created == 8


@respx.mock
def test_sync_skips_packages_whose_technical_name_does_not_match(db, seeded, app_settings) -> None:
    """shortName alone is not enough: atp must be appletvplus, not a store."""
    respx.post(BASE).mock(
        return_value=httpx.Response(
            200,
            json={
                "data": {
                    "packages": [
                        {
                            "shortName": "nfx",
                            "technicalName": "apple-tv-store",
                            "clearName": "Netflix?",
                            "monetizationTypes": ["FLATRATE"],
                        }
                    ]
                }
            },
        )
    )
    with session_scope() as session:
        source = sources_repo.get_source_by_key(session, "justwatch")
        assert source is not None
        session.query(ProviderMapping).filter(ProviderMapping.source_id == source.id).delete()
        session.commit()
    with session_scope() as session:
        outcome = justwatch_collections.sync_collections(
            session, app_settings, provider_slugs=["netflix"]
        )

    assert outcome.mappings == 0
    assert outcome.unverified_providers == ("nfx",)
    assert outcome.collections_created == 0
    with session_scope() as session:
        justwatch = session.scalars(
            select(Collection).where(Collection.slug.like("%-justwatch%"))
        ).all()
        assert justwatch == []
        mapping = session.scalar(
            select(ProviderMapping).where(ProviderMapping.external_provider_id == "nfx")
        )
        assert mapping is None


@respx.mock
def test_sync_keeps_existing_snapshots_and_last_valid_pointer(db, seeded, app_settings) -> None:
    from app.db.models import CollectionSnapshot

    _mock_packages()
    with session_scope() as session:
        justwatch_collections.sync_collections(session, app_settings)
    with session_scope() as session:
        netflix = session.scalar(
            select(Collection).where(Collection.slug == "netflix-movie-justwatch")
        )
        assert netflix is not None
        snapshot = CollectionSnapshot(
            collection_id=netflix.id,
            status="COMPLETE",
            quality="CLEAN",
            is_valid=True,
            items_count=1,
            resolved_count=1,
            unresolved_count=0,
            duplicate_count=0,
            error_count=0,
            checksum="keep-me",
        )
        session.add(snapshot)
        session.flush()
        netflix.last_valid_snapshot_id = snapshot.id
        snapshot_id = snapshot.id

    with session_scope() as session:
        outcome = justwatch_collections.sync_collections(session, app_settings)

    assert outcome.collections_updated == 32
    with session_scope() as session:
        netflix = session.scalar(
            select(Collection).where(Collection.slug == "netflix-movie-justwatch")
        )
        assert netflix is not None
        assert netflix.last_valid_snapshot_id == snapshot_id
        assert netflix.name == "Netflix — Film — Catalogo JustWatch"
        assert netflix.offer_types == ["FLATRATE"]
        count = session.scalar(
            select(func.count())
            .select_from(CollectionSnapshot)
            .where(CollectionSnapshot.collection_id == netflix.id)
        )
        assert count == 1


@respx.mock
def test_sync_covers_the_four_marketplaces(db, seeded, app_settings) -> None:
    """amz/itu/chi/plx: mapping, collezioni, unione misurato+dichiarato, kind.

    The measured profile is a top-100 sample, so the declared capability fills
    the tail types the sample cannot see (itu: FLATRATE/FREE declared, zero in
    the sample). The measured order decides which type leads.
    """

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode() or "{}")
        query = str(payload.get("query") or "")
        if "popularTitles" in query:
            flt = (payload.get("variables") or {}).get("filter") or {}
            short = (flt.get("packages") or [""])[0]
            types = _MARKETPLACE_PROFILES.get(short, ())
            edges = [
                {
                    "node": {
                        "id": f"{short}-{index}",
                        "objectType": "MOVIE",
                        "content": {
                            "title": f"{short} title {index}",
                            "originalReleaseYear": 2020,
                            "fullPath": f"/it/movie/{short}-{index}",
                            "runtime": 100,
                            "externalIds": {"imdbId": None, "tmdbId": 1000 + index},
                        },
                        "offers": [
                            {
                                "monetizationType": monetization,
                                "presentationType": "HD",
                                "standardWebURL": "https://example.invalid/watch",
                                "package": {"clearName": short, "shortName": short},
                            }
                        ],
                    }
                }
                for index, monetization in enumerate(types)
            ]
            return httpx.Response(
                200,
                json={
                    "data": {
                        "popularTitles": {
                            "totalCount": len(edges),
                            "pageInfo": {"hasNextPage": False, "endCursor": None},
                            "edges": edges,
                        }
                    }
                },
            )
        return httpx.Response(200, json={"data": {"packages": _MARKETPLACE_PACKAGES}})

    respx.post(BASE).mock(side_effect=handler)
    with session_scope() as session:
        outcome = justwatch_collections.sync_collections(
            session,
            app_settings,
            provider_slugs=["amazon-video", "apple-tv-store", "chili", "plex"],
        )

    assert outcome.mappings == 4
    assert outcome.collections_created == 4 * 8
    assert outcome.skipped_providers == ()
    assert outcome.unverified_providers == ()
    with session_scope() as session:

        def offer_types(slug: str, media: str) -> list:
            row = session.scalar(
                select(Collection).where(Collection.slug == f"{slug}-{media}-justwatch")
            )
            assert row is not None, f"{slug}-{media} mancante"
            return list(row.offer_types)

        def kind_of(slug: str) -> str:
            row = session.scalar(select(Provider).where(Provider.slug == slug))
            assert row is not None
            return row.kind

        # Measured order first, declared capability appended.
        assert offer_types("amazon-video", "movie") == ["BUY", "RENT"]
        assert offer_types("apple-tv-store", "movie") == ["BUY", "RENT", "FLATRATE", "FREE"]
        assert offer_types("chili", "movie") == ["RENT", "BUY"]
        assert offer_types("plex", "movie") == ["ADS", "RENT"]
        # The sync re-derives the payment model from the measured profile.
        assert kind_of("amazon-video") == "TVOD"
        assert kind_of("apple-tv-store") == "TVOD"
        assert kind_of("chili") == "TVOD"
        assert kind_of("plex") == "AVOD"
