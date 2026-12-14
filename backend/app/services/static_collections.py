"""Static (hand-curated) collections: item CRUD and materialized snapshots.

A static collection stores no separate item table: every change (add, remove,
reorder) writes a new immutable snapshot — ``COMPLETE``/``CLEAN`` and valid when
non-empty — and moves ``last_valid_snapshot_id``. Previews, bindings and runs
therefore read a static collection exactly like any other collection, with no
special case in planning. An empty list has no valid snapshot on purpose: a
MIRROR sync must never see an empty source.
"""

from __future__ import annotations

import hashlib
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.db.models import Collection, CollectionSnapshot, Media, SnapshotItem, Source
from app.domain.enums import (
    STATIC_SOURCE_KEY,
    AuditActorType,
    CollectionKind,
    DateBasis,
    MediaType,
    ResolutionStatus,
    SourceStatus,
    SourceType,
)
from app.domain.errors import NotFoundError, ValidationError
from app.repositories import audit
from app.repositories import collections as collections_repo
from app.repositories import media as media_repo
from app.repositories import snapshots as snapshots_repo
from app.repositories import sources as sources_repo

MAX_STATIC_ITEMS = 5000


@dataclass(frozen=True)
class StaticItemInput:
    """One title as the API receives it: at least one external id."""

    media_type: str
    tmdb_id: int | None = None
    imdb_id: str | None = None
    tvdb_id: int | None = None
    title: str | None = None
    year: int | None = None
    poster_url: str | None = None


def ensure_static_source(db: Session) -> Source:
    """The local pseudo-source of static collections, created on first use."""
    source = sources_repo.get_source_by_key(db, STATIC_SOURCE_KEY)
    if source is not None:
        return source
    source = Source(
        key=STATIC_SOURCE_KEY,
        name="Collezione statica",
        type=SourceType.MANUAL_CSV.value,
        base_url=None,
        origin_default="CUSTOM",
        status=SourceStatus.OK.value,
        capabilities={
            "catalog": False,
            "ordering": True,
            "requires_credentials": False,
            "static_manual": True,
            "notes": "Lista curata a mano: nessuna acquisizione da fonte.",
        },
        requires_contract=False,
        is_official=False,
    )
    db.add(source)
    db.flush()
    return source


def require_static_collection(db: Session, collection_id: uuid.UUID) -> Collection:
    collection = collections_repo.get_collection(db, collection_id)
    if collection is None:
        raise NotFoundError(
            "Collezione non trovata.", details={"collection_id": str(collection_id)}
        )
    if collection.kind != CollectionKind.STATIC.value:
        raise ValidationError(
            "La collezione non è statica: gli item si gestiscono solo nelle collezioni statiche.",
            code="NOT_STATIC_COLLECTION",
            details={"collection_id": str(collection_id), "kind": collection.kind},
        )
    return collection


def _current_media(db: Session, collection: Collection) -> list[Media]:
    if collection.last_valid_snapshot_id is None:
        return []
    snapshot = snapshots_repo.get_snapshot(db, collection.last_valid_snapshot_id)
    if snapshot is None:
        return []
    base_id = snapshots_repo.items_snapshot_id(db, snapshot)
    rows = db.execute(
        select(Media)
        .join(SnapshotItem, SnapshotItem.media_id == Media.id)
        .where(SnapshotItem.snapshot_id == base_id)
        .order_by(SnapshotItem.position)
    ).scalars()
    return list(rows)


def _resolve_media(db: Session, item: StaticItemInput) -> Media:
    media_type = MediaType(item.media_type)
    imdb_id = item.imdb_id.strip() if item.imdb_id else None
    media: Media | None = None
    if item.tmdb_id is not None:
        media = media_repo.find_by_tmdb(db, media_type, item.tmdb_id)
    if media is None and imdb_id:
        media = media_repo.find_by_imdb(db, media_type, imdb_id)
    if media is None and item.tvdb_id is not None:
        media = db.scalar(
            select(Media).where(Media.media_type == media_type.value, Media.tvdb_id == item.tvdb_id)
        )
    if media is None:
        media = Media(
            media_type=media_type.value,
            tmdb_id=item.tmdb_id,
            imdb_id=imdb_id,
            tvdb_id=item.tvdb_id,
            title=(item.title or "Senza titolo")[:512],
            release_year=item.year,
            metadata_json={"poster_url": item.poster_url} if item.poster_url else {},
            resolution_status=ResolutionStatus.RESOLVED.value,
        )
        db.add(media)
        db.flush()
        return media
    if (
        item.tmdb_id is not None
        and media.tmdb_id is None
        and media_repo.find_by_tmdb(db, media_type, item.tmdb_id) is None
    ):
        media.tmdb_id = item.tmdb_id
    if (
        imdb_id
        and media.imdb_id is None
        and media_repo.find_by_imdb(db, media_type, imdb_id) is None
    ):
        media.imdb_id = imdb_id
    if item.tvdb_id is not None and media.tvdb_id is None:
        media.tvdb_id = item.tvdb_id
    metadata = dict(media.metadata_json or {})
    if item.poster_url and not metadata.get("poster_url"):
        metadata["poster_url"] = item.poster_url
        media.metadata_json = metadata
    if item.title and not media.title:
        media.title = item.title[:512]
    if item.year is not None and media.release_year is None:
        media.release_year = item.year
    db.flush()
    return media


def _checksum(media_rows: list[Media]) -> str:
    """Order-sensitive digest: a reorder is a new snapshot."""
    body = "\n".join(f"{position}:{media.id}" for position, media in enumerate(media_rows))
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def materialize(db: Session, collection: Collection, media_rows: list[Media]) -> CollectionSnapshot:
    """Write a new snapshot from the ordered item list and move the pointer."""
    now = utcnow()
    has_items = bool(media_rows)
    snapshot = CollectionSnapshot(
        collection_id=collection.id,
        status="COMPLETE",
        quality="CLEAN" if has_items else "ANOMALY",
        is_valid=has_items,
        started_at=now,
        finished_at=now,
        pages_expected=1,
        pages_fetched=1,
        items_count=len(media_rows),
        resolved_count=len(media_rows),
        unresolved_count=0,
        duplicate_count=0,
        error_count=0,
        errors=[],
        warnings=[],
        checksum=_checksum(media_rows),
        invalid_reason=None if has_items else "empty",
        last_verified_at=now,
    )
    db.add(snapshot)
    db.flush()
    for position, media in enumerate(media_rows):
        if media.tmdb_id is not None:
            source_item_id: str | None = str(media.tmdb_id)
        elif media.imdb_id:
            source_item_id = media.imdb_id
        elif media.tvdb_id is not None:
            source_item_id = str(media.tvdb_id)
        else:
            source_item_id = str(media.id)
        snapshots_repo.add_item(
            db,
            snapshot,
            position=position,
            media_id=media.id,
            source_item_id=source_item_id,
            source_payload={"static": True, "_offer_types": []},
            source_date_created=None,
            date_basis=DateBasis.UNKNOWN.value,
            resolution_status=ResolutionStatus.RESOLVED.value,
            availability_status="CURRENT",
        )
    collections_repo.set_last_valid_snapshot(db, collection, snapshot.id if has_items else None)
    db.flush()
    return snapshot


def current_items(db: Session, collection: Collection) -> list[Media]:
    return _current_media(db, collection)


def add_items(
    db: Session,
    collection_id: uuid.UUID,
    items: list[StaticItemInput],
    *,
    actor_user_id: uuid.UUID | None = None,
) -> tuple[Collection, int, int]:
    """Append items (skipping duplicates); returns (collection, added, skipped)."""
    collection = require_static_collection(db, collection_id)
    current = _current_media(db, collection)
    known = {media.id for media in current}
    added = 0
    skipped = 0
    for item in items:
        media = _resolve_media(db, item)
        if media.id in known:
            skipped += 1
            continue
        known.add(media.id)
        current.append(media)
        added += 1
    if len(current) > MAX_STATIC_ITEMS:
        raise ValidationError(
            f"Una collezione statica può contenere al massimo {MAX_STATIC_ITEMS} elementi.",
            code="STATIC_TOO_LARGE",
            details={"max": MAX_STATIC_ITEMS},
        )
    snapshot = materialize(db, collection, current)
    audit.record(
        db,
        action="collection_items_added",
        entity_type="collection",
        entity_id=str(collection.id),
        actor_user_id=actor_user_id,
        actor_type=AuditActorType.USER if actor_user_id else AuditActorType.SYSTEM,
        after={"added": added, "skipped": skipped, "snapshot_id": str(snapshot.id)},
    )
    db.commit()
    return collection, added, skipped


def remove_items(
    db: Session,
    collection_id: uuid.UUID,
    media_ids: list[uuid.UUID],
    *,
    actor_user_id: uuid.UUID | None = None,
) -> tuple[Collection, int]:
    collection = require_static_collection(db, collection_id)
    current = _current_media(db, collection)
    wanted = set(media_ids)
    remaining = [media for media in current if media.id not in wanted]
    removed = len(current) - len(remaining)
    snapshot = materialize(db, collection, remaining)
    audit.record(
        db,
        action="collection_items_removed",
        entity_type="collection",
        entity_id=str(collection.id),
        actor_user_id=actor_user_id,
        actor_type=AuditActorType.USER if actor_user_id else AuditActorType.SYSTEM,
        after={"removed": removed, "snapshot_id": str(snapshot.id)},
    )
    db.commit()
    return collection, removed


def reorder_items(
    db: Session,
    collection_id: uuid.UUID,
    media_ids: list[uuid.UUID],
    *,
    actor_user_id: uuid.UUID | None = None,
) -> Collection:
    """Apply a full order: the ids must be exactly the current item set."""
    collection = require_static_collection(db, collection_id)
    current = _current_media(db, collection)
    by_id = {media.id: media for media in current}
    requested = list(media_ids)
    if len(requested) != len(set(requested)) or set(requested) != set(by_id):
        raise ValidationError(
            "L'ordine deve elencare esattamente gli elementi attuali, senza duplicati.",
            code="STATIC_ORDER_MISMATCH",
            details={"expected": len(by_id), "received": len(requested)},
        )
    ordered = [by_id[media_id] for media_id in requested]
    snapshot = materialize(db, collection, ordered)
    audit.record(
        db,
        action="collection_items_reordered",
        entity_type="collection",
        entity_id=str(collection.id),
        actor_user_id=actor_user_id,
        actor_type=AuditActorType.USER if actor_user_id else AuditActorType.SYSTEM,
        after={"items": len(ordered), "snapshot_id": str(snapshot.id)},
    )
    db.commit()
    return collection
