"""static collections: kind STATIC and nullable provider

Revision ID: 0009_static_collections
Revises: 0008_remove_seed_providers
Create Date: 2026-12-14 18:00:00

A static collection is curated by hand: it has no provider (the FK becomes
nullable) and its items live in materialized snapshots. ``kind`` accepts the
new ``STATIC`` value; the check constraint is rebuilt with the full list.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0009_static_collections"
down_revision = "0008_remove_seed_providers"
branch_labels = None
depends_on = None

TABLE = "collection"
KIND_CONSTRAINT = "ck_collection_kind_valid"
STATIC_KINDS = (
    "CATALOG",
    "RECENTLY_ADDED",
    "UPCOMING",
    "CHART",
    "CUSTOM_FILTER",
    "STATIC",
)
OLD_KINDS = STATIC_KINDS[:-1]


def _kind_check(kinds: tuple[str, ...]) -> str:
    rendered = ", ".join(f"'{value}'" for value in kinds)
    return f"kind IN ({rendered})"


def _check_names(bind: sa.engine.Connection) -> set[str]:
    inspector = sa.inspect(bind)
    try:
        rows = inspector.get_check_constraints(TABLE)
    except NotImplementedError:  # pragma: no cover - dialect without reflection
        return set()
    return {str(row.get("name")) for row in rows if row.get("name")}


def _provider_nullable(bind: sa.engine.Connection) -> bool | None:
    for column in sa.inspect(bind).get_columns(TABLE):
        if column["name"] == "provider_id":
            return bool(column.get("nullable", True))
    return None


def upgrade() -> None:
    bind = op.get_bind()
    checks = _check_names(bind)
    nullable = _provider_nullable(bind)
    with op.batch_alter_table(TABLE) as batch:
        if nullable is False:
            batch.alter_column("provider_id", existing_type=sa.Uuid(), nullable=True)
        if KIND_CONSTRAINT in checks:
            batch.drop_constraint(KIND_CONSTRAINT, type_="check")
            batch.create_check_constraint(KIND_CONSTRAINT, _kind_check(STATIC_KINDS))


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(sa.text(f"DELETE FROM {TABLE} WHERE kind = 'STATIC'"))
    checks = _check_names(bind)
    nullable = _provider_nullable(bind)
    with op.batch_alter_table(TABLE) as batch:
        if KIND_CONSTRAINT in checks:
            batch.drop_constraint(KIND_CONSTRAINT, type_="check")
            batch.create_check_constraint(KIND_CONSTRAINT, _kind_check(OLD_KINDS))
        if nullable is True:
            batch.alter_column("provider_id", existing_type=sa.Uuid(), nullable=False)
