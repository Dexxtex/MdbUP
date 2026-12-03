"""Provider discovery: TMDb + JustWatch + optional TVDB company IDs."""

from __future__ import annotations

import json

import httpx
import respx

from app.services.credentials import CredentialKind, set_secret
from app.services.seed import seed_sources

TMDB = "https://api.themoviedb.org/3"
JUSTWATCH = "https://apis.justwatch.com/graphql"


def _tmdb_payload(movie: bool) -> dict:
    if movie:
        results = [
            {"provider_id": 8, "provider_name": "Netflix", "logo_path": "/nfx.jpg"},
            {"provider_id": 337, "provider_name": "Disney Plus", "logo_path": "/dnp.jpg"},
        ]
    else:
        results = [{"provider_id": 8, "provider_name": "Netflix", "logo_path": "/nfx.jpg"}]
    return {"results": results}


def _packages_payload() -> dict:
    return {
        "packages": [
            {
                "id": "1",
                "shortName": "nfx",
                "clearName": "Netflix",
                "technicalName": "netflix",
                "monetizationTypes": ["FLATRATE"],
            },
            {
                "id": "2",
                "shortName": "dnp",
                "clearName": "Disney+",
                "technicalName": "disneyplus",
                "monetizationTypes": ["FLATRATE"],
            },
        ]
    }


def _justwatch_payload() -> dict:
    return {"data": _packages_payload()}


def _popular_payload(show: bool) -> dict:
    """Canned ``popularTitles`` page for the media probe.

    Netflix (``nfx``) offers a movie and a show; Disney+ (``dnp``) only a
    movie: the probe must classify nfx as ``both`` and dnp as ``movie``. The
    offers carry their monetization type, so the same pass observes nfx as
    ``FLATRATE`` and dnp as ``BUY``.
    """

    def node(
        node_id: str, object_type: str, title: str, short: str, name: str, monetization: str
    ) -> dict:
        return {
            "id": node_id,
            "objectType": object_type,
            "content": {
                "title": title,
                "originalReleaseYear": 2024,
                "fullPath": "/it/film/film-uno",
                "runtime": 100,
                "externalIds": {"imdbId": None, "tmdbId": None},
            },
            "offers": [
                {
                    "monetizationType": monetization,
                    "presentationType": None,
                    "standardWebURL": "https://www.justwatch.com/it",
                    "package": {"clearName": name, "shortName": short},
                }
            ],
        }

    if show:
        nodes = [node("ts1", "SHOW", "Serie Uno", "nfx", "Netflix", "FLATRATE")]
    else:
        nodes = [
            node("tm1", "MOVIE", "Film Uno", "nfx", "Netflix", "FLATRATE"),
            node("tm2", "MOVIE", "Film Due", "dnp", "Disney+", "BUY"),
        ]
    return {
        "popularTitles": {
            "totalCount": len(nodes),
            "pageInfo": {"hasNextPage": False, "endCursor": None},
            "edges": [{"node": item} for item in nodes],
        }
    }


def _mock_justwatch(*, locales: tuple[str, ...] = ("IT",), packages: dict | None = None) -> None:
    """Route the GraphQL mock by query: locales, popularTitles, then packages.

    A single canned response cannot serve them: the client validates the
    payload shape and a ``packages`` answer to the ``locales`` query is a
    schema-drift error. ``popularTitles`` feeds the media-scope probe: the
    filter's ``objectTypes`` selects the movie or show page.
    """

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode() or "{}")
        query = str(payload.get("query") or "")
        if "locales" in query:
            rows = [{"country": code} for code in locales]
            return httpx.Response(200, json={"data": {"locales": rows}})
        if "popularTitles" in query:
            variables = payload.get("variables") or {}
            object_types = (variables.get("filter") or {}).get("objectTypes") or []
            return httpx.Response(200, json={"data": _popular_payload(show="SHOW" in object_types)})
        return httpx.Response(
            200, json={"data": packages if packages is not None else _packages_payload()}
        )

    respx.post(JUSTWATCH).mock(side_effect=handler)


def _configure_tmdb(client, admin, app_settings) -> None:
    response = client.put("/api/credentials/tmdb", json={"value": "test-tmdb"}, headers=admin)
    assert response.status_code == 204, response.text


@respx.mock
def test_catalog_keeps_tmdb_and_justwatch_separate(client, admin, app_settings) -> None:
    assert seed_sources() == 0
    _configure_tmdb(client, admin, app_settings)
    respx.get(f"{TMDB}/watch/providers/movie").mock(
        return_value=httpx.Response(200, json=_tmdb_payload(True))
    )
    respx.get(f"{TMDB}/watch/providers/tv").mock(
        return_value=httpx.Response(200, json=_tmdb_payload(False))
    )
    _mock_justwatch()

    response = client.get("/api/providers/catalog?country=IT")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 4
    netflix_tmdb = next(
        item for item in body["items"] if item["name"] == "Netflix" and item["source_key"] == "tmdb"
    )
    assert netflix_tmdb["tmdb_movie_id"] == "8"
    assert netflix_tmdb["tmdb_tv_id"] == "8"
    assert netflix_tmdb["justwatch_short_name"] is None
    assert netflix_tmdb["sources"] == ["tmdb"]
    netflix_jw = next(
        item
        for item in body["items"]
        if item["name"] == "Netflix" and item["source_key"] == "justwatch"
    )
    assert netflix_jw["tmdb_movie_id"] is None
    assert netflix_jw["justwatch_short_name"] == "nfx"
    assert netflix_jw["sources"] == ["justwatch"]
    # Media scope: the probe observed nfx on a movie and a show page, dnp only
    # on the movie page (the show round over ["dnp"] returns no dnp offer).
    assert netflix_jw["content_scope"] == "both"
    assert netflix_tmdb["content_scope"] == "both"
    disney_tmdb = next(
        item
        for item in body["items"]
        if item["name"] == "Disney Plus" and item["source_key"] == "tmdb"
    )
    disney_jw = next(
        item
        for item in body["items"]
        if item["name"] == "Disney+" and item["source_key"] == "justwatch"
    )
    assert disney_tmdb["content_scope"] == "movie"
    assert disney_jw["content_scope"] == "movie"
    # Monetization observed on the same probe offers: no extra calls.
    assert netflix_jw["observed_offer_types"] == ["FLATRATE"]
    assert disney_jw["observed_offer_types"] == ["BUY"]
    # TMDb's catalog call carries no monetization: nothing to filter on.
    assert netflix_tmdb["observed_offer_types"] == []
    assert disney_tmdb["tmdb_movie_id"] == "337"
    assert disney_jw["justwatch_short_name"] == "dnp"
    statuses = {item["source_key"]: item for item in body["sources"]}
    assert statuses["tmdb"]["status"] == "OK"
    assert statuses["justwatch"]["status"] == "OK"
    assert statuses["tvdb"]["status"] == "MISSING_CREDENTIAL"

    def popular_calls() -> int:
        return sum(1 for call in respx.calls if b"popularTitles" in call.request.content)

    probe_calls = popular_calls()
    # movie page + show page + one filtered round over the unobserved ["dnp"]
    assert probe_calls == 3, probe_calls
    # The second open within the cache TTL reuses the probe, no re-sampling.
    again = client.get("/api/providers/catalog?country=IT")
    assert again.status_code == 200, again.text
    assert popular_calls() == probe_calls


@respx.mock
def test_catalog_marks_tvdb_as_manual_only(client, admin, app_settings) -> None:
    assert seed_sources() == 0
    _configure_tmdb(client, admin, app_settings)
    from app.db.session import get_session_factory

    with get_session_factory()() as session:
        set_secret(session, app_settings, CredentialKind.TVDB, "tvdb-key")
        session.commit()

    respx.get(f"{TMDB}/watch/providers/movie").mock(
        return_value=httpx.Response(200, json={"results": []})
    )
    respx.get(f"{TMDB}/watch/providers/tv").mock(
        return_value=httpx.Response(200, json={"results": []})
    )
    _mock_justwatch(packages={"packages": []})
    response = client.get("/api/providers/catalog")

    assert response.status_code == 200, response.text
    body = response.json()
    assert not any(item["source_key"] == "tvdb" for item in body["items"])
    statuses = {entry["source_key"]: entry for entry in body["sources"]}
    assert statuses["tvdb"]["status"] == "MANUAL_ONLY"
    assert statuses["tvdb"]["count"] == 0


@respx.mock
def test_catalog_works_without_tmdb_or_tvdb_credentials(client, admin) -> None:
    assert seed_sources() == 0
    _mock_justwatch(packages={"packages": []})

    response = client.get("/api/providers/catalog")

    assert response.status_code == 200, response.text
    statuses = {item["source_key"]: item["status"] for item in response.json()["sources"]}
    assert statuses == {
        "tmdb": "MISSING_CREDENTIAL",
        "justwatch": "OK",
        "tvdb": "MISSING_CREDENTIAL",
    }


@respx.mock
def test_catalog_gates_justwatch_on_locale_coverage(client, admin) -> None:
    """``packages`` invents providers for uncovered countries; the locale gate doesn't.

    Measured live (2026-11-30): CN gets the 5-package fallback set from
    ``packages`` but has no locale, so the catalog must show zero JustWatch
    candidates and say why.
    """
    assert seed_sources() == 0
    phantoms = {
        "packages": [
            {
                "id": "9",
                "shortName": "afx",
                "clearName": "Artiflix",
                "technicalName": "artiflix",
                "monetizationTypes": ["FLATRATE"],
            },
            {
                "id": "10",
                "shortName": "atf",
                "clearName": "Artify",
                "technicalName": "artify",
                "monetizationTypes": ["FLATRATE"],
            },
        ]
    }
    _mock_justwatch(locales=("IT", "US", "DE"), packages=phantoms)

    response = client.get("/api/providers/catalog?country=CN")

    assert response.status_code == 200, response.text
    body = response.json()
    assert not any(item["source_key"] == "justwatch" for item in body["items"])
    statuses = {item["source_key"]: item for item in body["sources"]}
    assert statuses["justwatch"]["status"] == "UNSUPPORTED_COUNTRY"
    assert statuses["justwatch"]["count"] == 0

    covered = client.get("/api/providers/catalog?country=IT").json()
    assert any(item["source_key"] == "justwatch" for item in covered["items"])
    # Phantom packages never show up in the canned sample: they stay
    # "unknown" instead of being filtered out of both media choices.
    scopes = {
        item["justwatch_short_name"]: item["content_scope"]
        for item in covered["items"]
        if item["source_key"] == "justwatch"
    }
    assert scopes == {"afx": "unknown", "atf": "unknown"}
    assert all(
        item["observed_offer_types"] == []
        for item in covered["items"]
        if item["source_key"] == "justwatch"
    )
