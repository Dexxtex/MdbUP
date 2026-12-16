"""Regression guard for the run state machine (reconcile may block a VERIFYING run)."""

from __future__ import annotations

from app.domain.enums import SyncRunStatus
from app.repositories import runs as runs_repo


def test_verifying_can_transition_to_blocked() -> None:
    allowed = runs_repo.ALLOWED_TRANSITIONS[SyncRunStatus.VERIFYING.value]
    assert SyncRunStatus.BLOCKED.value in allowed
    assert SyncRunStatus.PARTIAL.value in allowed


def test_blocked_run_is_terminal() -> None:
    assert runs_repo.ALLOWED_TRANSITIONS[SyncRunStatus.BLOCKED.value] == frozenset()
