"""Migration 0009: kind STATIC and nullable provider on collection."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

import pytest
import sqlalchemy as sa

MIGRATION_PATH = (
    Path(__file__).resolve().parents[2] / "alembic" / "versions" / "0009_static_collections.py"
)
DDL = """
CREATE TABLE provider (id VARCHAR(32) PRIMARY KEY);
CREATE TABLE collection (
    id VARCHAR(32) PRIMARY KEY,
    provider_id VARCHAR(32) REFERENCES provider(id),
    kind VARCHAR(24) NOT NULL,
    CONSTRAINT ck_collection_kind_valid CHECK (
        kind IN ('CATALOG', 'RECENTLY_ADDED', 'UPCOMING', 'CHART', 'CUSTOM_FILTER')
    )
);
"""
NOT_NULL_DDL = DDL.replace(
    "provider_id VARCHAR(32) REFERENCES provider(id),",
    "provider_id VARCHAR(32) NOT NULL REFERENCES provider(id),",
)


def _load_migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_0009", MIGRATION_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _run(engine: sa.Engine, action: str) -> None:
    module = _load_migration()
    with engine.begin() as connection:
        context = sa.engine.Connection  # noqa: F841 - keep linter calm about aliases
        from alembic.migration import MigrationContext
        from alembic.operations import Operations

        ctx = MigrationContext.configure(connection)
        with Operations.context(ctx):
            getattr(module, action)()


def _engine(ddl: str) -> sa.Engine:
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        for statement in ddl.split(";"):
            if statement.strip():
                connection.execute(sa.text(statement))
    return engine


def test_revision_chain() -> None:
    module = _load_migration()
    assert module.revision == "0009_static_collections"
    assert module.down_revision == "0008_remove_seed_providers"


def test_upgrade_allows_static_kind_and_null_provider() -> None:
    engine = _engine(NOT_NULL_DDL)
    _run(engine, "upgrade")
    with engine.begin() as connection:
        connection.execute(
            sa.text("INSERT INTO collection (id, provider_id, kind) VALUES ('c1', NULL, 'STATIC')")
        )
        row = connection.execute(
            sa.text("SELECT kind, provider_id FROM collection WHERE id = 'c1'")
        ).one()
        assert row.kind == "STATIC" and row.provider_id is None
        with pytest.raises(sa.exc.IntegrityError):
            connection.execute(
                sa.text(
                    "INSERT INTO collection (id, provider_id, kind) VALUES ('c2', NULL, 'BOGUS')"
                )
            )
    # Idempotente: una seconda esecuzione non solleva.
    _run(engine, "upgrade")


def test_downgrade_removes_static_and_restores_not_null() -> None:
    engine = _engine(NOT_NULL_DDL)
    _run(engine, "upgrade")
    with engine.begin() as connection:
        connection.execute(sa.text("INSERT INTO provider (id) VALUES ('p1')"))
        connection.execute(
            sa.text("INSERT INTO collection (id, provider_id, kind) VALUES ('c1', NULL, 'STATIC')")
        )
        connection.execute(
            sa.text("INSERT INTO collection (id, provider_id, kind) VALUES ('c2', 'p1', 'CATALOG')")
        )
    _run(engine, "downgrade")
    with engine.begin() as connection:
        rows = connection.execute(sa.text("SELECT id FROM collection")).scalars().all()
        assert rows == ["c2"]
        with pytest.raises(sa.exc.IntegrityError):
            connection.execute(
                sa.text(
                    "INSERT INTO collection (id, provider_id, kind) VALUES ('c3', NULL, 'CATALOG')"
                )
            )
