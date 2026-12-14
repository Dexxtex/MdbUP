"""Collection endpoints: list, detail, snapshot history and acquisition."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import (
    get_client_ip,
    get_current_user,
    get_db_dep,
    get_request_id,
    get_settings_dep,
    require_admin,
    require_csrf,
)
from app.api.schemas import catalog as schemas_catalog
from app.core.config import Settings
from app.db.models import AppUser
from app.domain.commands import StaticItemsAddIn, StaticItemsOrderIn, StaticItemsRemoveIn
from app.domain.enums import CollectionKind, CollectionOrigin, MediaType
from app.services import collection_admin
from app.services import collections as collections_service
from app.services import snapshots as snapshots_service
from app.services import static_collections as static_collections_service
from app.services import tv_events as tv_events_service

router = APIRouter(tags=["collections"])


@router.get(
    "/genres",
    response_model=schemas_catalog.GenreListOut,
    summary="Generi TMDb ufficiali per tipo media",
)
def list_genres(
    media_type: MediaType = Query(MediaType.MOVIE),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.GenreListOut:
    return schemas_catalog.GenreListOut(
        media_type=media_type.value,
        items=[
            schemas_catalog.GenreOut(id=int(str(item["id"])), name=str(item["name"]))
            for item in collection_admin.list_genres(media_type.value)
        ],
    )


@router.get(
    "/collections",
    response_model=schemas_catalog.CollectionListOut,
    summary="Collezioni con filtri",
)
def list_collections(
    provider_id: uuid.UUID | None = None,
    media_type: MediaType | None = None,
    origin: CollectionOrigin | None = None,
    kind: CollectionKind | None = None,
    country: str | None = Query(None, min_length=2, max_length=2),
    is_active: bool | None = None,
    db: Session = Depends(get_db_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.CollectionListOut:
    items = collections_service.list_collections(
        db,
        provider_id=provider_id,
        media_type=media_type.value if media_type else None,
        origin=origin.value if origin else None,
        kind=kind.value if kind else None,
        country_code=country.upper() if country else None,
        is_active=is_active,
    )
    return schemas_catalog.CollectionListOut(
        items=[schemas_catalog.CollectionOut.model_validate(item) for item in items],
        total=len(items),
    )


@router.get(
    "/collections/{collection_id}",
    response_model=schemas_catalog.CollectionOut,
    summary="Dettaglio collezione con ultimo snapshot valido",
)
def get_collection(
    collection_id: uuid.UUID,
    db: Session = Depends(get_db_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.CollectionOut:
    summary = collections_service.get_collection(db, collection_id)
    return schemas_catalog.CollectionOut.model_validate(summary)


@router.get(
    "/collections/{collection_id}/snapshots",
    response_model=schemas_catalog.SnapshotListOut,
    summary="Storico snapshot della collezione",
)
def list_collection_snapshots(
    collection_id: uuid.UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.SnapshotListOut:
    items, total = collections_service.list_collection_snapshots(
        db, collection_id, page=page, page_size=page_size
    )
    return schemas_catalog.SnapshotListOut(
        items=[schemas_catalog.SnapshotOut.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/collections/{collection_id}/episode-events",
    response_model=schemas_catalog.EpisodeEventListOut,
    summary="Eventi stagione/episodio delle serie madri nella collezione",
)
def list_collection_episode_events(
    collection_id: uuid.UUID,
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.EpisodeEventListOut:
    items, total = tv_events_service.list_collection_episode_events(db, collection_id, limit=limit)
    return schemas_catalog.EpisodeEventListOut(
        items=[schemas_catalog.EpisodeEventOut.model_validate(item) for item in items],
        total=total,
    )


def _static_items_out(
    db: Session,
    collection,
    *,
    added: int = 0,
    skipped: int = 0,
    removed: int = 0,
    reordered: bool = False,
) -> schemas_catalog.StaticItemsOut:
    views: list = []
    snapshot_id = collection.last_valid_snapshot_id
    if snapshot_id is not None:
        views, _ = snapshots_service.list_snapshot_items(
            db, snapshot_id, page=1, page_size=static_collections_service.MAX_STATIC_ITEMS
        )
    items = [schemas_catalog.SnapshotItemOut.model_validate(view) for view in views]
    return schemas_catalog.StaticItemsOut(
        collection_id=collection.id,
        snapshot_id=snapshot_id,
        items_count=len(items),
        added=added,
        skipped=skipped,
        removed=removed,
        reordered=reordered,
        items=items,
    )


@router.get(
    "/collections/{collection_id}/items",
    response_model=schemas_catalog.StaticItemsOut,
    summary="Elementi di una collezione statica (ordine corrente)",
)
def list_static_items(
    collection_id: uuid.UUID,
    db: Session = Depends(get_db_dep),
    _user: AppUser = Depends(get_current_user),
) -> schemas_catalog.StaticItemsOut:
    collection = static_collections_service.require_static_collection(db, collection_id)
    return _static_items_out(db, collection)


@router.post(
    "/collections/{collection_id}/items",
    response_model=schemas_catalog.StaticItemsOut,
    dependencies=[Depends(require_csrf)],
    summary="Aggiunge titoli a una collezione statica (dedup per identità)",
)
def add_static_items(
    collection_id: uuid.UUID,
    payload: StaticItemsAddIn,
    db: Session = Depends(get_db_dep),
    user: AppUser = Depends(get_current_user),
) -> schemas_catalog.StaticItemsOut:
    inputs = [
        static_collections_service.StaticItemInput(
            media_type=item.media_type,
            tmdb_id=item.tmdb_id,
            imdb_id=item.imdb_id,
            tvdb_id=item.tvdb_id,
            title=item.title,
            year=item.year,
            poster_url=item.poster_url,
        )
        for item in payload.items
    ]
    collection, added, skipped = static_collections_service.add_items(
        db, collection_id, inputs, actor_user_id=user.id
    )
    return _static_items_out(db, collection, added=added, skipped=skipped)


@router.delete(
    "/collections/{collection_id}/items",
    response_model=schemas_catalog.StaticItemsOut,
    dependencies=[Depends(require_csrf)],
    summary="Rimuove titoli da una collezione statica",
)
def remove_static_items(
    collection_id: uuid.UUID,
    payload: StaticItemsRemoveIn,
    db: Session = Depends(get_db_dep),
    user: AppUser = Depends(get_current_user),
) -> schemas_catalog.StaticItemsOut:
    collection, removed = static_collections_service.remove_items(
        db, collection_id, payload.media_ids, actor_user_id=user.id
    )
    return _static_items_out(db, collection, removed=removed)


@router.put(
    "/collections/{collection_id}/items/order",
    response_model=schemas_catalog.StaticItemsOut,
    dependencies=[Depends(require_csrf)],
    summary="Riordina una collezione statica (elenco completo degli id)",
)
def reorder_static_items(
    collection_id: uuid.UUID,
    payload: StaticItemsOrderIn,
    db: Session = Depends(get_db_dep),
    user: AppUser = Depends(get_current_user),
) -> schemas_catalog.StaticItemsOut:
    collection = static_collections_service.reorder_items(
        db, collection_id, payload.media_ids, actor_user_id=user.id
    )
    return _static_items_out(db, collection, reordered=True)


@router.post(
    "/collections",
    status_code=201,
    response_model=schemas_catalog.CollectionOut,
    dependencies=[Depends(require_csrf)],
    summary="Crea una collezione TMDb",
)
def create_collection(
    payload: schemas_catalog.CollectionCreateIn,
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    user: AppUser = Depends(get_current_user),
) -> schemas_catalog.CollectionOut:
    summary = collection_admin.create_collection(db, settings, payload, actor_user_id=user.id)
    return schemas_catalog.CollectionOut.model_validate(summary)


@router.patch(
    "/collections/{collection_id}",
    response_model=schemas_catalog.CollectionOut,
    dependencies=[Depends(require_csrf)],
    summary="Modifica una collezione esistente",
)
def update_collection(
    collection_id: uuid.UUID,
    payload: schemas_catalog.CollectionUpdateIn,
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    user: AppUser = Depends(get_current_user),
) -> schemas_catalog.CollectionOut:
    summary = collection_admin.update_collection(
        db, settings, collection_id, payload, actor_user_id=user.id
    )
    return schemas_catalog.CollectionOut.model_validate(summary)


@router.delete(
    "/collections/{collection_id}",
    status_code=204,
    dependencies=[Depends(require_csrf)],
    summary="Elimina una collezione e i suoi dati locali",
)
def delete_collection(
    collection_id: uuid.UUID,
    db: Session = Depends(get_db_dep),
    admin: AppUser = Depends(require_admin),
) -> None:
    collection_admin.delete_collection(db, collection_id, actor_user_id=admin.id)


@router.post(
    "/collections/{collection_id}/acquire",
    status_code=202,
    response_model=schemas_catalog.AcquireOut,
    dependencies=[Depends(require_csrf)],
    summary="Avvia l'acquisizione della collezione",
)
def acquire_collection(
    collection_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db_dep),
    settings: Settings = Depends(get_settings_dep),
    user: AppUser = Depends(get_current_user),
) -> schemas_catalog.AcquireOut:
    accepted = collection_admin.enqueue_collection_acquisition(
        db,
        settings,
        collection_id,
        actor_user_id=user.id,
        ip=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
        request_id=get_request_id(request),
    )
    return schemas_catalog.AcquireOut(
        job_id=accepted.job_id,
        collection_id=accepted.collection_id,
        status=accepted.status,
        snapshot_id=accepted.snapshot_id,
    )
