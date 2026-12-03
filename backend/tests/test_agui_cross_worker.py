"""AG-UI progress across workers: Redis pub/sub listener on AGUIStreamBroker.

Two brokers sharing one ``FakeRedisBroker`` model two worker processes.
"""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from typing import Any, List

import pytest

from core.protocol_gateway import AGUIStreamBroker
from tests.os_fakes import FakeRedis, FakeRedisBroker


def _getter(redis):
    async def _get():
        return redis

    return _get


async def _collect(broker: AGUIStreamBroker, run_id: str, out: List[Any], ready: asyncio.Event) -> None:
    gen = broker.subscribe(run_id, heartbeat_seconds=5.0)
    ready.set()
    async for ev in gen:
        out.append(ev)


async def _two_workers():
    fabric = FakeRedisBroker()
    a, b = AGUIStreamBroker(), AGUIStreamBroker()
    a.attach_redis(_getter(FakeRedis(fabric)))
    b.attach_redis(_getter(FakeRedis(fabric)))
    return fabric, a, b


async def _wait_listening(fabric: FakeRedisBroker, n: int) -> None:
    for _ in range(200):
        if sum(1 for ps in fabric.pubsubs if ps.patterns) >= n:
            return
        await asyncio.sleep(0.01)
    raise AssertionError("listeners did not subscribe")


async def test_event_published_on_worker_a_reaches_subscriber_on_b_once():
    fabric, a, b = await _two_workers()
    got_a: List[Any] = []
    got_b: List[Any] = []
    ra, rb = asyncio.Event(), asyncio.Event()
    ta = asyncio.create_task(_collect(a, "krun_x", got_a, ra))
    tb = asyncio.create_task(_collect(b, "krun_x", got_b, rb))
    await ra.wait()
    await rb.wait()
    await _wait_listening(fabric, 2)
    try:
        await a.publish(project_id="p1", run_id="krun_x", kernel_event="kernel_wave_started", payload={"wave_index": 0})
        await a.publish(project_id="p1", run_id="krun_x", kernel_event="kernel_run_completed", payload={"status": "completed"})
        await asyncio.wait_for(asyncio.gather(ta, tb), timeout=3.0)
    finally:
        await a.aclose()
        await b.aclose()

    # Worker A's own subscriber got each event once (its Redis echo is ignored).
    assert [e.kernel_event for e in got_a] == ["kernel_wave_started", "kernel_run_completed"]
    # Worker B's subscriber got them once each, in order, with B-local monotonic ids.
    assert [e.kernel_event for e in got_b] == ["kernel_wave_started", "kernel_run_completed"]
    assert [e.event_id for e in got_b] == [1, 2]
    assert got_b[0].project_id == "p1" and got_b[0].payload == {"wave_index": 0}
    assert got_b[1].agui_type == "RUN_FINISHED"


async def test_duplicate_and_invalid_messages_are_dropped():
    b = AGUIStreamBroker()
    b._subscribers["krun_x"] = {asyncio.Queue()}  # a local subscriber exists
    event = {"event_id": 7, "agui_type": "X", "kernel_event": "kernel_task_updated", "project_id": "p1",
             "run_id": "krun_x", "payload": {"id": "t1"}, "timestamp": "t"}
    msg = {"type": "pmessage", "channel": "forge:agui:run:krun_x", "data": json.dumps({"o": "worker-a", "e": event})}

    first = b.handle_pubsub_message(msg)
    assert first is not None and first.agui_type == "STATE_DELTA"  # type derived locally, not trusted
    assert b.handle_pubsub_message(msg) is None  # same origin + id: duplicate
    assert len(b.get_history("krun_x")) == 1

    def variant(**kw):
        e = {**event, "event_id": 99, **kw}
        return {**msg, "data": json.dumps({"o": "worker-a", "e": e})}

    assert b.handle_pubsub_message(variant(run_id="krun_other")) is None  # channel/run mismatch
    assert b.handle_pubsub_message(variant(kernel_event="<script>")) is None
    assert b.handle_pubsub_message(variant(payload="nope")) is None
    assert b.handle_pubsub_message(variant(event_id="1")) is None
    assert b.handle_pubsub_message({**msg, "data": "not json"}) is None
    assert b.handle_pubsub_message({**msg, "data": json.dumps({"o": b.instance_id, "e": {**event, "event_id": 8}})}) is None
    assert b.handle_pubsub_message({**msg, "data": "x" * (300 * 1024)}) is None
    # Runs nobody on this worker watches are not buffered.
    assert b.handle_pubsub_message({**variant(run_id="krun_y"), "channel": "forge:agui:run:krun_y"}) is None
    assert "krun_y" not in b._history
    assert len(b.get_history("krun_x")) == 1


async def test_redis_down_degrades_to_local_only():
    broker = AGUIStreamBroker()
    broker.attach_redis(_getter(FakeRedis(fail=True)))
    got: List[Any] = []
    ready = asyncio.Event()
    task = asyncio.create_task(_collect(broker, "krun_down", got, ready))
    await ready.wait()
    await asyncio.sleep(0.05)  # listener fails and backs off; nothing raises
    try:
        await broker.publish(project_id="p1", run_id="krun_down", kernel_event="kernel_wave_started", payload={})
        await broker.publish(project_id="p1", run_id="krun_down", kernel_event="kernel_run_completed", payload={})
        await asyncio.wait_for(task, timeout=2.0)
    finally:
        await broker.aclose()
    assert [e.kernel_event for e in got] == ["kernel_wave_started", "kernel_run_completed"]


async def test_os_bridge_receives_progress_of_run_on_other_worker(monkeypatch):
    """The OS kernel bridge on worker B re-emits events of a run executing on worker A."""
    import core.os.executors as executors

    fabric, a, b = await _two_workers()
    emitted: List[dict] = []

    async def emit(**kw):
        emitted.append(kw)

    rt = SimpleNamespace(agui_broker_getter=lambda: b, redis_getter=None, emit=emit, bridges={})
    bridge = asyncio.create_task(executors.bridge_kernel_run(
        rt, user_id="u1", session_id="ses_1", turn_id=None, project_id="p1", run_id="krun_remote"))
    for _ in range(200):
        if "krun_remote" in b._subscribers:
            break
        await asyncio.sleep(0.01)
    await _wait_listening(fabric, 1)
    try:
        await a.publish(project_id="p1", run_id="krun_remote", kernel_event="kernel_task_updated", payload={"id": "t1"})
        await a.publish(project_id="p1", run_id="krun_remote", kernel_event="kernel_run_completed", payload={})
        await asyncio.wait_for(bridge, timeout=3.0)
    finally:
        await a.aclose()
        await b.aclose()
    kinds = [e["data"]["progress"]["kernel_event"] for e in emitted]
    assert kinds == ["kernel_task_updated", "kernel_run_completed"]
    assert all(e["type"] == "agent.progress" and e["session_id"] == "ses_1" for e in emitted)


async def test_os_runtime_broker_is_wired_to_redis(monkeypatch):
    import core.os.executors as executors
    import core.protocol_gateway as pg

    fresh = AGUIStreamBroker()
    monkeypatch.setattr(pg, "_agui_broker", fresh)
    rt = SimpleNamespace(agui_broker_getter=None, redis_getter=_getter(FakeRedis()))
    assert executors._broker(rt) is fresh
    assert fresh.redis_attached
