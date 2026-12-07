"""AG-UI degraded mode: fallback ids never collide with Mongo seqs allocated after recovery.

During a MongoDB outage a broker publishes "fallback" events: they take no log
seq, carry ``event_id`` = the last durable seq they follow and a
``fallback_id`` ("fb:<worker>:<n>"). When Mongo returns, the next allocated
seq is strictly greater than every id a client has seen, so nothing is
dropped and ordering is kept.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any, List

from core.protocol_gateway import AGUIRunLog, AGUIStreamBroker, _coerce_agui_event, agui_event_to_ai_sdk_chunks
from tests.os_fakes import FakeDB, FakeRedis, FakeRedisBroker
from tests.test_agui_durable_log import _collect, _getter, _pub, _wait


class OutageDB:
    """A worker's view of the shared FakeDB that can lose its connection."""

    def __init__(self, db: FakeDB):
        self._db = db
        self.down = False

    def __getitem__(self, name):
        if self.down:
            raise ConnectionError("mongo down")
        return self._db[name]


def _worker(view: OutageDB, redis=None) -> AGUIStreamBroker:
    broker = AGUIStreamBroker()
    broker.attach_log(AGUIRunLog(view))
    broker.listener_backoff_seconds = 0.05
    if redis is not None:
        broker.attach_redis(_getter(redis))
    return broker


def _recover(view: OutageDB, *brokers: AGUIStreamBroker) -> None:
    view.down = False
    for b in brokers:
        b._log_down_until = 0.0  # skip the fail-open cooldown


def _key(e) -> Any:
    return e.fallback_id or e.event_id


async def test_single_worker_outage_then_recovery_drops_nothing():
    view = OutageDB(FakeDB())
    a = _worker(view)
    got: List[Any] = []
    ready = asyncio.Event()
    task = asyncio.create_task(_collect(a, "krun_1", got, ready, heartbeat_seconds=5.0))
    await ready.wait()

    await _pub(a, "krun_1", "kernel_run_started")
    await _pub(a, "krun_1", "kernel_wave_started", n=1)
    view.down = True
    fb1 = await _pub(a, "krun_1", "kernel_task_updated", n="fb1")
    fb2 = await _pub(a, "krun_1", "kernel_task_updated", n="fb2")
    _recover(view, a)
    d3 = await _pub(a, "krun_1", "kernel_task_updated", n=3)
    await _pub(a, "krun_1", "kernel_task_updated", n=4)
    await _pub(a, "krun_1", "kernel_run_completed", status="completed")
    await asyncio.wait_for(task, timeout=2.0)

    assert (fb1.event_id, fb2.event_id) == (2, 2) and fb1.fallback_id != fb2.fallback_id
    assert d3.event_id == 3 and d3.fallback_id is None  # the old code gave fb1 id 3: this one was dropped
    assert [(e.event_id, e.fallback_id is not None) for e in got] == [
        (1, False), (2, False), (2, True), (2, True), (3, False), (4, False), (5, False),
    ]
    assert [e.payload.get("n") for e in got[1:6]] == [1, "fb1", "fb2", 3, 4]

    # Replay on this worker merges the in-memory fallback events after the durable seq they follow.
    replay = [ev async for ev in a.subscribe("krun_1", project_id="p1")]
    assert [_key(e) for e in replay] == [1, 2, fb1.fallback_id, fb2.fallback_id, 3, 4, 5]
    # Resuming from Last-Event-ID 2 still gets the fallback events (at-least-once, de-dupe by fallback_id).
    resumed = [ev async for ev in a.subscribe("krun_1", after_event_id=2, project_id="p1")]
    assert [_key(e) for e in resumed] == [fb1.fallback_id, fb2.fallback_id, 3, 4, 5]


async def test_two_workers_interleaved_during_partial_outage_and_recovery():
    db, fabric = FakeDB(), FakeRedisBroker()
    view_a, view_b = OutageDB(db), OutageDB(db)
    a = _worker(view_a, FakeRedis(fabric))
    b = _worker(view_b, FakeRedis(fabric))
    got_b: List[Any] = []
    got_a: List[Any] = []
    ready_a, ready_b = asyncio.Event(), asyncio.Event()
    task_b = asyncio.create_task(_collect(b, "krun_2", got_b, ready_b, heartbeat_seconds=5.0))
    task_a = asyncio.create_task(_collect(a, "krun_2", got_a, ready_a, heartbeat_seconds=5.0))
    await ready_a.wait()
    await ready_b.wait()
    await _wait(lambda: sum(1 for ps in fabric.pubsubs if ps.patterns) >= 2)
    try:
        await _pub(a, "krun_2", "kernel_run_started")  # durable 1
        await _wait(lambda: len(got_b) == 1)
        view_a.down = True  # only A loses Mongo
        await _pub(a, "krun_2", "kernel_task_updated", n="a-fb1")
        await _wait(lambda: len(got_b) == 2)
        await _pub(b, "krun_2", "kernel_task_updated", n="b-2")  # durable 2 from the healthy worker
        await _wait(lambda: len(got_a) == 3)
        await _pub(a, "krun_2", "kernel_task_updated", n="a-fb2")  # pinned to 2 now
        await _wait(lambda: len(got_b) == 4)
        view_b.down = True  # now a full outage
        await _pub(b, "krun_2", "kernel_task_updated", n="b-fb1")
        await _wait(lambda: len(got_a) == 5)  # cross-worker fallback events arrive in pub/sub order
        await _pub(a, "krun_2", "kernel_task_updated", n="a-fb3")
        await _wait(lambda: len(got_b) == 6 and len(got_a) == 6)
        _recover(view_a, a)
        _recover(view_b, b)
        await _pub(a, "krun_2", "kernel_task_updated", n="a-3")  # durable 3: would clash with old ids
        await _pub(b, "krun_2", "kernel_task_updated", n="b-4")
        await _pub(a, "krun_2", "kernel_run_completed", status="completed")
        await asyncio.wait_for(asyncio.gather(task_a, task_b), timeout=3.0)
    finally:
        await a.aclose()
        await b.aclose()

    expected = ["a-fb1", "b-2", "a-fb2", "b-fb1", "a-fb3", "a-3", "b-4"]
    for got in (got_a, got_b):
        assert [e.payload.get("n") for e in got[1:-1]] == expected
        assert got[0].kernel_event == "kernel_run_started" and got[-1].kernel_event == "kernel_run_completed"
        durable = [e.event_id for e in got if e.fallback_id is None]
        assert durable == [1, 2, 3, 4, 5]  # every durable seq, once, in order
        fallback_ids = [e.fallback_id for e in got if e.fallback_id is not None]
        assert len(fallback_ids) == len(set(fallback_ids)) == 4
        # Ids never go backwards, and no fallback event took a later durable seq.
        ids = [e.event_id for e in got]
        assert ids == sorted(ids)
        assert all(e.event_id <= 2 for e in got if e.fallback_id is not None)
    # Both workers agree on each fallback event's identity.
    assert [e.fallback_id for e in got_a if e.fallback_id] == [e.fallback_id for e in got_b if e.fallback_id]


async def test_remote_fallback_redelivery_is_deduplicated_and_events_are_schema_valid():
    db, fabric = FakeDB(), FakeRedisBroker()
    view = OutageDB(db)
    a = _worker(view)
    b = _worker(OutageDB(db))
    b._subscribers["krun_3"] = {asyncio.Queue()}
    view.down = True
    ev = await _pub(a, "krun_3", "kernel_task_updated", n=1)
    assert ev.event_id == 0 and ev.fallback_id

    wire = ev.to_dict()
    assert wire["fallback_id"] == ev.fallback_id
    assert _coerce_agui_event(json.loads(json.dumps(wire)), "krun_3") is not None
    msg = {"type": "pmessage", "channel": "forge:agui:run:krun_3",
           "data": json.dumps({"o": a.instance_id, "e": wire})}
    first = await b.handle_pubsub_message_async(msg)
    assert first is not None and first.fallback_id == ev.fallback_id and first.event_id == 0
    assert await b.handle_pubsub_message_async(msg) is None
    assert b.handle_pubsub_message(msg) is None
    assert b._counters.get("krun_3", 0) == 0  # fallback events never advance the durable cursor

    # A durable event's dict is unchanged (no fallback_id key); AI SDK part ids stay unique.
    durable = await _pub(b, "krun_3", "kernel_task_updated", n=2)
    assert "fallback_id" not in durable.to_dict() and durable.event_id == 1
    assert f"ev_{ev.fallback_id}" in agui_event_to_ai_sdk_chunks(ev)[0]
    # A malformed fallback_id is rejected.
    assert _coerce_agui_event({**wire, "fallback_id": "bad id!"}, "krun_3") is None


async def test_legacy_mode_without_a_log_is_unchanged():
    a = AGUIStreamBroker()
    e1 = await _pub(a, "krun_4", "kernel_run_started")
    e2 = await _pub(a, "krun_4", "kernel_run_completed")
    assert (e1.event_id, e2.event_id) == (1, 2) and e1.fallback_id is None
    assert "fallback_id" not in e1.to_dict()
