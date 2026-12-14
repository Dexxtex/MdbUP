"""JustWatch categories: live endpoint, collection validation, update semantics.

The genre _values_ are the short names (``act``): the title filter rejects the
technical name and the localized slug with ``genre not found``, so accepting them
only as *input aliases* and storing the short name is what keeps the filter
alive. The HTTP calls are stubbed (no network in tests); the real endpoint was
verified live when this was written.
"""

from __future__ import annotations

import pytest

from app.services import justwatch_genres

GENRES = [
    {
        "shortName": "act",
        "technicalName": "action",
        "slug": "azione-e-avventura",
        "translation": "Azione e Avventura",
    },
    {
        "shortName": "drm",
        "technicalName": "drama",
        "slug": "drammatico",
        "translation": "Drammatico",
    },
]


class _StubClient:
    def __init__(self, rows: list[dict[str, str]] | None = None) -> None:
        self._rows = GENRES if rows is None else rows
        self.closed = False

    def list_genres(self, language: str) -> list[dict[str, str]]:
        assert language, "lingua obbligatoria"
        return self._rows

    def close(self) -> None:
        self.closed = True


@pytest.fixture()
def stub_client(monkeypatch) -> _StubClient:
    stub = _StubClient()
    monkeypatch.setattr(justwatch_genres, "_client", lambda settings: stub)
    return stub


def _provider_id(client, slug: str) -> str:
    items = client.get("/api/providers").json()["items"]
    return next(item["id"] for item in items if item["slug"] == slug)


def _justwatch_payload(provider_id: str, **overrides):
    payload = {
        "source_key": "justwatch",
        "provider_id": provider_id,
        "media_type": "MOVIE",
        "name": "Netflix — JW categorie",
        "slug": "test-jw-categorie",
        "kind": "CATALOG",
    }
    payload.update(overrides)
    return payload


def test_genres_endpoint_returns_live_rows(client, admin, seeded, stub_client) -> None:
    response = client.get("/api/sources/justwatch/genres")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == len(GENRES)
    assert body["items"][0] == {
        "short_name": "act",
        "name": "Azione e Avventura",
        "technical_name": "action",
        "slug": "azione-e-avventura",
    }
    assert stub_client.closed, "il client va chiuso dopo la lettura"


def test_create_stores_the_short_name_and_accepts_aliases(
    client, admin, seeded, stub_client
) -> None:
    provider_id = _provider_id(client, "netflix")

    created = client.post(
        "/api/collections",
        json=_justwatch_payload(provider_id, genres=["act"]),
        headers=admin,
    )
    assert created.status_code == 201, created.text
    assert created.json()["filters"]["genres"] == ["act"]

    # Alias accettati in input, short name in uscita: tecnico, slug e traduzione.
    alias = client.post(
        "/api/collections",
        json=_justwatch_payload(
            provider_id,
            slug="test-jw-alias",
            name="Netflix — JW alias",
            genres=["action", "azione-e-avventura", "Azione e Avventura", "act"],
        ),
        headers=admin,
    )
    assert alias.status_code == 201, alias.text
    assert alias.json()["filters"]["genres"] == ["act"], "dedup sul valore canonico"

    unknown = client.post(
        "/api/collections",
        json=_justwatch_payload(provider_id, slug="test-jw-unknown", genres=["azione"]),
        headers=admin,
    )
    assert unknown.status_code == 422, unknown.text
    assert unknown.json()["error"]["code"] == "JUSTWATCH_GENRE_UNKNOWN"
    assert unknown.json()["error"]["details"]["invalid"] == ["azione"]


def test_categories_rejected_outside_the_catalog(client, admin, seeded, stub_client) -> None:
    provider_id = _provider_id(client, "netflix")

    recent = client.post(
        "/api/collections",
        json=_justwatch_payload(
            provider_id, kind="RECENTLY_ADDED", slug="test-jw-recent", genres=["act"]
        ),
        headers=admin,
    )
    assert recent.status_code == 422, recent.text
    assert recent.json()["error"]["code"] == "JUSTWATCH_GENRES_REQUIRE_CATALOG"

    # Su TMDb le categorie JustWatch non hanno senso: errore, non filtro ignorato.
    tmdb = client.post(
        "/api/collections",
        json={
            "provider_id": _provider_id(client, "netflix"),
            "media_type": "MOVIE",
            "name": "TMDb con categorie JW",
            "slug": "test-tmdb-jw-genres",
            "genres": ["act"],
        },
        headers=admin,
    )
    assert tmdb.status_code == 422, tmdb.text
    assert tmdb.json()["error"]["code"] == "GENRES_UNSUPPORTED"


def test_update_sets_and_clears_categories(client, admin, seeded, stub_client) -> None:
    provider_id = _provider_id(client, "netflix")
    created = client.post(
        "/api/collections",
        json=_justwatch_payload(provider_id, genres=["act"]),
        headers=admin,
    )
    assert created.status_code == 201, created.text
    collection_id = created.json()["id"]

    updated = client.patch(
        f"/api/collections/{collection_id}", json={"genres": ["Drammatico"]}, headers=admin
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["filters"]["genres"] == ["drm"]

    # Un update che non nomina le categorie le conserva.
    renamed = client.patch(
        f"/api/collections/{collection_id}",
        json={"name": "Netflix — rinominata"},
        headers=admin,
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["filters"]["genres"] == ["drm"]

    cleared = client.patch(f"/api/collections/{collection_id}", json={"genres": []}, headers=admin)
    assert cleared.status_code == 200, cleared.text
    assert "genres" not in cleared.json()["filters"]


def test_stored_categories_reach_the_connector_contract(client, admin, seeded, stub_client) -> None:
    """Il filtro salvato è quello che il connector legge davvero.

    La regressione da evitare è un filtro registrato ma mai applicato (come gli
    anni che il connector leggeva da `metadata`, non da `filters`).
    """
    from app.db.session import get_session_factory
    from app.repositories import collections as collections_repo
    from app.services.acquisition import _source_collection

    provider_id = _provider_id(client, "netflix")
    created = client.post(
        "/api/collections",
        json=_justwatch_payload(provider_id, genres=["act"]),
        headers=admin,
    )
    assert created.status_code == 201, created.text

    session = get_session_factory()()
    try:
        collection = collections_repo.get_collection_by_slug(session, "test-jw-categorie")
        assert collection is not None
        source_collection = _source_collection(session, collection)
        filters = source_collection.metadata["filters"]
        assert filters["genres"] == ["act"]
        assert filters["packages"] == ["nfx"]
    finally:
        session.close()
