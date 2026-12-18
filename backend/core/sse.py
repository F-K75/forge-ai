"""Server-Sent Events helpers: stop a stream as soon as its client goes away.

Behind ``@app.middleware("http")`` (Starlette ``BaseHTTPMiddleware``) layers,
``Request.is_disconnected()`` cannot see a disconnect: its zero-timeout receive
is cancelled inside each layer's task group before the ``http.disconnect``
message comes back, so it always says "connected". With ASGI spec 2.4 Starlette
no longer listens for the disconnect itself, and uvicorn's ``send`` silently
drops writes to a closed socket. A stream whose tab was closed would run on,
writing heartbeats to nowhere, until its own time limit (30 minutes for the OS
session stream), and keep its per-user slot (OS-SEC-5) all that time.

``until_disconnected`` instead waits on ``receive()`` in a watcher task, which
does get the ``http.disconnect`` message, and ends the stream when it arrives.
"""

from __future__ import annotations

import asyncio
import contextlib
import inspect
from typing import Any, AsyncIterator, Callable, Optional, TypeVar

from starlette.requests import Request
from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

T = TypeVar("T")


async def _wait_for_disconnect(receive: Receive) -> None:
    while True:
        message = await receive()
        if message.get("type") == "http.disconnect":
            return


async def _cancel(task: Optional["asyncio.Future[Any]"]) -> None:
    if task is None:
        return
    if not task.done():
        task.cancel()
    with contextlib.suppress(BaseException):
        await task


async def until_disconnected(request: Request, source: AsyncIterator[T]) -> AsyncIterator[T]:
    """Yield from ``source`` until it ends or the client disconnects.

    ``source`` is always closed on the way out (end, disconnect, error or
    cancellation), so its own ``finally`` blocks run now, not at garbage collection.
    """
    watcher = asyncio.ensure_future(_wait_for_disconnect(request.receive))
    it = source.__aiter__()
    nxt: Optional["asyncio.Future[T]"] = None
    try:
        while True:
            nxt = asyncio.ensure_future(it.__anext__())
            done, _ = await asyncio.wait({nxt, watcher}, return_when=asyncio.FIRST_COMPLETED)
            if nxt not in done:
                return  # client gone
            try:
                item = nxt.result()
            except StopAsyncIteration:
                return
            nxt = None
            yield item
    finally:
        await _cancel(watcher)
        await _cancel(nxt)
        aclose = getattr(it, "aclose", None)
        if aclose is not None:
            with contextlib.suppress(Exception):
                await aclose()


class GuardedStreamingResponse(StreamingResponse):
    """``StreamingResponse`` that always runs ``on_close`` once the response is over.

    ``background`` only runs after a clean finish; this also covers a client that
    disconnects, a cancelled request and a body iterator that never started (whose
    own ``finally`` would never run).
    """

    def __init__(self, content: Any, *, on_close: Callable[[], Any], **kwargs: Any) -> None:
        super().__init__(content, **kwargs)
        self._on_close = on_close

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            try:
                result = self._on_close()
                if inspect.isawaitable(result):
                    await result
            finally:
                aclose = getattr(self.body_iterator, "aclose", None)
                if aclose is not None:
                    with contextlib.suppress(Exception):
                        await aclose()


__all__ = ["GuardedStreamingResponse", "until_disconnected"]
