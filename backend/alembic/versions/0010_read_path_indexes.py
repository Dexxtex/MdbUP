"""read-path and retention indexes

Revision ID: 0010_read_path_indexes
Revises: 0009_static_collections
Create Date: 2026-12-15 21:30:00

Adds the indexes used by the hot read paths (runs, operations, catalog changes,
retention cleanup) without changing any column or constraint.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0010_read_path_indexes"
down_revision = "0009_static_collections"
branch_labels = None
depends_on = None

INDEXES: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("snapshot_started_idx", "collection_snapshot", ("started_at",)),
    ("episode_event_snapshot_idx", "episode_event", ("snapshot_id", "show_media_id")),
    ("run_created_idx", "sync_run", ("created_at",)),
    ("run_status_created_idx", "sync_run", ("status", "created_at")),
    ("run_target_created_idx", "sync_run", ("target_id", "created_at")),
    (
        "sync_operation_run_created_idx",
        "sync_operation",
        ("run_id", "created_at", "id"),
    ),
)


def _has_index(bind: sa.engine.Connection, table: str, name: str) -> bool:
    return name in {index["name"] for index in sa.inspect(bind).get_indexes(table)}


def upgrade() -> None:
    # 0001_initial uses Base.metadata.create_all with the *current* models, so a
    # fresh database already ships these model indexes. Create only the ones
    # missing on databases created before the model change (idempotent).
    bind = op.get_bind()
    for name, table, columns in INDEXES:
        if not _has_index(bind, table, name):
            op.create_index(name, table, list(columns), unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    for name, table, _columns in reversed(INDEXES):
        if _has_index(bind, table, name):
            op.drop_index(name, table_name=table)
