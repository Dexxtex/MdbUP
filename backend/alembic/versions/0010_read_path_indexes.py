"""read-path and retention indexes

Revision ID: 0010_read_path_indexes
Revises: 0009_static_collections
Create Date: 2026-12-15 21:30:00

Adds the indexes used by the hot read paths (runs, operations, catalog changes,
retention cleanup) without changing any column or constraint.
"""

from __future__ import annotations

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


def upgrade() -> None:
    for name, table, columns in INDEXES:
        op.create_index(name, table, list(columns), unique=False)


def downgrade() -> None:
    for name, table, _columns in reversed(INDEXES):
        op.drop_index(name, table_name=table)
