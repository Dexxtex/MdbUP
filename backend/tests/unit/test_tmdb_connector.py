"""TMDb connector: normalization, discover paging and collection shape."""

from __future__ import annotations

import httpx
import pytest
import respx

from app.connectors.base import RawItem, SourceCollection, SourceProvider
from app.connectors.tmdb.connector import (
    MAX_DISCOVER_PAGES,
    RANGE_SPLIT_ITEMS,
    TMDbConnector,
    _reachable_pages,
)
from app.domain.enums import (
    CollectionKind,
    CollectionOrigin,
    DateBasis,
    MediaType,
    ResolutionStatus,
)
from app.integrations.tmdb.client import TMDbClient, TMDbRateLimitError
from app.integrations.tmdb.models import TMDbDiscoverPage
from app.services import normalization

BASE = "https://api.themoviedb.org/3"


def _connector(max_year: int = 2030) -> TMDbConnector:
    return TMDbConnector(TMDbClient("test-token", base_url=BASE), max_year=max_year)


def _collection(media_type: MediaType = MediaType.MOVIE) -> SourceCollection:
    return SourceCollection(
        key=f"8:{media_type.value}",
        name="Netflix — Film",
        provider_external_id="8",
        media_type=media_type,
        kind=CollectionKind.CATALOG,
        origin=CollectionOrigin.AGGREGATOR,
        date_basis=DateBasis.UNKNOWN,
        metadata={"provider_id": 8, "watch_region": "IT"},
    )


def _payload(page: int, total_pages: int, total_results: int, results: list[dict]):
    return {
        "page": page,
        "total_pages": total_pages,
        "total_results": total_results,
        "results": results,
    }


def _movie(tmdb_id: int, title: str, popularity: float, **extra: object) -> dict:
    return {
        "id": tmdb_id,
        "title": title,
        "original_title": title,
        "release_date": "2020-05-01",
        "popularity": popularity,
        **extra,
    }


def test_capabilities_are_aggregator_and_credentialed() -> None:
    connector = _connector()
    assert connector.key == "tmdb"
    assert connector.capabilities.catalog is True
    assert connector.capabilities.added_dates is False
    assert connector.capabilities.recently_added is False
    assert connector.capabilities.full_pagination is False
    assert connector.capabilities.requires_credentials is True
    assert connector.capabilities.requires_contract is False


def test_normalize_item_with_tmdb_id() -> None:
    connector = _connector()
    raw = RawItem(
        source_item_id="603",
        media_type=MediaType.MOVIE,
        title="Matrix",
        year=1999,
        tmdb_id=603,
        offer_types=frozenset({"FLATRATE"}),
        source_payload={"id": 603, "title": "Matrix"},
    )
    item = connector.normalize_item(raw)
    assert item.tmdb_id == 603
    assert item.imdb_id is None
    assert item.date_basis is DateBasis.UNKNOWN
    assert item.source_date_created is None
    assert item.offer_types == frozenset({"FLATRATE"})
    assert normalization.resolution_status(item) is ResolutionStatus.RESOLVED


def test_normalize_item_with_only_imdb_id() -> None:
    connector = _connector()
    raw = RawItem(
        source_item_id="tt0133093",
        media_type=MediaType.MOVIE,
        title="Matrix",
        imdb_id="tt0133093",
    )
    item = connector.normalize_item(raw)
    assert item.tmdb_id is None
    assert item.imdb_id == "tt0133093"
    assert item.offer_types == frozenset({"FLATRATE"})
    assert normalization.resolution_status(item) is ResolutionStatus.RESOLVED


def test_normalize_item_without_ids_is_unresolved() -> None:
    connector = _connector()
    raw = RawItem(
        source_item_id="unknown",
        media_type=MediaType.SHOW,
        title="Senza identificativi",
    )
    item = connector.normalize_item(raw)
    assert item.tmdb_id is None
    assert item.imdb_id is None
    assert normalization.resolution_status(item) is ResolutionStatus.UNRESOLVED


@respx.mock
def test_fetch_collection_page_maps_discover_payload_with_a_stable_sort() -> None:
    route = respx.get(f"{BASE}/discover/movie").mock(
        return_value=httpx.Response(200, json=_payload(1, 1, 1, [_movie(101, "Film A", 12.5)]))
    )
    connector = _connector()
    page = connector.fetch_collection_page(_collection(), None, 20)
    assert route.called
    params = route.calls.last.request.url.params
    assert params["watch_region"] == "IT"
    assert params["with_watch_providers"] == "8"
    assert params["with_watch_monetization_types"] == "flatrate"
    # La paginazione non usa l'ordinamento per popolarità (instabile): il sort
    # configurato viene applicato dopo, in locale.
    assert params["sort_by"] == "title.asc"
    assert "primary_release_date.gte" not in params
    assert page.total_pages == 1
    assert page.next_cursor is None
    assert page.total_items == 1
    assert len(page.items) == 1
    raw = page.items[0]
    assert raw.tmdb_id == 101
    assert raw.title == "Film A"
    assert raw.year == 2020
    assert raw.source_date_created is None
    connector.close()


@respx.mock
def test_pages_are_deduplicated_and_ordered_by_configured_popularity() -> None:
    """Pagine che ripetono un titolo: lo snapshot non eredita i duplicati."""

    def handler(request: httpx.Request) -> httpx.Response:
        page = int(request.url.params["page"])
        if page == 1:
            return httpx.Response(
                200, json=_payload(1, 2, 3, [_movie(1, "Basso", 1.0), _movie(2, "Alto", 9.0)])
            )
        return httpx.Response(
            200, json=_payload(2, 2, 3, [_movie(2, "Alto", 9.0), _movie(3, "Medio", 5.0)])
        )

    respx.get(f"{BASE}/discover/movie").mock(side_effect=handler)
    connector = _connector()
    page = connector.fetch_collection_page(_collection(), None, 20)
    assert [item.tmdb_id for item in page.items] == [2, 3, 1], "popolarità desc, duplicati via"
    assert page.total_items == 3
    assert page.total_pages == 1
    connector.close()


@respx.mock
def test_fetch_collection_page_passes_genre_filter() -> None:
    route = respx.get(f"{BASE}/discover/movie").mock(
        return_value=httpx.Response(200, json=_payload(1, 1, 0, []))
    )
    collection = _collection()
    collection.metadata["filters"] = {"with_genres": "28,12"}
    connector = _connector()
    connector.fetch_collection_page(collection, None, 20)
    assert route.calls.last.request.url.params["with_genres"] == "28,12"
    assert route.calls.last.request.url.params["with_watch_monetization_types"] == "flatrate"
    connector.close()


@respx.mock
def test_large_catalogue_is_split_into_year_ranges() -> None:
    """Sopra la soglia si cammina per anni di uscita: range disgiunti, niente duplicati."""
    calls: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        params = dict(request.url.params)
        calls.append(params)
        page = int(params["page"])
        low = params.get("primary_release_date.gte")
        high = params.get("primary_release_date.lte")
        if low is None:
            # Sonda senza data: il catalogo è grande, si parte con la partizione.
            return httpx.Response(200, json=_payload(1, 250, 1000, []))
        if (low, high) == ("1870-01-01", "2030-12-31"):
            return httpx.Response(200, json=_payload(1, 50, 1000, []))
        if (low, high) == ("1870-01-01", "1950-12-31"):
            return httpx.Response(
                200,
                json=_payload(
                    1, 1, 2, [_movie(11, "Vecchio 1", 1.0), _movie(12, "Vecchio 2", 2.0)]
                ),
            )
        if (low, high) == ("1951-01-01", "2030-12-31"):
            if page == 1:
                return httpx.Response(200, json=_payload(1, 2, 200, [_movie(21, "Recente 1", 3.0)]))
            return httpx.Response(200, json=_payload(2, 2, 200, [_movie(22, "Recente 2", 4.0)]))
        raise AssertionError(f"range inatteso: {low}..{high}")

    respx.get(f"{BASE}/discover/movie").mock(side_effect=handler)
    connector = _connector(max_year=2030)
    page = connector.fetch_collection_page(_collection(), None, 20)
    assert {item.tmdb_id for item in page.items} == {11, 12, 21, 22}
    assert [item.tmdb_id for item in page.items] == [22, 21, 12, 11], "popolarità desc"
    assert page.total_items == 4
    assert all(params["sort_by"] == "title.asc" for params in calls)
    # Ogni foglia chiede solo il proprio intervallo di anni.
    ranges = {
        (params.get("primary_release_date.gte"), params.get("primary_release_date.lte"))
        for params in calls
    }
    assert ("1870-01-01", "1950-12-31") in ranges
    assert ("1951-01-01", "2030-12-31") in ranges
    connector.close()


@respx.mock
def test_fetch_collection_page_passes_genre_filter_and_split_threshold() -> None:
    """Sotto soglia (400) si resta in una sola query senza filtro data."""
    route = respx.get(f"{BASE}/discover/movie").mock(
        return_value=httpx.Response(200, json=_payload(1, 1, RANGE_SPLIT_ITEMS, []))
    )
    connector = _connector(max_year=2030)
    connector.fetch_collection_page(_collection(), None, 20)
    params = route.calls.last.request.url.params
    assert "primary_release_date.gte" not in params
    assert params["sort_by"] == "title.asc"
    connector.close()


@respx.mock
def test_tv_uses_name_sort_and_first_air_date_ranges() -> None:
    calls: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        params = dict(request.url.params)
        calls.append(params)
        low = params.get("first_air_date.gte")
        high = params.get("first_air_date.lte")
        if low is None:
            return httpx.Response(200, json=_payload(1, 60, 1000, []))
        if (low, high) == ("1870-01-01", "2030-12-31"):
            return httpx.Response(200, json=_payload(1, 50, 1000, []))
        show_id = 7 if low == "1870-01-01" else 8
        return httpx.Response(
            200,
            json=_payload(
                1,
                1,
                1,
                [
                    {
                        "id": show_id,
                        "name": f"Serie {show_id}",
                        "first_air_date": "2019-01-01",
                        "popularity": float(show_id),
                    }
                ],
            ),
        )

    respx.get(f"{BASE}/discover/tv").mock(side_effect=handler)
    connector = _connector(max_year=2030)
    page = connector.fetch_collection_page(_collection(MediaType.SHOW), None, 20)
    assert [item.tmdb_id for item in page.items] == [8, 7]
    assert page.items[0].media_type is MediaType.SHOW
    assert all(params["sort_by"] == "name.asc" for params in calls)
    ranges = {
        (params.get("first_air_date.gte"), params.get("first_air_date.lte")) for params in calls
    }
    assert ("1870-01-01", "1950-12-31") in ranges
    assert ("1951-01-01", "2030-12-31") in ranges
    connector.close()


@respx.mock
def test_configured_sort_is_applied_locally_not_by_the_fetch() -> None:
    route = respx.get(f"{BASE}/discover/tv").mock(
        return_value=httpx.Response(
            200,
            json={
                "page": 1,
                "total_pages": 1,
                "total_results": 2,
                "results": [
                    {
                        "id": 1,
                        "name": "A",
                        "first_air_date": "2020-01-01",
                        "popularity": 9.0,
                        "vote_count": 5,
                    },
                    {
                        "id": 2,
                        "name": "B",
                        "first_air_date": "2020-01-01",
                        "popularity": 1.0,
                        "vote_count": 50,
                    },
                ],
            },
        )
    )
    collection = _collection(MediaType.SHOW)
    collection.metadata["filters"] = {"sort_by": "vote_count.desc"}
    connector = _connector()
    page = connector.fetch_collection_page(collection, None, 20)
    assert route.calls.last.request.url.params["sort_by"] == "name.asc"
    assert [item.tmdb_id for item in page.items] == [2, 1], (
        "ordina per vote_count, non per popolarità"
    )
    connector.close()


@respx.mock
def test_list_providers_merges_movie_and_tv_results() -> None:
    respx.get(f"{BASE}/watch/providers/movie").mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {"provider_id": 8, "provider_name": "Netflix", "display_priority": 1},
                    {"provider_id": 337, "provider_name": "Disney Plus", "display_priority": 3},
                ]
            },
        )
    )
    respx.get(f"{BASE}/watch/providers/tv").mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {"provider_id": 8, "provider_name": "Netflix", "display_priority": 1},
                    {"provider_id": 39, "provider_name": "Now TV", "display_priority": 2},
                ]
            },
        )
    )
    connector = _connector()
    providers = connector.list_providers("IT")
    assert [provider.external_id for provider in providers] == ["8", "39", "337"]
    connector.close()


def test_list_collections_is_aggregator_catalog_flatrate() -> None:
    connector = _connector()
    providers = [SourceProvider(external_id="8", name="Netflix", country_code="IT")]
    connector.list_providers = lambda country_code: providers  # type: ignore[method-assign]
    collections = connector.list_collections("IT")
    assert len(collections) == 2
    for collection in collections:
        assert collection.kind is CollectionKind.CATALOG
        assert collection.origin is CollectionOrigin.AGGREGATOR
        assert collection.date_basis is DateBasis.UNKNOWN
        assert collection.source_url is None
        assert collection.metadata["offer_types"] == ["FLATRATE"]
        assert collection.metadata["provider_id"] == 8
    assert {collection.media_type for collection in collections} == {
        MediaType.MOVIE,
        MediaType.SHOW,
    }


@respx.mock
def test_rate_limit_beyond_wait_budget_raises() -> None:
    respx.get(f"{BASE}/discover/movie").mock(
        return_value=httpx.Response(429, headers={"Retry-After": "120"})
    )
    connector = _connector()
    with pytest.raises(TMDbRateLimitError):
        connector.fetch_collection_page(_collection(), None, 20)
    connector.close()


@respx.mock
def test_fetch_collection_page_preserves_genre_ids_for_shared_snapshots() -> None:
    respx.get(f"{BASE}/discover/movie").mock(
        return_value=httpx.Response(
            200,
            json=_payload(
                1,
                1,
                1,
                [_movie(603, "Matrix", 10.0, genre_ids=[28, 878], release_date="1999-03-31")],
            ),
        )
    )
    connector = _connector()
    page = connector.fetch_collection_page(_collection(), None, 20)
    assert page.items[0].source_payload["genre_ids"] == [28, 878]
    connector.close()


def test_reachable_pages_never_cross_the_discover_cap() -> None:
    page = TMDbDiscoverPage(page=1, total_pages=900, total_results=18000, items=())
    assert _reachable_pages(page) == MAX_DISCOVER_PAGES
    small = TMDbDiscoverPage(page=1, total_pages=3, total_results=45, items=())
    assert _reachable_pages(small) == 3


@respx.mock
def test_cursor_is_an_item_offset_over_the_plan() -> None:
    respx.get(f"{BASE}/discover/movie").mock(
        side_effect=lambda request: httpx.Response(
            200,
            json=_payload(
                1,
                1,
                3,
                [_movie(1, "A", 1.0), _movie(2, "B", 2.0), _movie(3, "C", 3.0)],
            ),
        )
    )
    connector = _connector()
    first = connector.fetch_collection_page(_collection(), None, 2)
    assert [item.tmdb_id for item in first.items] == [3, 2]
    assert first.next_cursor == "2"
    assert first.total_pages == 2
    second = connector.fetch_collection_page(_collection(), first.next_cursor, 2)
    assert [item.tmdb_id for item in second.items] == [1]
    assert second.next_cursor is None
    connector.close()
