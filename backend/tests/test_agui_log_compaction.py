"""AG-UI durable log rolling window: head + tail + lifecycle events, explicit compaction marker."""

from __future__ import annotations

import json
from typing import Any, List

from core.protocol_gateway import (
    AGUI_COMPACTED_EVENT,
    AGUI_COUNTER_COLLECTION,
    AGUI_LIFECYCLE_EVENTS,
    AGUI_LOG_COLLECTION,
    AGUI_LOG_HEAD_PER_RUN,
    AGUI_LOG_TAIL_PER_RUN,
    AGUIRunLog,
    AGUIStreamBroker,
    _coerce_agui_event,
    agui_event_to_ai_sdk_chunks,
)
from tests.os_fakes import FakeDB
from tests.test_agui_durable_log import _publish_window_run, _pub, _worker


def _ids(events: List[Any]) -> List[Any]:
    return [(e.event_id, e.kernel_event) for e in events]


async def test_defaults_keep_the_old_5000_event_budget():
    log = AGUIRunLog(FakeDB())
    assert (log.head_per_run, log.tail_per_run) == (AGUI_LOG_HEAD_PER_RUN, AGUI_LOG_TAIL_PER_RUN)
    assert AGUI_LOG_HEAD_PER_RUN + AGUI_LOG_TAIL_PER_RUN == 5000
    assert {"kernel_run_started", "kernel_run_completed", "kernel_approval_required",
            "kernel_approval_resolved"} <= AGUI_LIFECYCLE_EVENTS


async def test_window_stays_bounded_and_keeps_every_lifecycle_event():
    db = FakeDB()
    a = _worker(db, head_per_run=3, tail_per_run=5)
    await _pub(a, "krun_big", "kernel_run_started")
    for i in range(200):
        await _pub(a, "krun_big", "kernel_task_updated", i=i)
        if i in (50, 120):
            await _pub(a, "krun_big", "kernel_approval_required", gate={"gate_id": f"g{i}"})
            await _pub(a, "krun_big", "kernel_approval_resolved", gate={"gate_id": f"g{i}"})
    await _pub(a, "krun_big", "kernel_run_completed", status="failed")

    docs = sorted(db[AGUI_LOG_COLLECTION].docs, key=lambda d: d["seq"])
    last = docs[-1]["seq"]
    assert last == 1 + 200 + 4 + 1
    seqs = [d["seq"] for d in docs]
    assert seqs[:3] == [1, 2, 3]  # head
    assert seqs[-5:] == list(range(last - 4, last + 1))  # tail
    middle = [d for d in docs if 3 < d["seq"] <= last - 5]
    assert sorted(d["kernel_event"] for d in middle) == sorted(
        ["kernel_approval_required", "kernel_approval_resolved"] * 2
    )
    assert len(docs) == 3 + 5 + 4  # bounded: head + tail + lifecycle


async def test_resume_inside_the_compacted_range_gets_one_marker_for_the_rest():
    db = FakeDB()
    await _publish_window_run(db)
    b = _worker(db, head_per_run=2, tail_per_run=3)

    resumed = [ev async for ev in b.subscribe("krun_c", after_event_id=5, project_id="p1")]
    assert _ids(resumed) == [
        (8, "kernel_approval_required"), (9, AGUI_COMPACTED_EVENT),
        (10, "kernel_task_updated"), (11, "kernel_task_updated"), (12, "kernel_run_completed"),
    ]
    assert resumed[1].payload["from_event_id"] == 6 and resumed[1].payload["to_event_id"] == 9
    assert resumed[1].payload["skipped_count"] == 3 and resumed[1].payload["retained_event_ids"] == [8]
    assert sum(1 for e in resumed if e.kernel_event == AGUI_COMPACTED_EVENT) == 1

    # Resuming from the marker's id (Last-Event-ID) asks for nothing compacted.
    after_marker = [ev async for ev in b.subscribe("krun_c", after_event_id=9, project_id="p1")]
    assert _ids(after_marker) == [(10, "kernel_task_updated"), (11, "kernel_task_updated"),
                                  (12, "kernel_run_completed")]
    # Inside the head nothing is compacted either: the marker starts after the head.
    from_head = [ev async for ev in b.subscribe("krun_c", after_event_id=1, project_id="p1")]
    assert _ids(from_head)[:3] == [(2, "kernel_task_updated"), (8, "kernel_approval_required"),
                                   (9, AGUI_COMPACTED_EVENT)]
    assert from_head[2].payload["from_event_id"] == 3


async def test_marker_is_a_schema_valid_agui_event():
    db = FakeDB()
    await _publish_window_run(db)
    b = _worker(db, head_per_run=2, tail_per_run=3)
    marker = next(e for e in [ev async for ev in b.subscribe("krun_c")] if e.kernel_event == AGUI_COMPACTED_EVENT)

    again = _coerce_agui_event(json.loads(json.dumps(marker.to_dict())), "krun_c")
    assert again is not None and again.agui_type == "CUSTOM" and again.payload == marker.payload
    sse = marker.to_sse()
    assert sse.startswith("id: 9\nevent: CUSTOM\ndata: ")
    body = json.loads(sse.split("data: ", 1)[1])
    assert body["kernel_event"] == AGUI_COMPACTED_EVENT and body["project_id"] == "p1"
    frames = agui_event_to_ai_sdk_chunks(marker)
    assert len(frames) == 1 and AGUI_COMPACTED_EVENT in frames[0]


async def test_a_write_hole_is_not_reported_as_compaction():
    db = FakeDB()
    a = _worker(db, head_per_run=2, tail_per_run=3)
    for i in range(4):
        await _pub(a, "krun_h", "kernel_task_updated", i=i)
    db[AGUI_LOG_COLLECTION].docs = [d for d in db[AGUI_LOG_COLLECTION].docs if d["seq"] != 3]
    await _pub(a, "krun_h", "kernel_run_completed")
    assert (await db[AGUI_COUNTER_COLLECTION].find_one({"run_id": "krun_h"})).get("compacted_upto") is None

    b = _worker(db, head_per_run=2, tail_per_run=3)
    replay = [ev async for ev in b.subscribe("krun_h")]
    assert [e.event_id for e in replay] == [1, 2, 4, 5]
    assert all(e.kernel_event != AGUI_COMPACTED_EVENT for e in replay)


async def test_live_subscriber_sees_every_event_even_when_the_log_compacts():
    db = FakeDB()
    a = _worker(db, head_per_run=2, tail_per_run=3)
    gen = a.subscribe("krun_live", heartbeat_seconds=5.0)
    got: List[Any] = []

    async def _consume():
        async for ev in gen:
            got.append(ev)

    import asyncio

    task = asyncio.create_task(_consume())
    await asyncio.sleep(0)
    for i in range(20):
        await _pub(a, "krun_live", "kernel_task_updated", i=i)
    await _pub(a, "krun_live", "kernel_run_completed")
    await asyncio.wait_for(task, timeout=2.0)
    assert [e.event_id for e in got] == list(range(1, 22))
    assert all(e.kernel_event != AGUI_COMPACTED_EVENT for e in got)


async def test_compaction_failure_keeps_the_event_and_is_retried():
    db = FakeDB()
    log = AGUIRunLog(db, head_per_run=1, tail_per_run=2)
    broker = AGUIStreamBroker()
    broker.attach_log(log)
    original = log._compact
    calls = {"n": 0}

    async def _flaky(*args, **kw):
        calls["n"] += 1
        if calls["n"] == 1:
            raise ConnectionError("blip")
        return await original(*args, **kw)

    log._compact = _flaky  # type: ignore[method-assign]
    for i in range(6):
        await _pub(broker, "krun_r", "kernel_task_updated", i=i)
    seqs = sorted(d["seq"] for d in db[AGUI_LOG_COLLECTION].docs)
    assert seqs == [1, 5, 6]  # the failed pass's leftovers were removed by the next range delete
