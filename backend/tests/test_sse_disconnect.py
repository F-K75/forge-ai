"""core.sse: streams end when the client disconnects, and always clean up (OS-SEC-5)."""

from __future__ import annotations

import asyncio

from starlette.requests import Request

from core.sse import GuardedStreamingResponse, until_disconnected


def _request(receive):
    return Request({"type": "http", "method": "GET", "path": "/", "headers": []}, receive)


async def test_until_disconnected_closes_the_source_when_the_client_goes():
    gone = asyncio.Event()
    closed = []

    async def receive():
        await gone.wait()
        return {"type": "http.disconnect"}

    async def source():
        try:
            yield 1
            await asyncio.sleep(3600)  # idle stream: no event, no heartbeat for a long time
            yield 2
        finally:
            closed.append(True)

    seen = []

    async def consume():
        async for item in until_disconnected(_request(receive), source()):
            seen.append(item)

    task = asyncio.create_task(consume())
    await asyncio.sleep(0.05)
    gone.set()
    await asyncio.wait_for(task, 1)
    assert seen == [1] and closed == [True]


async def test_until_disconnected_passes_everything_through_while_connected():
    async def receive():
        await asyncio.sleep(3600)

    async def source():
        for i in range(3):
            yield i

    assert [i async for i in until_disconnected(_request(receive), source())] == [0, 1, 2]


async def test_until_disconnected_cleans_up_when_cancelled():
    closed = []

    async def receive():
        await asyncio.sleep(3600)

    async def source():
        try:
            yield 1
            await asyncio.sleep(3600)
        finally:
            closed.append(True)

    async def consume():
        async for _ in until_disconnected(_request(receive), source()):
            pass

    task = asyncio.create_task(consume())
    await asyncio.sleep(0.05)
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    assert closed == [True]


async def test_guarded_response_runs_on_close_even_if_the_body_never_started():
    released = []

    async def body():
        yield b"never"

    response = GuardedStreamingResponse(body(), on_close=lambda: released.append(True))

    async def receive():
        return {"type": "http.disconnect"}

    async def send(message):
        raise OSError("client gone")  # e.g. the socket closed before the headers went out

    scope = {"type": "http", "asgi": {"spec_version": "2.4"}}
    try:
        await response(scope, receive, send)
    except Exception:
        pass
    assert released == [True]
