"""Durable AG-UI run log: replay, gap fill after a Redis outage, TTL/cap, no duplicates.

Two ``AGUIStreamBroker`` instances sharing one ``FakeDB`` (the Mongo log) and
one ``FakeRedisBroker`` (pub/sub) model two worker processes.
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any, List

from core.protocol_gateway import (
    AGUI_COMPACTED_EVENT,
    AGUI_COUNTER_COLLECTION,
    AGUI_LOG_COLLECTION,
    AGUI_LOG_TTL_SECONDS,
    AGUIRunLog,
    AGUIStreamBroker,
)
from tests.os_fakes import FakeDB, FakePubSub, FakeRedis, FakeRedisBroker


class FlakyPubSub(FakePubSub):
    def __init__(self, broker, owner):
        super().__init__(broker)
        self.owner = owner

    async def get_message(self, ignore_subscribe_messages=True, timeout=1.0):
        if self.owner.down:
            raise ConnectionError("redis down")
        return await super().get_message(ignore_subscribe_messages, timeout=min(timeout, 0.05))


class FlakyRedis(FakeRedis):
    """A worker's Redis connection that can drop (its subscriptions are lost)."""

    def __init__(self, fabric):
        super().__init__(fabric)
        self.down = False

    def pubsub(self):
        if self.down:
            raise ConnectionError("redis down")
        return FlakyPubSub(self.broker, self)

    async def publish(self, channel, payload):
        if self.down:
            raise ConnectionError("redis down")
        return await super().publish(channel, payload)

    def go_down(self):
        self.down = True
        for ps in list(self.broker.pubsubs):
            if getattr(ps, "owner", None) is self:
                self.broker.pubsubs.remove(ps)  # messages published now never reach it


def _getter(redis):
    async def _get():
        return redis

    return _get


def _worker(db, redis=None, **log_kw) -> AGUIStreamBroker:
    broker = AGUIStreamBroker()
    broker.attach_log(AGUIRunLog(db, **log_kw))
    broker.listener_backoff_seconds = 0.05
    if redis is not None:
        broker.attach_redis(_getter(redis))
    return broker


async def _wait(cond, timeout=3.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if cond():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("condition not met in time")


async def _collect(broker, run_id, out: List[Any], ready: asyncio.Event, **kw):
    gen = broker.subscribe(run_id, **kw)
    ready.set()
    async for ev in gen:
        if ev.agui_type != "HEARTBEAT":
            out.append(ev)


async def _pub(broker, run_id, kernel_event, **payload):
    return await broker.publish(project_id="p1", run_id=run_id, kernel_event=kernel_event, payload=payload)


async def test_events_missed_during_redis_outage_are_backfilled_after_reconnect():
    db, fabric = FakeDB(), FakeRedisBroker()
    a = _worker(db, FakeRedis(fabric))
    b_redis = FlakyRedis(fabric)
    b = _worker(db, b_redis)
    got: List[Any] = []
    ready = asyncio.Event()
    # A long heartbeat: recovery must come from the listener, not the idle re-poll.
    task = asyncio.create_task(_collect(b, "krun_o", got, ready, heartbeat_seconds=30.0))
    await ready.wait()
    await _wait(lambda: any(getattr(ps, "owner", None) is b_redis and ps.patterns for ps in fabric.pubsubs))
    try:
        await _pub(a, "krun_o", "kernel_run_started")
        await _wait(lambda: len(got) == 1)

        b_redis.go_down()
        await _pub(a, "krun_o", "kernel_wave_started", wave_index=0)
        await _pub(a, "krun_o", "kernel_task_updated", id="t1")
        await asyncio.sleep(0.2)
        assert len(got) == 1  # missed live: B's subscription is gone

        b_redis.down = False  # Redis back: the listener reconnects and refills from the log
        await _wait(lambda: len(got) == 3)
        await _pub(a, "krun_o", "kernel_run_completed", status="completed")
        await asyncio.wait_for(task, timeout=3.0)
    finally:
        await a.aclose()
        await b.aclose()

    assert [e.kernel_event for e in got] == [
        "kernel_run_started", "kernel_wave_started", "kernel_task_updated", "kernel_run_completed",
    ]
    assert [e.event_id for e in got] == [1, 2, 3, 4]  # the run's log seq, same as on A
    assert got[2].payload == {"id": "t1"}


async def test_idle_subscriber_recovers_missed_events_from_the_log():
    db = FakeDB()
    a, b = _worker(db), _worker(db)  # no Redis at all: B only has the log
    got: List[Any] = []
    ready = asyncio.Event()
    task = asyncio.create_task(_collect(b, "krun_i", got, ready, heartbeat_seconds=0.05))
    await ready.wait()
    await _pub(a, "krun_i", "kernel_wave_started")
    await _pub(a, "krun_i", "kernel_run_completed")
    await asyncio.wait_for(task, timeout=3.0)
    assert [e.event_id for e in got] == [1, 2]


async def test_replay_on_reconnect_uses_last_event_id_on_any_worker():
    db = FakeDB()
    a, b = _worker(db), _worker(db)
    for name in ("kernel_run_started", "kernel_wave_started", "kernel_task_updated", "kernel_run_completed"):
        await _pub(a, "krun_r", name)

    # Reconnect to a different worker with Last-Event-ID: 2.
    resumed = [ev async for ev in b.subscribe("krun_r", after_event_id=2, project_id="p1")]
    assert [(e.event_id, e.kernel_event) for e in resumed] == [(3, "kernel_task_updated"), (4, "kernel_run_completed")]

    full = [ev async for ev in b.subscribe("krun_r")]
    assert [e.event_id for e in full] == [1, 2, 3, 4]
    assert [e.agui_type for e in full] == ["RUN_STARTED", "STEP_STARTED", "STATE_DELTA", "RUN_FINISHED"]

    # The log is project-scoped: another project's stream replays nothing.
    other = b.subscribe("krun_r", project_id="other", heartbeat_seconds=0.01)
    first = await other.__anext__()
    assert first.agui_type == "HEARTBEAT"
    await other.aclose()


async def _publish_window_run(db, run_id: str = "krun_c") -> AGUIStreamBroker:
    """head=2, tail=3: seqs 1 started, 2-7 tasks, 8 gate opened, 9-11 tasks, 12 completed."""
    a = _worker(db, head_per_run=2, tail_per_run=3)
    await _pub(a, run_id, "kernel_run_started")
    for i in range(6):
        await _pub(a, run_id, "kernel_task_updated", i=i)
    await _pub(a, run_id, "kernel_approval_required", gate={"gate_id": "g1"})
    for i in range(6, 9):
        await _pub(a, run_id, "kernel_task_updated", i=i)
    await _pub(a, run_id, "kernel_run_completed", status="completed")
    return a


async def test_log_has_ttl_and_unique_indexes_and_keeps_a_rolling_window_per_run():
    db = FakeDB()
    log = AGUIRunLog(db, head_per_run=2, tail_per_run=3)
    await log.ensure_indexes()
    ttl = {i["name"]: i for i in db[AGUI_LOG_COLLECTION].indexes + db[AGUI_COUNTER_COLLECTION].indexes}
    assert ttl["agui_events_ttl"]["expireAfterSeconds"] == AGUI_LOG_TTL_SECONDS == 7 * 24 * 3600
    assert ttl["agui_counters_ttl"]["expireAfterSeconds"] == AGUI_LOG_TTL_SECONDS
    assert ttl["agui_run_seq"]["unique"] is True

    await _publish_window_run(db)
    stored = sorted(d["seq"] for d in db[AGUI_LOG_COLLECTION].docs)
    # First 2 + last 3 + the lifecycle event (gate opened, seq 8) inside the compacted range.
    assert stored == [1, 2, 8, 10, 11, 12]
    assert all(d["project_id"] == "p1" and d["created_at"] is not None for d in db[AGUI_LOG_COLLECTION].docs)
    counter = await db[AGUI_COUNTER_COLLECTION].find_one({"run_id": "krun_c"})
    assert counter["compacted_upto"] == 9 and counter["seq"] == 12

    b = _worker(db, head_per_run=2, tail_per_run=3)
    started = time.monotonic()
    replay = [ev async for ev in b.subscribe("krun_c")]
    assert [(e.event_id, e.kernel_event) for e in replay] == [
        (1, "kernel_run_started"), (2, "kernel_task_updated"), (8, "kernel_approval_required"),
        (9, AGUI_COMPACTED_EVENT), (10, "kernel_task_updated"), (11, "kernel_task_updated"),
        (12, "kernel_run_completed"),
    ]
    marker = replay[3]
    assert marker.agui_type == "CUSTOM"
    assert marker.payload == {
        "from_event_id": 3, "to_event_id": 9, "skipped_count": 6,
        "retained_event_ids": [8], "reason": "rolling_window",
    }
    # Compacted seqs are known to be gone: a gap fill does not wait on them.
    b._subscribers["krun_c"] = {asyncio.Queue()}
    b._counters["krun_c"] = 2
    await b._fill_from_log("krun_c", upto=12)
    assert time.monotonic() - started < 0.5
    assert b._counters["krun_c"] == 12
    assert [e.event_id for e in b.get_history("krun_c")] == [8, 10, 11, 12]

    # Payloads over the cross-worker size cap are stored truncated.
    broker = AGUIStreamBroker()
    broker.attach_log(AGUIRunLog(db))
    await broker.publish(project_id="p1", run_id="krun_big", kernel_event="kernel_task_updated",
                         payload={"blob": "x" * (300 * 1024)})
    doc = next(d for d in db[AGUI_LOG_COLLECTION].docs if d["run_id"] == "krun_big")
    assert doc["payload"] == {"truncated": True}


async def test_no_duplicates_when_live_delivery_and_log_backfill_overlap():
    db, fabric = FakeDB(), FakeRedisBroker()
    a = _worker(db, FakeRedis(fabric))
    b = _worker(db, FakeRedis(fabric))
    got: List[Any] = []
    ready = asyncio.Event()
    # Tiny heartbeat: the subscriber re-polls the log constantly while live events flow.
    task = asyncio.create_task(_collect(b, "krun_d", got, ready, heartbeat_seconds=0.01))
    await ready.wait()
    await _wait(lambda: sum(1 for ps in fabric.pubsubs if ps.patterns) >= 1)
    try:
        for i in range(30):
            await _pub(a, "krun_d", "kernel_task_updated", i=i)
            if i % 5 == 0:
                await b.backfill_watched_runs()  # as after a reconnect
        await _pub(a, "krun_d", "kernel_run_completed")
        await asyncio.wait_for(task, timeout=3.0)
    finally:
        await a.aclose()
        await b.aclose()
    assert [e.event_id for e in got] == list(range(1, 32))
    assert [e.payload.get("i") for e in got[:-1]] == list(range(30))


async def test_skipped_remote_seq_is_filled_from_the_log_in_order():
    db = FakeDB()
    a, b = _worker(db), _worker(db)
    b._subscribers["krun_g"] = {asyncio.Queue()}
    for name in ("kernel_wave_started", "kernel_task_updated", "kernel_task_updated"):
        await _pub(a, "krun_g", name)
    msg3 = {"type": "pmessage", "channel": "forge:agui:run:krun_g",
            "data": json.dumps({"o": a.instance_id, "d": 1, "e": a.get_history("krun_g")[-1].to_dict()})}

    # The pub/sub messages for seq 1 and 2 were lost; seq 3 arrives.
    assert (await b.handle_pubsub_message_async(msg3)).event_id == 3
    assert [e.event_id for e in b.get_history("krun_g")] == [1, 2, 3]
    assert await b.handle_pubsub_message_async(msg3) is None  # redelivery: duplicate
    assert b.handle_pubsub_message(msg3) is None
    queued = [b._subscribers["krun_g"].pop().get_nowait() for _ in range(1)]
    assert queued[0].event_id == 1


async def test_log_failure_fails_open_to_local_delivery():
    class BrokenDB:
        def __getitem__(self, name):
            raise ConnectionError("mongo down")

    broker = AGUIStreamBroker()
    broker.attach_log(AGUIRunLog(BrokenDB()))
    got: List[Any] = []
    ready = asyncio.Event()
    task = asyncio.create_task(_collect(broker, "krun_f", got, ready, heartbeat_seconds=5.0))
    await ready.wait()
    await _pub(broker, "krun_f", "kernel_wave_started")
    await _pub(broker, "krun_f", "kernel_run_completed")
    await asyncio.wait_for(task, timeout=2.0)
    # Degraded mode: no log seq is taken; ids stay at the durable high-water
    # mark (0 here) and each event is identified by its fallback_id.
    assert [e.event_id for e in got] == [0, 0]
    assert [e.fallback_id for e in got] == [f"fb:{broker.instance_id}:1", f"fb:{broker.instance_id}:2"]
