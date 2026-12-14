"""Source endpoints: capabilities, status and a real healthcheck."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_user,
    get_db_dep,
    get_request_id,
    get_settings_dep,
    require_csrf,
)
from app.api.schemas import catalog as schemas_catalog
from app.core.config import Settings
from app.db.models import AppUser
from app.domain.enums import MediaType
from app.services import justwatch_genres as justwatch_genres_service
from app.services import source_search as source_search_service
from app.services import sources as sources_service
from app.services import tvdb as tvdb_service

router = APIRouter(tags=["sources"])


@router.get(
    "/sources",
    response_model=schemas_catalog.SourceListOut,
    summary="Fonti con capability e stato",
)
def list_sources(
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.SourceListOut:
    items = sources_service.list_sources(db, settings)
    return schemas_catalog.SourceListOut(
        items=[schemas_catalog.SourceOut.model_validate(item) for item in items]
    )


@router.get(
    "/sources/tvdb/companies",
    response_model=schemas_catalog.TVDbCompanyListOut,
    summary="Company TVDB (metadati, nessuna disponibilità per paese)",
)
def list_tvdb_companies(
    q: str = Query(default="", max_length=100),
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.TVDbCompanyListOut:
    items = tvdb_service.search_companies(db, settings, q)
    return schemas_catalog.TVDbCompanyListOut(
        items=[schemas_catalog.TVDbCompanyOut.model_validate(item) for item in items],
        total=len(items),
    )


@router.get(
    "/sources/justwatch/genres",
    response_model=schemas_catalog.JustWatchGenreListOut,
    summary="Categorie JustWatch (lette dall'endpoint, non da una copia locale)",
)
def list_justwatch_genres(
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.JustWatchGenreListOut:
    items = justwatch_genres_service.list_genres(settings)
    return schemas_catalog.JustWatchGenreListOut(
        items=[
            schemas_catalog.JustWatchGenreOut(
                short_name=genre.short_name,
                name=genre.name,
                technical_name=genre.technical_name,
                slug=genre.slug,
            )
            for genre in items
        ],
        total=len(items),
    )


@router.get(
    "/sources/tmdb/search",
    response_model=schemas_catalog.SourceSearchOut,
    summary="Cerca titoli su TMDb (film o serie) per aggiungerli a una collezione statica",
)
def search_tmdb_titles(
    q: str = Query(min_length=1, max_length=100),
    media_type: MediaType = Query(MediaType.MOVIE),
    page: int = Query(1, ge=1, le=500),
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.SourceSearchOut:
    items, total = source_search_service.search_tmdb(
        db, settings, query=q, media_type=media_type.value, page=page
    )
    return schemas_catalog.SourceSearchOut(
        source="tmdb",
        media_type=media_type.value,
        query=q,
        page=page,
        total=total,
        items=[schemas_catalog.SourceSearchItemOut(**item.__dict__) for item in items],
    )


@router.get(
    "/sources/tvdb/search",
    response_model=schemas_catalog.SourceSearchOut,
    summary="Cerca serie su TheTVDB (identificativi, nessuna disponibilità per paese)",
)
def search_tvdb_series(
    q: str = Query(min_length=2, max_length=100),
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.SourceSearchOut:
    items = source_search_service.search_tvdb(db, settings, query=q)
    return schemas_catalog.SourceSearchOut(
        source="tvdb",
        media_type=MediaType.SHOW.value,
        query=q,
        page=1,
        total=len(items),
        items=[schemas_catalog.SourceSearchItemOut(**item.__dict__) for item in items],
    )


@router.get(
    "/sources/justwatch/search",
    response_model=schemas_catalog.SourceSearchOut,
    summary="Cerca titoli su JustWatch (film e serie, senza credenziali)",
)
def search_justwatch_titles(
    q: str = Query(min_length=2, max_length=100),
    media_type: MediaType | None = Query(None),
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.SourceSearchOut:
    items, total = source_search_service.search_justwatch(
        settings,
        query=q,
        media_type=media_type.value if media_type else None,
    )
    return schemas_catalog.SourceSearchOut(
        source="justwatch",
        media_type=media_type.value if media_type else "ANY",
        query=q,
        page=1,
        total=total,
        items=[schemas_catalog.SourceSearchItemOut(**item.__dict__) for item in items],
    )


@router.get(
    "/sources/tvdb/genres",
    response_model=schemas_catalog.TVDbGenreListOut,
    summary="Generi TVDB (metadati)",
)
def list_tvdb_genres(
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.TVDbGenreListOut:
    items = tvdb_service.list_genres(db, settings)
    return schemas_catalog.TVDbGenreListOut(
        items=[schemas_catalog.TVDbGenreOut.model_validate(item) for item in items],
        total=len(items),
    )


@router.get(
    "/sources/tvdb/series",
    response_model=schemas_catalog.TVDbCatalogOut,
    summary="Serie TVDB filtrate per genere, anno e paese di origine",
)
def filter_tvdb_series(
    country: str = Query("ita", min_length=3, max_length=3),
    language: str = Query("ita", min_length=3, max_length=3),
    genre_id: str | None = Query(None, max_length=32),
    year: int | None = Query(None, ge=1900, le=2100),
    sort: str = Query("score", pattern="^(score|firstAired|lastAired|name)$"),
    sort_type: str = Query("desc", pattern="^(asc|desc)$"),
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.TVDbCatalogOut:
    items = tvdb_service.filter_series(
        db,
        settings,
        country=country.lower(),
        language=language.lower(),
        genre_id=genre_id,
        year=year,
        sort=sort,
        sort_type=sort_type,
    )
    return schemas_catalog.TVDbCatalogOut(
        items=[schemas_catalog.TVDbCatalogItemOut.model_validate(item) for item in items],
        total=len(items),
        country=country.lower(),
        language=language.lower(),
        genre_id=genre_id,
        year=year,
    )


@router.post(
    "/sources/{source_id}/healthcheck",
    response_model=schemas_catalog.SourceHealthcheckOut,
    dependencies=[Depends(require_csrf)],
    summary="Healthcheck di una fonte configurata",
)
def healthcheck_source(
    source_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    user: AppUser = Depends(get_current_user),
) -> schemas_catalog.SourceHealthcheckOut:
    result = sources_service.healthcheck_source(
        db,
        settings,
        source_id,
        actor_user_id=user.id,
        request_id=get_request_id(request),
    )
    return schemas_catalog.SourceHealthcheckOut.model_validate(result)
