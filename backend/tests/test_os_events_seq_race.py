"""B-3 (INDEPENDENT_REVIEW.md): an event whose seq was allocated but not yet persisted must not be skipped by a live subscriber."""
import asyncio

import pytest

from core.os import events as events_module
from core.os.events import EventBus, EventLog, SessionEvents
from core.os.sessions import SessionRepository
from tests.os_fakes import indexed_db


@pytest.mark.asyncio
async def test_b3_concurrent_emitters_do_not_lose_an_event_for_a_live_subscriber(monkeypatch):
    monkeypatch.setattr(events_module, "GAP_RETRY_SECONDS", 0.01)
    db = await indexed_db() if asyncio.iscoroutinefunction(indexed_db) else indexed_db()
    s = await SessionRepository(db).create(user_id="alice", title="t")
    ev = SessionEvents(EventLog(db), EventBus(None))

    release = asyncio.Event()
    original_append = ev.log.append

    async def slow_append(event, *, user_id):
        if event["seq"] == 1:  # emitter A: seq allocated, persisted late
            await release.wait()
        await original_append(event, user_id=user_id)

    monkeypatch.setattr(ev.log, "append", slow_append)
    got = []

    async def consume():
        async for e in ev.stream(session_id=s["id"], user_id="alice", heartbeat_seconds=0.2, max_seconds=1.0):
            if e["type"] != "heartbeat":
                got.append(e["seq"])

    sub = asyncio.create_task(consume())
    await asyncio.sleep(0.02)
    data = {"message_id": "m1", "delta": "x"}
    a = asyncio.create_task(ev.emit(session_id=s["id"], user_id="alice", turn_id="t1", type="text.delta", data=data))
    await asyncio.sleep(0.01)
    await ev.emit(session_id=s["id"], user_id="alice", turn_id="t1", type="text.delta", data=data)  # emitter B: seq 2
    await asyncio.sleep(0.05)
    release.set()
    await a
    await sub

    assert got == [1, 2], f"live subscriber got {got}"
