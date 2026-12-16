"""Retry backoff/jitter and write-throttle unit tests."""

from __future__ import annotations

import random

from app.services.sync import WriteThrottle, next_delay


def test_retry_after_has_precedence() -> None:
    assert next_delay(1, 12.5) == 12.5
    assert next_delay(5, 0.0) == 0.0


def test_backoff_grows_and_is_capped_with_jitter() -> None:
    rng = random.Random(7)
    delays = [next_delay(attempt, None, rng=rng) for attempt in range(1, 9)]
    # Jitter is applied after the cap, so the ceiling is 30 * 1.2.
    assert all(0 < delay <= 36 for delay in delays)
    assert delays[0] < delays[-1]


def test_write_throttle_waits_when_budget_is_exhausted() -> None:
    sleeps: list[float] = []
    throttle = WriteThrottle(capacity=10, window_seconds=300)
    throttle.acquire(10, sleep=sleeps.append)
    assert sleeps == []
    throttle.acquire(1, sleep=sleeps.append)
    assert len(sleeps) == 1
    assert sleeps[0] > 0


class _FakeBudgetRedis:
    def __init__(self) -> None:
        self.used = 0
        self.sleeps = 0

    def eval(self, script, numkeys, key, count, capacity, window):
        count = int(count)
        capacity = int(capacity)
        if self.used + count > capacity:
            return [0, 1]
        self.used += count
        return [1, 0]


def test_write_throttle_uses_shared_redis_budget(monkeypatch) -> None:
    sleeps: list[float] = []
    fake = _FakeBudgetRedis()
    throttle = WriteThrottle(capacity=2, window_seconds=60, redis_url="redis://example/0")
    monkeypatch.setattr(throttle, "_redis", fake)
    throttle.acquire(2, sleep=sleeps.append)
    assert fake.used == 2
    # Al terzo write il budget Redis è esaurito: aspetta e ritenta fino a 100 volte.
    throttle.acquire(1, sleep=sleeps.append)
    assert len(sleeps) == 100
