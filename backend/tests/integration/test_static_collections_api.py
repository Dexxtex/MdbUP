"""Static collections: create, item CRUD, reorder, preview and guards."""

from __future__ import annotations

import httpx
import respx

from app.services import credentials as credentials_service
from app.services.credentials import CredentialKind

BASE = "https://api.themoviedb.org/3"
POSTER_TEMPLATE = "/poster/355553699/{profile}/the-matrix.{format}"


def _provider_id(client, slug: str) -> str:
    items = client.get("/api/providers").json()["items"]
    return next(item["id"] for item in items if item["slug"] == slug)


def _create_static(client, admin, slug: str = "mia-lista-statica", media_type: str = "MOVIE"):
    return client.post(
        "/api/collections",
        json={
            "source_key": "static",
            "kind": "STATIC",
            "media_type": media_type,
            "name": "Mia lista statica",
            "slug": slug,
        },
        headers=admin,
    )


def _item(tmdb_id: int, title: str, year: int = 2020, **extra):
    return {
        "media_type": "MOVIE",
        "tmdb_id": tmdb_id,
        "title": title,
        "year": year,
        "poster_url": f"https://image.tmdb.org/t/p/w300/{tmdb_id}.jpg",
        **extra,
    }


def test_static_collection_lifecycle(client, admin, seeded) -> None:
    created = _create_static(client, admin)
    assert created.status_code == 201, created.text
    body = created.json()
    collection_id = body["id"]
    assert body["kind"] == "STATIC"
    assert body["provider_id"] is None
    assert body["source_key"] == "static"
    assert body["last_valid_snapshot_id"] is None

    # Lista vuota: nessuno snapshot valido, l'anteprima lo dice.
    empty_preview = client.post(
        "/api/previews", json={"collection_id": collection_id}, headers=admin
    )
    assert empty_preview.status_code == 409
    assert empty_preview.json()["error"]["code"] == "SNAPSHOT_INVALID"

    added = client.post(
        f"/api/collections/{collection_id}/items",
        json={"items": [_item(603, "Matrix", 1999), _item(604, "Matrix Reloaded", 2003)]},
        headers=admin,
    )
    assert added.status_code == 200, added.text
    payload = added.json()
    assert payload["added"] == 2 and payload["skipped"] == 0
    assert payload["items_count"] == 2
    assert payload["snapshot_id"] is not None
    assert [item["tmdb_id"] for item in payload["items"]] == [603, 604]
    assert payload["items"][0]["poster_url"].endswith("/603.jpg")

    # Dedup per identità: lo stesso titolo non entra due volte.
    again = client.post(
        f"/api/collections/{collection_id}/items",
        json={"items": [_item(603, "Matrix"), _item(605, "Matrix Revolutions", 2003)]},
        headers=admin,
    )
    assert again.status_code == 200
    assert again.json()["added"] == 1 and again.json()["skipped"] == 1
    assert again.json()["items_count"] == 3
    ids = [item["media_id"] for item in again.json()["items"]]

    # Riordino: elenco completo obbligatorio, cambia lo snapshot.
    bad_order = client.put(
        f"/api/collections/{collection_id}/items/order",
        json={"media_ids": ids[:2]},
        headers=admin,
    )
    assert bad_order.status_code == 422
    assert bad_order.json()["error"]["code"] == "STATIC_ORDER_MISMATCH"

    before = again.json()["snapshot_id"]
    reordered = client.put(
        f"/api/collections/{collection_id}/items/order",
        json={"media_ids": list(reversed(ids))},
        headers=admin,
    )
    assert reordered.status_code == 200, reordered.text
    assert reordered.json()["reordered"] is True
    assert reordered.json()["snapshot_id"] != before
    assert [item["media_id"] for item in reordered.json()["items"]] == list(reversed(ids))

    # Rimozione.
    removed = client.request(
        "DELETE",
        f"/api/collections/{collection_id}/items",
        json={"media_ids": [ids[0]]},
        headers=admin,
    )
    assert removed.status_code == 200, removed.text
    assert removed.json()["removed"] == 1
    assert removed.json()["items_count"] == 2

    # Anteprima source-only ora calcolabile: 2 aggiunte (lista remota vuota).
    preview = client.post("/api/previews", json={"collection_id": collection_id}, headers=admin)
    assert preview.status_code == 202, preview.text
    preview_id = preview.json()["preview_id"]
    state = client.get(f"/api/previews/{preview_id}").json()
    assert state["state"] == "READY"
    assert state["counts"]["to_add"] == 2
    assert state["lists"]["to_add"]

    detail = client.get(f"/api/collections/{collection_id}").json()
    assert detail["last_valid_snapshot_id"] is not None
    assert detail["latest_snapshot"]["is_valid"] is True
    assert detail["latest_snapshot"]["quality"] == "CLEAN"

    # Svuotare la lista toglie lo snapshot valido (mai MIRROR su lista vuota).
    remaining = [item["media_id"] for item in removed.json()["items"]]
    emptied = client.request(
        "DELETE",
        f"/api/collections/{collection_id}/items",
        json={"media_ids": remaining},
        headers=admin,
    )
    assert emptied.status_code == 200
    assert emptied.json()["items_count"] == 0
    cleared = client.get(f"/api/collections/{collection_id}").json()
    assert cleared["last_valid_snapshot_id"] is None


def test_static_collection_guards(client, admin, seeded) -> None:
    created = _create_static(client, admin, slug="guardie-statiche")
    assert created.status_code == 201, created.text
    collection_id = created.json()["id"]

    # Niente acquisizione da fonte.
    acquire = client.post(f"/api/collections/{collection_id}/acquire", headers=admin)
    assert acquire.status_code == 422
    assert acquire.json()["error"]["code"] == "STATIC_NOT_ACQUIRABLE"

    # Aggiornamento: il nome cambia, il tipo no.
    renamed = client.patch(
        f"/api/collections/{collection_id}",
        json={"name": "Lista rinominata"},
        headers=admin,
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Lista rinominata"
    bad_kind = client.patch(
        f"/api/collections/{collection_id}", json={"kind": "CATALOG"}, headers=admin
    )
    assert bad_kind.status_code == 422
    assert bad_kind.json()["error"]["code"] == "STATIC_KIND_IMMUTABLE"

    # Un item senza ID esterni è rifiutato.
    bad_item = client.post(
        f"/api/collections/{collection_id}/items",
        json={"items": [{"media_type": "MOVIE", "title": "Senza id"}]},
        headers=admin,
    )
    assert bad_item.status_code == 422

    # Una collezione non statica (seed TMDb) non accetta item.
    listed = client.get("/api/collections").json()["items"]
    normal = next(item for item in listed if item["kind"] == "CATALOG")
    not_static = client.post(
        f"/api/collections/{normal['id']}/items",
        json={"items": [_item(603, "Matrix")]},
        headers=admin,
    )
    assert not_static.status_code == 422
    assert not_static.json()["error"]["code"] == "NOT_STATIC_COLLECTION"


def test_static_creation_rejects_provider_and_filters(client, admin, seeded) -> None:
    netflix_id = _provider_id(client, "netflix")
    with_provider = client.post(
        "/api/collections",
        json={
            "source_key": "static",
            "kind": "STATIC",
            "media_type": "MOVIE",
            "name": "Statica con provider",
            "slug": "statica-con-provider",
            "provider_id": netflix_id,
        },
        headers=admin,
    )
    assert with_provider.status_code == 422
    assert with_provider.json()["error"]["code"] == "STATIC_NO_PROVIDER"

    wrong_kind = client.post(
        "/api/collections",
        json={
            "source_key": "static",
            "kind": "CATALOG",
            "media_type": "MOVIE",
            "name": "Statica sbagliata",
            "slug": "statica-sbagliata",
        },
        headers=admin,
    )
    assert wrong_kind.status_code == 422
    assert wrong_kind.json()["error"]["code"] == "STATIC_KIND_REQUIRED"


@respx.mock
def test_tmdb_search_endpoint_maps_results(client, admin, seeded, app_settings) -> None:
    from app.db.session import get_session_factory

    session = get_session_factory()()
    try:
        credentials_service.set_secret(session, app_settings, CredentialKind.TMDB, "test-token")
    finally:
        session.close()

    respx.get(f"{BASE}/search/movie").mock(
        return_value=httpx.Response(
            200,
            json={
                "page": 1,
                "total_pages": 1,
                "total_results": 1,
                "results": [
                    {
                        "id": 603,
                        "title": "Matrix",
                        "release_date": "1999-03-31",
                        "overview": "Neo scopre la verità.",
                        "poster_path": "/matrix.jpg",
                    }
                ],
            },
        )
    )
    response = client.get("/api/sources/tmdb/search?q=matrix&media_type=MOVIE")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["source"] == "tmdb" and body["total"] == 1
    item = body["items"][0]
    assert item["tmdb_id"] == 603
    assert item["title"] == "Matrix"
    assert item["year"] == 1999
    assert item["poster_url"] == "https://image.tmdb.org/t/p/w300/matrix.jpg"


@respx.mock
def test_justwatch_search_endpoint_parses_titles_and_resolves_posters(client, admin) -> None:
    import json

    graphql = "https://apis.justwatch.com/graphql"

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        query = body["query"]
        variables = body["variables"]
        assert "searchTitles" in query
        assert variables["searchQuery"] == "matrix"
        assert variables["location"].startswith("https://www.justwatch.com/")
        return httpx.Response(
            200,
            json={
                "data": {
                    "searchTitles": {
                        "totalCount": 2,
                        "pageInfo": {"hasNextPage": False, "endCursor": None},
                        "edges": [
                            {
                                "node": {
                                    "id": "tm10",
                                    "objectType": "MOVIE",
                                    "content": {
                                        "title": "Matrix",
                                        "originalReleaseYear": 1999,
                                        "fullPath": "/it/film/matrix",
                                        "posterUrl": POSTER_TEMPLATE,
                                        "externalIds": {"imdbId": "tt0133093", "tmdbId": "603"},
                                    },
                                }
                            },
                            {
                                "node": {
                                    "id": "ts1",
                                    "objectType": "SHOW",
                                    "content": {
                                        "title": "Matrix (serie)",
                                        "originalReleaseYear": 1993,
                                        "fullPath": "/it/serie-tv/matrix",
                                        "posterUrl": None,
                                        "externalIds": {"imdbId": None, "tmdbId": "11393"},
                                    },
                                }
                            },
                        ],
                    }
                }
            },
        )

    route = respx.post(graphql).mock(side_effect=handler)
    response = client.get("/api/sources/justwatch/search?q=matrix")
    assert response.status_code == 200, response.text
    assert route.called
    body = response.json()
    assert body["source"] == "justwatch" and body["total"] == 2
    movie, show = body["items"]
    assert movie == {
        "source": "justwatch",
        "media_type": "MOVIE",
        "tmdb_id": 603,
        "imdb_id": "tt0133093",
        "tvdb_id": None,
        "title": "Matrix",
        "year": 1999,
        "overview": None,
        "poster_url": "https://images.justwatch.com/poster/355553699/s166/the-matrix.jpg",
    }
    assert show["media_type"] == "SHOW" and show["poster_url"] is None

    # Filtro per tipo media: restituisce solo i film.
    filtered = client.get("/api/sources/justwatch/search?q=matrix&media_type=MOVIE").json()
    assert [item["media_type"] for item in filtered["items"]] == ["MOVIE"]
    assert filtered["total"] == 1
