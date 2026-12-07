"""Protocol Gateway — P0 Streaming & Interoperability Layer:
1. AG-UI Event Stream Broker (server-authoritative async pub/sub with monotonic
   event IDs, bounded replay buffer for idempotent reconnection, and SSE wire formatting).
2. MCP Tool Gateway (governed external/built-in tool registry, per-department
   allowlists, SSRF-safe endpoint URL validation, and immutable invocation audit trail).
3. A2UI Generative Surface Builder (declarative, XSS-safe structured UI component
   trees synthesized from KernelRun state for approval cards, conflicts, and scorecards).

Outbound MCP traffic uses httpx through `core.safe_http.PinnedTransport`
(DNS-pinned, SSRF-safe); everything else is pure Python so it runs cleanly in
both FastAPI production and standalone unit tests.
"""

from __future__ import annotations

import asyncio
import codecs
import json
import logging
import re
import time
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Awaitable, Callable, Dict, FrozenSet, List, Optional, Set, Tuple
from urllib.parse import urlparse

import httpx
from pymongo import ReturnDocument

from core.safe_http import (
    BlockedDestinationError,
    PinnedTransport,
    Resolver,
    SafeHTTPError,
    check_url_static,
    read_capped_body,
    validate_url_with_dns,
)

logger = logging.getLogger(__name__)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


# --------------------------------------------------------------------------- #
# 1. AG-UI Event Stream Broker (Server-Authoritative SSE / Real-Time Protocol)
# --------------------------------------------------------------------------- #

KERNEL_TO_AGUI_TYPE: Dict[str, str] = {
    "kernel_run_started": "RUN_STARTED",
    "kernel_wave_started": "STEP_STARTED",
    "kernel_task_updated": "STATE_DELTA",
    "kernel_delegation": "TOOL_CALL_RESULT",
    "kernel_skill_activated": "CUSTOM",
    "kernel_artifact_published": "STATE_DELTA",
    "kernel_conflict_detected": "CUSTOM",
    "kernel_wave_reconciled": "STATE_DELTA",
    "kernel_repair_cycle": "CUSTOM",
    "kernel_approval_required": "CUSTOM",
    "kernel_approval_resolved": "CUSTOM",
    "kernel_run_completed": "RUN_FINISHED",
}


@dataclass
class AGUIEvent:
    event_id: int
    agui_type: str
    kernel_event: str
    project_id: str
    run_id: str
    payload: Dict[str, Any]
    timestamp: str = field(default_factory=_utc_now)
    # Set only on events published while the durable log was unreachable
    # (degraded mode). Such an event does not take a log seq: its
    # ``event_id`` is the last durable seq it follows (so it never advances a
    # client's ``Last-Event-ID``) and ``fallback_id`` ("fb:<worker>:<n>") is
    # its identity for de-duplication. See ``AGUIStreamBroker``.
    fallback_id: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        out = asdict(self)
        if out.get("fallback_id") is None:
            out.pop("fallback_id", None)
        return out

    def to_sse(self) -> str:
        body = json.dumps(self.to_dict(), default=str)
        return f"id: {self.event_id}\nevent: {self.agui_type}\ndata: {body}\n\n"


AGUI_CHANNEL_PREFIX = "forge:agui:run:"
AGUI_CHANNEL_PATTERN = "forge:agui:run:*"
_AGUI_MAX_REMOTE_BYTES = 256 * 1024
_AGUI_EVENT_NAME_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
_AGUI_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:\-]{0,127}$")
_AGUI_SEEN_PER_RUN = 2000

# Durable per-run event log (MongoDB). Every kernel event gets a per-run ``seq``
# from an atomic ``$inc`` on ``agui_run_counters`` and is appended to
# ``agui_run_events`` (unique ``(run_id, seq)``) before it is fanned out, so
# ``event_id`` is the same on every worker and a missed pub/sub message can be
# refilled from the log (the ``core/os/events.py`` pattern).
AGUI_LOG_COLLECTION = "agui_run_events"
AGUI_COUNTER_COLLECTION = "agui_run_counters"
AGUI_LOG_TTL_SECONDS = 7 * 24 * 3600
# Per-run rolling window. Every event is appended; once a run has more than
# head + tail events, events that fall out of the tail window are deleted
# ("compacted"), except the first ``AGUI_LOG_HEAD_PER_RUN`` and lifecycle
# events (``AGUI_LIFECYCLE_EVENTS``), which are always kept. So one run stores
# at most head + tail + its lifecycle events. The highest compacted seq is
# recorded on the run's counter doc (``compacted_upto``) before the delete, so
# a replay that meets a missing range can tell compaction from a write hole
# and emits one ``events_compacted`` marker for it.
AGUI_LOG_HEAD_PER_RUN = 1000
AGUI_LOG_TAIL_PER_RUN = 4000
AGUI_LOG_MAX_PER_RUN = AGUI_LOG_HEAD_PER_RUN + AGUI_LOG_TAIL_PER_RUN  # excluding lifecycle events
AGUI_LIFECYCLE_EVENTS = frozenset({
    "kernel_run_started",
    "kernel_run_completed",  # completed and failed runs alike (status in the payload)
    "kernel_run_failed",
    "kernel_approval_required",  # gate opened
    "kernel_approval_resolved",  # gate decided
})
AGUI_COMPACTED_EVENT = "events_compacted"
_AGUI_LOG_PAGE = 500
_AGUI_LOG_OP_TIMEOUT = 2.0
# After a log failure the broker skips the log for this long (fail open, fast).
_AGUI_LOG_COOLDOWN = 5.0
# How long a gap fill waits for an allocated-but-not-yet-persisted seq.
_AGUI_HOLE_WAIT = 1.0
_AGUI_GAP_RETRY = 0.05
_AGUI_TERMINAL_EVENT = "kernel_run_completed"


def _bounded_log_payload(payload: Dict[str, Any]) -> Dict[str, Any]:
    """The payload as stored: JSON-safe and within the cross-worker size cap."""
    try:
        blob = json.dumps(payload, default=str)
    except (TypeError, ValueError):
        return {"truncated": True}
    if len(blob) > _AGUI_MAX_REMOTE_BYTES - 4096:
        return {"truncated": True}
    return json.loads(blob)


def _coerce_agui_event(raw: Any, run_id: str) -> Optional[AGUIEvent]:
    """Validate an event that came from outside this process (pub/sub or the log)."""
    if not isinstance(raw, dict):
        return None
    kernel_event = raw.get("kernel_event")
    project_id = raw.get("project_id")
    payload = raw.get("payload")
    event_id = raw.get("event_id")
    fallback_id = raw.get("fallback_id")
    if fallback_id is not None and (not isinstance(fallback_id, str) or not _AGUI_ID_RE.match(fallback_id)):
        return None
    if (
        raw.get("run_id") != run_id
        or not _AGUI_ID_RE.match(run_id)
        or not isinstance(kernel_event, str)
        or not _AGUI_EVENT_NAME_RE.match(kernel_event)
        or kernel_event == "heartbeat"
        or not isinstance(project_id, str)
        or len(project_id) > 128
        or not isinstance(payload, dict)
        or not isinstance(event_id, int)
        or isinstance(event_id, bool)
        or event_id < (0 if fallback_id else 1)
    ):
        return None
    timestamp = raw.get("timestamp")
    event = AGUIEvent(
        event_id=event_id,
        agui_type=KERNEL_TO_AGUI_TYPE.get(kernel_event, "CUSTOM"),
        kernel_event=kernel_event,
        project_id=project_id,
        run_id=run_id,
        payload=payload,
        fallback_id=fallback_id,
    )
    if isinstance(timestamp, str) and len(timestamp) <= 64:
        event.timestamp = timestamp
    return event


async def _resolve(value: Any) -> Any:
    return await value if asyncio.iscoroutine(value) or isinstance(value, asyncio.Future) else value


def agui_log_index_coroutines(db) -> List[Awaitable[Any]]:
    """Index coroutines for the durable AG-UI log (run from ``_ensure_indexes``)."""
    events = getattr(db, AGUI_LOG_COLLECTION)
    counters = getattr(db, AGUI_COUNTER_COLLECTION)
    return [
        events.create_index([("run_id", 1), ("seq", 1)], unique=True, name="agui_run_seq"),
        events.create_index([("project_id", 1)], name="agui_project"),
        events.create_index("created_at", expireAfterSeconds=AGUI_LOG_TTL_SECONDS, name="agui_events_ttl"),
        counters.create_index([("run_id", 1)], unique=True, name="agui_counter_run"),
        counters.create_index([("project_id", 1)], name="agui_counter_project"),
        counters.create_index("updated_at", expireAfterSeconds=AGUI_LOG_TTL_SECONDS, name="agui_counters_ttl"),
    ]


class AGUIRunLog:
    """Bounded, TTL'd per-run AG-UI event log in MongoDB (project-keyed for GDPR).

    Bounded by a rolling window per run: the first ``head_per_run`` events,
    the most recent ``tail_per_run`` events and every lifecycle event are
    kept; the rest is compacted (see ``AGUI_LOG_HEAD_PER_RUN``).
    """

    def __init__(
        self,
        db_getter: Any,
        *,
        head_per_run: int = AGUI_LOG_HEAD_PER_RUN,
        tail_per_run: int = AGUI_LOG_TAIL_PER_RUN,
    ) -> None:
        # ``db_getter``: a database, or a (possibly async) callable returning one.
        self._db_getter = db_getter
        self.head_per_run = max(0, int(head_per_run))
        self.tail_per_run = max(1, int(tail_per_run))

    async def _db(self) -> Any:
        if callable(self._db_getter):
            return await _resolve(self._db_getter())
        return self._db_getter

    async def ensure_indexes(self) -> None:
        await asyncio.gather(*agui_log_index_coroutines(await self._db()))

    async def allocate(self, run_id: str, project_id: str) -> int:
        db = await self._db()
        now = datetime.now(timezone.utc)
        doc = await db[AGUI_COUNTER_COLLECTION].find_one_and_update(
            {"run_id": run_id},
            {"$inc": {"seq": 1}, "$set": {"updated_at": now},
             "$setOnInsert": {"project_id": project_id, "created_at": now}},
            projection={"_id": 0, "seq": 1},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return int((doc or {}).get("seq") or 0)

    async def append(self, event: AGUIEvent) -> bool:
        """Persist ``event``, then compact what fell out of the tail window."""
        db = await self._db()
        await db[AGUI_LOG_COLLECTION].insert_one({
            "run_id": event.run_id,
            "project_id": event.project_id,
            "seq": event.event_id,
            "kernel_event": event.kernel_event,
            "payload": _bounded_log_payload(event.payload),
            "timestamp": event.timestamp,
            # Lifecycle events survive compaction.
            "keep": event.kernel_event in AGUI_LIFECYCLE_EVENTS,
            # datetime (not string) so the TTL index applies.
            "created_at": datetime.now(timezone.utc),
        })
        horizon = event.event_id - self.tail_per_run  # seqs <= horizon left the tail window
        if horizon > self.head_per_run:
            try:
                await self._compact(db, event.run_id, horizon)
            except Exception:  # noqa: BLE001 - the event is stored; the next append retries
                logger.debug("AG-UI log compaction failed for run %s", event.run_id, exc_info=True)
        return True

    async def _compact(self, db: Any, run_id: str, horizon: int) -> None:
        # Record the compacted range first: a reader that finds a seq missing
        # then always sees a ``compacted_upto`` that covers it. A range delete
        # (not just ``horizon``) also clears seqs a failed compaction left.
        await db[AGUI_COUNTER_COLLECTION].update_one(
            {"run_id": run_id}, {"$max": {"compacted_upto": int(horizon)}}
        )
        await db[AGUI_LOG_COLLECTION].delete_many({
            "run_id": run_id,
            "seq": {"$gt": self.head_per_run, "$lte": int(horizon)},
            "keep": {"$ne": True},
        })

    async def compacted_upto(self, run_id: str) -> int:
        """Highest seq compaction may have removed (0: nothing compacted)."""
        db = await self._db()
        doc = await db[AGUI_COUNTER_COLLECTION].find_one(
            {"run_id": run_id}, {"_id": 0, "compacted_upto": 1}
        )
        try:
            return int((doc or {}).get("compacted_upto") or 0)
        except (TypeError, ValueError):
            return 0

    async def read_after(
        self, run_id: str, after: int, *, upto: Optional[int] = None,
        project_id: Optional[str] = None, limit: int = _AGUI_LOG_PAGE,
    ) -> List[AGUIEvent]:
        db = await self._db()
        seq: Dict[str, Any] = {"$gt": int(after)}
        if upto is not None:
            seq["$lte"] = int(upto)
        query: Dict[str, Any] = {"run_id": run_id, "seq": seq}
        if project_id is not None:
            query["project_id"] = project_id
        cursor = db[AGUI_LOG_COLLECTION].find(query, {"_id": 0}).sort([("seq", 1)]).limit(limit)
        docs = await cursor.to_list(length=limit)
        out: List[AGUIEvent] = []
        for d in docs:
            ev = _coerce_agui_event({**d, "event_id": d.get("seq")}, run_id)
            if ev is not None:
                out.append(ev)
        return out


class AGUIStreamBroker:
    """Async AG-UI event broker: durable per-run log + Redis pub/sub between workers.

    With a log attached (``attach_log``), ``publish`` allocates a per-run
    ``seq`` in MongoDB, appends the event to the log and only then delivers it
    locally and on Redis (``forge:agui:run:{run_id}``, wrapped as
    ``{"o": instance_id, "d": 1, "e": event}``). ``event_id`` is that seq on
    every worker, so ``Last-Event-ID`` works across workers. Gaps are refilled
    from the log: by the cross-worker listener when a remote seq jumps and
    after every Redis (re)connect, and by each subscriber when its queue
    skipped ids or on an idle heartbeat. Replay on (re)connect reads the log.

    Without a log the broker uses per-process ids, re-sequences remote
    events locally and replays from an in-memory buffer.

    Degraded mode (a log is attached but failing: fail open with a cooldown)
    keeps fallback ids out of the log's seq space, so they can never collide
    with seqs Mongo allocates later. An event published then gets
    ``event_id`` = the last durable seq this worker has delivered for the run
    (it does not advance) and ``fallback_id`` = ``fb:<instance_id>:<n>``.
    Workers and subscribers de-duplicate such events by ``fallback_id`` and
    order them after the durable event whose seq they carry. When the log
    returns, the next durable seq is strictly greater than any id a client has
    seen, so no later event is dropped. Fallback events are not written to the
    log: they are delivered live and replayed from memory only.
    """

    def __init__(self, *, max_history_per_run: int = 250) -> None:
        self._max_history = max(20, max_history_per_run)
        self._history: Dict[str, List[AGUIEvent]] = {}
        self._counters: Dict[str, int] = {}
        self._subscribers: Dict[str, Set[asyncio.Queue[Optional[AGUIEvent]]]] = {}
        self._redis_publisher: Optional[Callable[[str, str], Awaitable[Any]]] = None
        self._redis_getter: Optional[Callable[[], Awaitable[Any]]] = None
        self._listener: Optional[asyncio.Task] = None
        self._remote_seen: Dict[str, Set[Tuple[str, int]]] = {}
        self._log: Optional[AGUIRunLog] = None
        self._log_down_until = 0.0
        self._publish_locks: Dict[str, asyncio.Lock] = {}
        self._fallback_seq: Dict[str, int] = {}
        self.listener_backoff_seconds = 1.0
        self.instance_id = uuid.uuid4().hex[:16]

    @staticmethod
    def redis_channel_for_run(run_id: str) -> str:
        return f"{AGUI_CHANNEL_PREFIX}{run_id}"

    def attach_redis_publisher(
        self, publisher: Optional[Callable[[str, str], Awaitable[Any]]]
    ) -> None:
        """Attach an async `(channel, json_payload)` publisher for multi-worker Redis Pub/Sub."""
        self._redis_publisher = publisher

    def attach_redis(self, redis_getter: Optional[Callable[[], Awaitable[Any]]]) -> None:
        """Publish to and listen on Redis (``redis_getter`` returns a redis.asyncio client)."""
        self._redis_getter = redis_getter
        if redis_getter is None:
            self._redis_publisher = None
            return

        async def _publish(channel: str, payload: str) -> None:
            redis = await redis_getter()
            await redis.publish(channel, payload)

        self._redis_publisher = _publish
        if self._subscribers:
            self.ensure_listener()

    @property
    def redis_attached(self) -> bool:
        return self._redis_getter is not None

    def attach_log(self, log: Optional[AGUIRunLog]) -> None:
        """Attach (or with None detach) the durable per-run event log."""
        self._log = log
        self._log_down_until = 0.0

    @property
    def log_attached(self) -> bool:
        return self._log is not None

    # -- durable log -------------------------------------------------------- #

    def _log_usable(self) -> bool:
        return self._log is not None and time.monotonic() >= self._log_down_until

    async def _log_op(self, awaitable: Awaitable[Any]) -> Any:
        try:
            return await asyncio.wait_for(awaitable, timeout=_AGUI_LOG_OP_TIMEOUT)
        except asyncio.CancelledError:
            raise
        except Exception:
            self._log_down_until = time.monotonic() + _AGUI_LOG_COOLDOWN
            raise

    async def _read_log(
        self, run_id: str, after: int, *, upto: Optional[int] = None, project_id: Optional[str] = None,
        mark_compaction: bool = False,
    ) -> List[AGUIEvent]:
        """Every logged event after ``after`` (up to ``upto``); [] when the log is unusable.

        With ``mark_compaction`` a range the rolling window removed is reported
        by one synthetic ``events_compacted`` event (``_with_compaction_marker``).
        """
        if not self._log_usable():
            return []
        out: List[AGUIEvent] = []
        last = after
        try:
            while True:
                page = await self._log_op(
                    self._log.read_after(run_id, last, upto=upto, project_id=project_id)  # type: ignore[union-attr]
                )
                out.extend(page)
                if len(page) < _AGUI_LOG_PAGE:
                    break
                last = page[-1].event_id
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.debug("AG-UI log read failed for run %s", run_id, exc_info=True)
            return out
        if mark_compaction:
            out = await self._with_compaction_marker(run_id, after, out)
        return out

    async def _with_compaction_marker(self, run_id: str, after: int, events: List[AGUIEvent]) -> List[AGUIEvent]:
        """``events`` with one ``events_compacted`` marker where compaction left a gap.

        The marker covers ``[from_event_id, to_event_id]``: the seqs the client
        asked for (``> after``) that the rolling window removed. Lifecycle
        events kept inside that range come before it (``retained_event_ids``).
        ``to_event_id`` is the last removed seq and is also the marker's
        ``event_id``, so a client resuming from it (``Last-Event-ID``) does not
        ask for the range again and a client that drops ids it has seen keeps
        it.
        """
        prev, gap = after, False
        for ev in events:
            if ev.event_id > prev + 1:
                gap = True
                break
            prev = ev.event_id
        if not gap:
            return events
        try:
            compacted = await self._log_op(self._log.compacted_upto(run_id))  # type: ignore[union-attr]
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.debug("AG-UI compaction lookup failed for run %s", run_id, exc_info=True)
            return events
        start = max(after, self._log.head_per_run) + 1  # type: ignore[union-attr]
        if compacted < start:
            return events  # the gap is a write hole, not compaction
        retained = {ev.event_id for ev in events if start <= ev.event_id <= compacted}
        end = compacted
        while end >= start and end in retained:
            end -= 1  # the marker's id must not shadow a retained event
        if end < start:
            return events
        kept = sorted(i for i in retained if i < end)
        marker = AGUIEvent(
            event_id=end,
            agui_type="CUSTOM",
            kernel_event=AGUI_COMPACTED_EVENT,
            project_id=events[0].project_id,
            run_id=run_id,
            payload={
                "from_event_id": start,
                "to_event_id": end,
                "skipped_count": (end - start + 1) - len(kept),
                "retained_event_ids": kept,
                "reason": "rolling_window",
            },
        )
        out = [ev for ev in events if ev.event_id < end]
        out.append(marker)
        out.extend(ev for ev in events if ev.event_id > end)
        return out

    def _deliver_if_new(self, event: AGUIEvent) -> bool:
        """Deliver a durable (log-sequenced) event unless this worker already has it."""
        if event.event_id <= self._counters.get(event.run_id, 0):
            return False
        self._deliver_local(event)
        return True

    async def _fill_from_log(self, run_id: str, *, upto: Optional[int] = None) -> int:
        """Deliver logged events this worker has not delivered yet, in seq order.

        With ``upto`` (a later seq is known to exist) a missing seq that should
        be persisted is waited for up to ``_AGUI_HOLE_WAIT`` (it may be
        allocated but not yet written), then skipped. Without ``upto`` only
        the contiguous prefix is delivered. Seqs the rolling window compacted
        are known to be gone and are skipped at once.
        """
        if not self._log_usable():
            return 0
        head = self._log.head_per_run  # type: ignore[union-attr]
        compacted: Optional[int] = None
        delivered = 0
        waited = 0.0
        while True:
            last = self._counters.get(run_id, 0)
            if upto is not None and last >= upto:
                return delivered
            try:
                page = await self._log_op(self._log.read_after(run_id, last, upto=upto))  # type: ignore[union-attr]
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.debug("AG-UI log gap fill failed for run %s", run_id, exc_info=True)
                return delivered
            hole = False
            for ev in page:
                last = self._counters.get(run_id, 0)
                if ev.event_id <= last:
                    continue
                expected = last + 1
                if ev.event_id != expected and (upto is None or waited < _AGUI_HOLE_WAIT):
                    if compacted is None and expected > head:
                        try:
                            compacted = await self._log_op(self._log.compacted_upto(run_id))  # type: ignore[union-attr]
                        except asyncio.CancelledError:
                            raise
                        except Exception:
                            compacted = 0
                    if not head < expected <= (compacted or 0):
                        hole = True
                        break
                if self._deliver_if_new(ev):
                    delivered += 1
            last = self._counters.get(run_id, 0)
            if hole and upto is None:
                return delivered
            short_tail = upto is not None and not hole and len(page) < _AGUI_LOG_PAGE and last < upto
            if (hole or short_tail) and waited < _AGUI_HOLE_WAIT:
                await asyncio.sleep(_AGUI_GAP_RETRY)
                waited += _AGUI_GAP_RETRY
                continue
            if len(page) < _AGUI_LOG_PAGE:
                return delivered

    # -- publish ------------------------------------------------------------ #

    def _deliver_local(self, event: AGUIEvent) -> None:
        run_id = event.run_id
        if event.event_id > self._counters.get(run_id, 0):
            self._counters[run_id] = event.event_id
        buf = self._history.setdefault(run_id, [])
        buf.append(event)
        if len(buf) > self._max_history:
            del buf[: len(buf) - self._max_history]

        for queue in list(self._subscribers.get(run_id, set())):
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                logger.debug("AG-UI subscriber queue full for run %s", run_id)

        if event.kernel_event == _AGUI_TERMINAL_EVENT:
            for queue in list(self._subscribers.get(run_id, set())):
                try:
                    queue.put_nowait(None)
                except asyncio.QueueFull:
                    pass

    def _next_event(
        self, *, project_id: str, run_id: str, kernel_event: str, payload: Dict[str, Any],
        timestamp: Optional[str] = None,
    ) -> AGUIEvent:
        seq = self._counters.get(run_id, 0) + 1
        self._counters[run_id] = seq
        event = AGUIEvent(
            event_id=seq,
            agui_type=KERNEL_TO_AGUI_TYPE.get(kernel_event, "CUSTOM"),
            kernel_event=kernel_event,
            project_id=project_id,
            run_id=run_id,
            payload=dict(payload),
        )
        if timestamp:
            event.timestamp = timestamp
        return event

    def _next_fallback_event(
        self, *, project_id: str, run_id: str, kernel_event: str, payload: Dict[str, Any],
        timestamp: Optional[str] = None, fallback_id: Optional[str] = None,
    ) -> AGUIEvent:
        """A degraded-mode event: no log seq, ``event_id`` pinned to the durable high-water mark."""
        if fallback_id is None:
            n = self._fallback_seq.get(run_id, 0) + 1
            self._fallback_seq[run_id] = n
            fallback_id = f"fb:{self.instance_id}:{n}"
        event = AGUIEvent(
            event_id=self._counters.get(run_id, 0),
            agui_type=KERNEL_TO_AGUI_TYPE.get(kernel_event, "CUSTOM"),
            kernel_event=kernel_event,
            project_id=project_id,
            run_id=run_id,
            payload=dict(payload),
            fallback_id=fallback_id,
        )
        if timestamp:
            event.timestamp = timestamp
        return event

    async def _publish_durable(
        self, *, project_id: str, run_id: str, kernel_event: str, payload: Dict[str, Any],
    ) -> Optional[AGUIEvent]:
        """Allocate a log seq, persist, then deliver locally (None if no seq)."""
        lock = self._publish_locks.setdefault(run_id, asyncio.Lock())
        async with lock:
            try:
                seq = await self._log_op(self._log.allocate(run_id, project_id))  # type: ignore[union-attr]
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.debug("AG-UI log seq allocation failed for run %s", run_id, exc_info=True)
                return None
            if seq < 1:
                return None
            event = AGUIEvent(
                event_id=seq,
                agui_type=KERNEL_TO_AGUI_TYPE.get(kernel_event, "CUSTOM"),
                kernel_event=kernel_event,
                project_id=project_id,
                run_id=run_id,
                payload=dict(payload),
            )
            try:
                await self._log_op(self._log.append(event))  # type: ignore[union-attr]
            except asyncio.CancelledError:
                raise
            except Exception:
                # Delivered live with its seq; other workers skip the hole after a wait.
                logger.debug("AG-UI log append failed for run %s", run_id, exc_info=True)
            if seq > self._counters.get(run_id, 0) + 1:
                # Another worker published in between: deliver its events first.
                await self._fill_from_log(run_id, upto=seq - 1)
            self._deliver_if_new(event)
            if kernel_event == _AGUI_TERMINAL_EVENT:
                self._publish_locks.pop(run_id, None)
            return event

    async def publish(
        self,
        *,
        project_id: str,
        run_id: str,
        kernel_event: str,
        payload: Dict[str, Any],
    ) -> AGUIEvent:
        event: Optional[AGUIEvent] = None
        if self._log_usable():
            event = await self._publish_durable(
                project_id=project_id, run_id=run_id, kernel_event=kernel_event, payload=payload
            )
        sequenced = event is not None
        if event is None:
            make = self._next_fallback_event if self._log is not None else self._next_event
            event = make(project_id=project_id, run_id=run_id, kernel_event=kernel_event, payload=payload)
            self._deliver_local(event)

        if self._redis_publisher is not None:
            envelope: Dict[str, Any] = {"o": self.instance_id, "e": event.to_dict()}
            if sequenced:
                envelope["d"] = 1  # event_id is the run's log seq, shared by every worker
            try:
                await self._redis_publisher(
                    self.redis_channel_for_run(run_id), json.dumps(envelope, default=str)
                )
            except Exception:
                logger.debug("AG-UI Redis fanout failed open for run %s", run_id, exc_info=True)
        return event

    # -- cross-worker ------------------------------------------------------- #

    def _parse_remote(self, message: Any) -> Optional[Tuple[str, AGUIEvent, bool]]:
        """Validate a pub/sub message; (origin, event, log-sequenced) or None if dropped."""
        if not isinstance(message, dict) or message.get("type") not in ("pmessage", "message"):
            return None
        channel = message.get("channel")
        if isinstance(channel, bytes):
            channel = channel.decode("utf-8", "replace")
        data = message.get("data")
        if isinstance(data, bytes):
            data = data.decode("utf-8", "replace")
        if (
            not isinstance(channel, str)
            or not channel.startswith(AGUI_CHANNEL_PREFIX)
            or not isinstance(data, str)
            or len(data) > _AGUI_MAX_REMOTE_BYTES
        ):
            return None
        try:
            body = json.loads(data)
        except ValueError:
            return None
        if not isinstance(body, dict):
            return None
        origin = body.get("o")
        if origin == self.instance_id:
            return None  # our own echo: already delivered locally
        raw = body.get("e")
        run_id = channel[len(AGUI_CHANNEL_PREFIX):]
        if not isinstance(origin, str) or not origin or len(origin) > 64 or not isinstance(raw, dict):
            return None
        event = _coerce_agui_event(raw, run_id)
        if event is None:
            logger.warning("Dropping invalid AG-UI event from pub/sub for run %s", run_id[:128])
            return None
        if run_id not in self._subscribers:
            return None  # nobody here is watching this run
        return origin, event, body.get("d") == 1 and self._log is not None

    def _deliver_unsequenced(self, origin: str, event: AGUIEvent) -> Optional[AGUIEvent]:
        """A remote event without a log seq: drop duplicates, then deliver it locally.

        With a log attached it becomes a fallback event here too (its
        ``fallback_id`` kept, ``event_id`` pinned to this worker's durable
        high-water mark), so it never takes an id a durable seq will use.
        Without a log it is re-sequenced locally (legacy mode).
        """
        run_id = event.run_id
        seen = self._remote_seen.setdefault(run_id, set())
        fallback_id = event.fallback_id or f"fb:{origin}:{event.event_id}"
        key = (origin, fallback_id)
        if key in seen:
            return None
        if len(seen) >= _AGUI_SEEN_PER_RUN:
            seen.clear()
        seen.add(key)
        if self._log is not None:
            local = self._next_fallback_event(
                project_id=event.project_id, run_id=run_id, kernel_event=event.kernel_event,
                payload=event.payload, timestamp=event.timestamp, fallback_id=fallback_id,
            )
        else:
            local = self._next_event(
                project_id=event.project_id, run_id=run_id, kernel_event=event.kernel_event,
                payload=event.payload, timestamp=event.timestamp,
            )
        self._deliver_local(local)
        return local

    def handle_pubsub_message(self, message: Any) -> Optional[AGUIEvent]:
        """Deliver one other worker's event to local subscribers (None if dropped).

        Synchronous variant: no gap fill (subscribers refill gaps themselves).
        """
        parsed = self._parse_remote(message)
        if parsed is None:
            return None
        origin, event, sequenced = parsed
        if not sequenced:
            return self._deliver_unsequenced(origin, event)
        return event if self._deliver_if_new(event) else None

    async def handle_pubsub_message_async(self, message: Any) -> Optional[AGUIEvent]:
        """Like ``handle_pubsub_message``, but fills a seq gap from the log first."""
        parsed = self._parse_remote(message)
        if parsed is None:
            return None
        origin, event, sequenced = parsed
        if not sequenced:
            return self._deliver_unsequenced(origin, event)
        if event.event_id > self._counters.get(event.run_id, 0) + 1:
            await self._fill_from_log(event.run_id, upto=event.event_id - 1)
        return event if self._deliver_if_new(event) else None

    async def backfill_watched_runs(self) -> int:
        """Deliver logged events this worker missed, for every run watched here."""
        total = 0
        for run_id in list(self._subscribers):
            total += await self._fill_from_log(run_id)
        return total

    def ensure_listener(self) -> None:
        if self._redis_getter is None:
            return
        if self._listener is not None and not self._listener.done():
            return
        try:
            self._listener = asyncio.get_running_loop().create_task(self._listen())
        except RuntimeError:  # no running loop (sync context)
            self._listener = None

    async def _listen(self) -> None:
        backoff = self.listener_backoff_seconds
        while True:
            pubsub = None
            try:
                redis = await self._redis_getter()  # type: ignore[misc]
                pubsub = redis.pubsub()
                await pubsub.psubscribe(AGUI_CHANNEL_PATTERN)
                backoff = self.listener_backoff_seconds
                # Events published while we were not subscribed (a Redis outage,
                # before the first connect) exist only in the log: refill them.
                await self.backfill_watched_runs()
                while True:
                    message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                    if message is not None:
                        await self.handle_pubsub_message_async(message)
                    elif not self._subscribers:
                        await asyncio.sleep(0.05)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("AG-UI pub/sub listener error, retrying in %.0fs: %s", backoff, exc)
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, 30.0)
            finally:
                if pubsub is not None:
                    try:
                        await pubsub.punsubscribe(AGUI_CHANNEL_PATTERN)
                        await pubsub.aclose()
                    except Exception:
                        pass

    async def aclose(self) -> None:
        if self._listener is not None:
            self._listener.cancel()
            try:
                await self._listener
            except BaseException:
                pass
            self._listener = None

    def get_history(self, run_id: str, *, after_event_id: int = 0) -> List[AGUIEvent]:
        return [e for e in self._history.get(run_id, []) if e.event_id > after_event_id]

    async def _replay(self, run_id: str, after: int, project_id: Optional[str]) -> List[AGUIEvent]:
        """Events after ``after``: the durable log first, then newer in-memory ones.

        In-memory fallback events (degraded mode) whose pinned ``event_id`` is
        at or after ``after`` are merged in after the durable event they follow.
        """
        out = (
            await self._read_log(run_id, after, project_id=project_id, mark_compaction=True)
            if self._log is not None else []
        )
        last = out[-1].event_id if out else after
        history = self._history.get(run_id, [])
        fallback = [e for e in history if e.fallback_id is not None and e.event_id >= after]
        out.extend(e for e in history if e.fallback_id is None and e.event_id > last)
        if not fallback:
            return out
        if project_id is not None:
            fallback = [e for e in fallback if e.project_id == project_id]
        # Stable: a durable event (or the compaction marker standing in for it),
        # then the fallback events published after it.
        merged = out + fallback
        merged.sort(key=lambda e: (e.event_id, 1 if e.fallback_id is not None else 0))
        return merged

    async def subscribe(
        self,
        run_id: str,
        *,
        after_event_id: int = 0,
        heartbeat_seconds: float = 15.0,
        project_id: Optional[str] = None,
    ) -> AsyncIterator[AGUIEvent]:
        """Yield events after `after_event_id` (replay, then live) until run completion.

        With a log attached, replay reads the log (``after_event_id`` is a
        ``Last-Event-ID`` valid on any worker), a skipped id is refilled from
        the log, and an idle heartbeat re-polls the log, so events missed while
        Redis was down still arrive, in order and once each.
        """
        queue: asyncio.Queue[Optional[AGUIEvent]] = asyncio.Queue(maxsize=200)
        subs = self._subscribers.setdefault(run_id, set())
        subs.add(queue)
        self.ensure_listener()
        seen_id = after_event_id
        seen_fallback: Set[str] = set()  # degraded-mode events: de-duplicated by fallback_id
        try:
            replay = await self._replay(run_id, after_event_id, project_id)
            for past in replay:
                if past.fallback_id is not None:
                    if past.fallback_id in seen_fallback:
                        continue
                    seen_fallback.add(past.fallback_id)
                elif past.event_id <= seen_id:
                    continue
                else:
                    seen_id = past.event_id
                yield past
                if past.kernel_event == _AGUI_TERMINAL_EVENT:
                    return
            if self._log is not None and replay and seen_id > self._counters.get(run_id, 0):
                # The log is ahead of this worker: let the listener resume from here.
                self._counters[run_id] = seen_id

            while True:
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
                except asyncio.TimeoutError:
                    caught = False
                    if self._log is not None:
                        # Recover anything a dropped pub/sub message hid from us.
                        for past in await self._read_log(
                            run_id, seen_id, project_id=project_id, mark_compaction=True
                        ):
                            if past.event_id <= seen_id:
                                continue
                            seen_id = past.event_id
                            caught = True
                            yield past
                            if past.kernel_event == _AGUI_TERMINAL_EVENT:
                                return
                    if not caught:
                        # Keepalive to prevent proxy timeouts, without advancing event_id
                        yield AGUIEvent(
                            event_id=seen_id,
                            agui_type="HEARTBEAT",
                            kernel_event="heartbeat",
                            project_id="",
                            run_id=run_id,
                            payload={"status": "alive"},
                        )
                    continue
                if item is None:
                    return
                if item.fallback_id is not None:
                    # Degraded mode: no seq of its own; never advances seen_id.
                    if item.fallback_id in seen_fallback:
                        continue
                    seen_fallback.add(item.fallback_id)
                    yield item
                    if item.kernel_event == _AGUI_TERMINAL_EVENT:
                        return
                    continue
                if item.event_id <= seen_id:
                    continue
                if item.event_id > seen_id + 1 and self._log is not None:
                    for past in await self._read_log(
                        run_id, seen_id, upto=item.event_id - 1, project_id=project_id,
                        mark_compaction=True,
                    ):
                        if past.event_id <= seen_id:
                            continue
                        seen_id = past.event_id
                        yield past
                        if past.kernel_event == _AGUI_TERMINAL_EVENT:
                            return
                    if item.event_id <= seen_id:
                        continue
                seen_id = item.event_id
                yield item
                if item.kernel_event == _AGUI_TERMINAL_EVENT:
                    return
        finally:
            subs.discard(queue)
            if not subs:
                self._subscribers.pop(run_id, None)
                self._remote_seen.pop(run_id, None)


# --------------------------------------------------------------------------- #
# 2. MCP Tool Gateway (Governed External & Built-In Tool Invocation + P1 Apps)
# --------------------------------------------------------------------------- #


def validate_mcp_endpoint_url(url: str) -> Tuple[bool, Optional[str]]:
    """Advisory SSRF pre-check for an external MCP server URL (registration time).

    https only, no credentials, no internal hostnames, no non-public IP literals,
    and (best effort) no hostname resolving to a non-public address. The
    authoritative check runs on every request inside `PinnedTransport`, which
    resolves once, validates every address and dials the validated IP.
    """
    return validate_url_with_dns(url, label="MCP")


# Revisions reachable through the `initialize` handshake, newest first.
MCP_CLIENT_PROTOCOL_VERSIONS: Tuple[str, ...] = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
MCP_CLIENT_INFO: Dict[str, str] = {"name": "forge-ai-mcp-gateway", "version": "1.0.0"}
_MCP_ACCEPT = "application/json, text/event-stream"
_MCP_SESSION_ID_RE = re.compile(r"^[\x21-\x7e]{1,256}$")
JSONRPC_METHOD_NOT_FOUND_CODE = -32601
_MCP_EVENT_ID_RE = re.compile(r"^[\x21-\x7e]{1,256}$")  # echoed back in the Last-Event-ID header
MCP_MAX_SSE_RESUME_ATTEMPTS = 2  # GET + Last-Event-ID reconnects per request
MCP_MAX_SSE_RETRY_DELAY_SECONDS = 1.0  # cap on a server-requested `retry:` delay
MCP_MAX_SERVER_REQUESTS_PER_EXCHANGE = 16  # server->client requests answered per request
MCP_LIST_TOOLS_MAX_PAGES = 20  # tools/list pages followed via nextCursor
MCP_MAX_CURSOR_LENGTH = 1024


class MCPClientError(ValueError):
    """Raised for any failed or rejected external MCP exchange."""


@dataclass
class MCPSessionState:
    """Negotiated state for one external MCP endpoint."""

    protocol_version: Optional[str] = None  # None => legacy server without `initialize`
    session_id: Optional[str] = None
    server_capabilities: Dict[str, Any] = field(default_factory=dict)
    server_info: Dict[str, Any] = field(default_factory=dict)
    legacy: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class _MCPHTTPResult:
    status: int
    headers: httpx.Headers
    message: Optional[Dict[str, Any]] = None
    sse: bool = False


@dataclass
class _SSEExchange:
    """Per-request state shared by a POST's SSE stream and its GET resumptions."""

    endpoint_url: str
    headers: Dict[str, str]
    expect_id: Any = None
    last_event_id: Optional[str] = None
    retry_ms: Optional[int] = None
    bytes_read: int = 0
    resuming: bool = False
    resumes: int = 0
    server_requests_answered: int = 0

    def awaiting_resume(self, result: _MCPHTTPResult) -> bool:
        return self.expect_id is not None and result.status == 200 and result.sse and result.message is None


class StreamableHTTPMCPClient:
    """Streamable HTTP MCP client (JSON-RPC 2.0) for external MCP servers.

    Lifecycle per endpoint (lazy, on first call): `initialize` (protocolVersion,
    capabilities, clientInfo) -> store negotiated version + server capabilities
    -> `notifications/initialized` -> requests carrying `Mcp-Session-Id` (when
    the server issued one) and `MCP-Protocol-Version`. Responses may be
    `application/json` or `text/event-stream` (SSE, bounded in bytes and time).
    A 404 on a request bearing a session id re-initializes once and retries.
    `close_session` / `aclose` send DELETE for open sessions.

    Every HTTP request goes through `core.safe_http.PinnedTransport` (https only,
    DNS resolved once per request, all addresses validated, TCP dialled to the
    validated IP with TLS verified against the hostname, no redirects).

    Test seams: `transport` (an in-process httpx transport; policy, DNS and
    pinning still run before delegation), `resolver`, `network_backend`, `verify`.
    """

    MAX_RESPONSE_BYTES = 512 * 1024  # 512 KB cap (JSON body or whole SSE stream)

    def __init__(
        self,
        *,
        timeout_seconds: float = 8.0,
        transport: Optional[httpx.AsyncBaseTransport] = None,
        allowlisted_hosts: Optional[FrozenSet[str]] = None,
        resolver: Optional[Resolver] = None,
        network_backend: Any = None,
        verify: Any = True,
    ) -> None:
        self._timeout = min(10.0, max(0.2, float(timeout_seconds)))
        self._transport = PinnedTransport(
            allowlisted_hosts=allowlisted_hosts or frozenset(),
            resolver=resolver,
            verify=verify,
            network_backend=network_backend,
            inner=transport,
        )
        self._sessions: Dict[str, MCPSessionState] = {}
        self._init_locks: Dict[str, asyncio.Lock] = {}

    # ---- introspection ---------------------------------------------------- #

    def get_session(self, endpoint_url: str) -> Optional[MCPSessionState]:
        return self._sessions.get(self._key(endpoint_url))

    @staticmethod
    def _key(endpoint_url: str) -> str:
        return (endpoint_url or "").strip()

    # ---- HTTP ------------------------------------------------------------- #

    def _headers(self, session: Optional[MCPSessionState]) -> Dict[str, str]:
        headers = {
            "Accept": _MCP_ACCEPT,
            "Content-Type": "application/json",
            "User-Agent": "ForgeAI-MCP-Gateway/1.0",
        }
        if session is not None:
            if session.session_id:
                headers["Mcp-Session-Id"] = session.session_id
            if session.protocol_version:
                headers["MCP-Protocol-Version"] = session.protocol_version
        return headers

    async def _send(
        self,
        method: str,
        endpoint_url: str,
        *,
        headers: Dict[str, str],
        payload: Optional[Dict[str, Any]] = None,
        expect_id: Any = None,
    ) -> _MCPHTTPResult:
        """One JSON-RPC exchange, resuming a dropped SSE response stream if possible.

        When a POST's SSE stream ends (or the connection drops) before the
        response arrives and the server tagged its events with `id`, the
        stream is resumed with `GET` + `Last-Event-ID` (MCP Streamable HTTP
        "Resumability and Redelivery"), at most MCP_MAX_SSE_RESUME_ATTEMPTS
        times. Every resume goes through the same pinned transport, URL
        policy, byte budget (shared across the whole exchange) and deadline.
        """
        exch = _SSEExchange(endpoint_url=endpoint_url, headers=headers, expect_id=expect_id)
        result = await self._send_once(method, endpoint_url, headers=headers, payload=payload, exch=exch)
        if not exch.awaiting_resume(result):
            return result
        for _attempt in range(MCP_MAX_SSE_RESUME_ATTEMPTS):
            if not exch.last_event_id:
                break
            delay = min(MCP_MAX_SSE_RETRY_DELAY_SECONDS, max(0.0, (exch.retry_ms or 0) / 1000.0))
            if delay:
                await asyncio.sleep(delay)
            resume_headers = {k: v for k, v in headers.items() if k.lower() != "content-type"}
            resume_headers["Accept"] = "text/event-stream"
            resume_headers["Last-Event-ID"] = exch.last_event_id
            exch.resuming = True
            exch.resumes += 1
            resumed = await self._send_once("GET", endpoint_url, headers=resume_headers, payload=None, exch=exch)
            if resumed.status != 200:
                raise MCPClientError(f"External MCP SSE stream resumption failed (HTTP {resumed.status})")
            if resumed.message is not None:
                return resumed
        if exch.resumes:
            raise MCPClientError(
                f"External MCP SSE stream ended without a response after {exch.resumes} resumption attempt(s)"
            )
        raise MCPClientError("External MCP SSE stream ended without a response")

    async def _send_once(
        self,
        method: str,
        endpoint_url: str,
        *,
        headers: Dict[str, str],
        payload: Optional[Dict[str, Any]],
        exch: "_SSEExchange",
    ) -> _MCPHTTPResult:
        ok, err = check_url_static(endpoint_url, allowlisted_hosts=self._transport.allowlisted_hosts, label="MCP")
        if not ok:
            raise BlockedDestinationError(err or "Invalid external MCP endpoint URL")

        async def _do() -> _MCPHTTPResult:
            async with httpx.AsyncClient(
                transport=self._transport,
                timeout=httpx.Timeout(self._timeout),
                follow_redirects=False,
            ) as client:
                async with client.stream(method, endpoint_url, json=payload, headers=headers) as resp:
                    if 300 <= resp.status_code < 400:
                        raise BlockedDestinationError(
                            f"External MCP server attempted disallowed HTTP redirect ({resp.status_code})"
                        )
                    result = _MCPHTTPResult(status=resp.status_code, headers=resp.headers)
                    if exch.expect_id is None or resp.status_code != 200:
                        return result
                    ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
                    if ctype == "text/event-stream":
                        result.sse = True
                        result.message = await self._read_sse_response(resp, exch)
                    elif ctype == "application/json" and not exch.resuming:
                        raw = await read_capped_body(resp, self.MAX_RESPONSE_BYTES, label="External MCP")
                        result.message = self._match_json_response(raw, exch.expect_id)
                    else:
                        raise MCPClientError("External MCP server returned an unsupported content type")
                    return result

        try:
            # Overall deadline on top of httpx per-operation timeouts (slow-drip SSE defense).
            return await asyncio.wait_for(_do(), timeout=self._timeout * 2)
        except asyncio.TimeoutError as exc:
            raise MCPClientError("External MCP server timed out") from exc
        except httpx.HTTPError as exc:
            raise MCPClientError(f"External MCP transport error ({type(exc).__name__})") from exc

    @staticmethod
    def _is_response_for(msg: Any, expect_id: Any) -> bool:
        return (
            isinstance(msg, dict)
            and msg.get("id") == expect_id
            and ("result" in msg or "error" in msg)
        )

    @staticmethod
    def _is_server_request(msg: Any) -> bool:
        return (
            isinstance(msg, dict)
            and isinstance(msg.get("method"), str)
            and "id" in msg
            and "result" not in msg
            and "error" not in msg
        )

    def _match_json_response(self, raw: bytes, expect_id: Any) -> Dict[str, Any]:
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise MCPClientError("External MCP server returned invalid JSON") from exc
        candidates = parsed if isinstance(parsed, list) else [parsed]
        for msg in candidates:
            if self._is_response_for(msg, expect_id):
                return msg
        if not isinstance(parsed, (dict, list)):
            raise MCPClientError("External MCP server returned non-object JSON-RPC payload")
        raise MCPClientError("External MCP server returned no response matching the request id")

    async def _answer_server_request(self, exch: "_SSEExchange", msg: Dict[str, Any]) -> None:
        """Reply to a server->client request seen on a response stream.

        `ping` is answered with an empty result; anything else (sampling,
        elicitation, roots, ...) gets JSON-RPC -32601 so the server does not
        wait forever on a client that will never handle it. Replies are POSTed
        through the same pinned transport and capped per exchange.
        """
        rid = msg.get("id")
        if isinstance(rid, bool) or not isinstance(rid, (str, int)):
            return  # not a valid JSON-RPC request id; nothing addressable to answer
        if exch.server_requests_answered >= MCP_MAX_SERVER_REQUESTS_PER_EXCHANGE:
            raise MCPClientError("External MCP server sent too many server-to-client requests")
        exch.server_requests_answered += 1
        if msg.get("method") == "ping":
            reply: Dict[str, Any] = {"jsonrpc": "2.0", "id": rid, "result": {}}
        else:
            reply = {
                "jsonrpc": "2.0",
                "id": rid,
                "error": {"code": JSONRPC_METHOD_NOT_FOUND_CODE, "message": "Method not supported"},
            }
        reply_headers = {k: v for k, v in exch.headers.items() if k.lower() != "last-event-id"}
        reply_headers["Accept"] = _MCP_ACCEPT
        reply_headers["Content-Type"] = "application/json"
        try:
            sent = await self._send_once(
                "POST",
                exch.endpoint_url,
                headers=reply_headers,
                payload=reply,
                exch=_SSEExchange(endpoint_url=exch.endpoint_url, headers=reply_headers, expect_id=None),
            )
            if sent.status not in (200, 202, 204):
                logger.debug("MCP server rejected reply to %r (HTTP %s)", msg.get("method"), sent.status)
        except (MCPClientError, SafeHTTPError):
            logger.debug("MCP reply to server request %r failed", msg.get("method"), exc_info=True)

    async def _read_sse_response(self, resp: httpx.Response, exch: "_SSEExchange") -> Optional[Dict[str, Any]]:
        """Parse an SSE stream and return the JSON-RPC response matching the exchange.

        Server notifications are skipped; server->client requests are answered
        (see `_answer_server_request`). `id` / `retry` fields are tracked for
        resumption. Returns None when the stream ends (or drops after an event
        id was seen) before the response, so the caller can resume. The byte
        budget is shared by every stream of the exchange; the caller's
        deadline bounds each stream's duration.
        """
        decoder = codecs.getincrementaldecoder("utf-8")(errors="strict")
        pending = ""
        data_lines: List[str] = []
        event_type = ""

        async def _dispatch() -> Optional[Dict[str, Any]]:
            nonlocal data_lines, event_type
            data, etype = "\n".join(data_lines), event_type
            data_lines, event_type = [], ""
            if not data or etype not in ("", "message"):
                return None
            try:
                parsed = json.loads(data)
            except json.JSONDecodeError as exc:
                raise MCPClientError("External MCP server sent a malformed SSE event") from exc
            for msg in parsed if isinstance(parsed, list) else [parsed]:
                if self._is_response_for(msg, exch.expect_id):
                    return msg
                if self._is_server_request(msg):
                    await self._answer_server_request(exch, msg)
            return None

        async def _feed_line(line: str) -> Optional[Dict[str, Any]]:
            nonlocal event_type
            if line == "":
                return await _dispatch()
            if line.startswith(":"):
                return None
            name, _, value = line.partition(":")
            if value.startswith(" "):
                value = value[1:]
            if name == "data":
                data_lines.append(value)
            elif name == "event":
                event_type = value
            elif name == "id":
                if value == "":
                    exch.last_event_id = None
                elif _MCP_EVENT_ID_RE.match(value):
                    exch.last_event_id = value
                # else: unusable as a header value -> keep the previous id
            elif name == "retry" and value.isdigit():
                exch.retry_ms = int(value[:9])
            return None

        try:
            async for chunk in resp.aiter_bytes():
                exch.bytes_read += len(chunk)
                if exch.bytes_read > self.MAX_RESPONSE_BYTES:
                    raise MCPClientError("External MCP SSE response exceeded 512 KB safety limit")
                pending += decoder.decode(chunk)
                # Hold a trailing CR: it may be the first half of a CRLF.
                hold = pending.endswith("\r")
                work, pending = (pending[:-1], "\r") if hold else (pending, "")
                lines = work.replace("\r\n", "\n").replace("\r", "\n").split("\n")
                pending = lines.pop() + pending
                for line in lines:
                    found = await _feed_line(line)
                    if found is not None:
                        return found
            pending += decoder.decode(b"", final=True)
        except UnicodeDecodeError as exc:
            raise MCPClientError("External MCP server sent non-UTF-8 SSE data") from exc
        except httpx.TimeoutException:
            raise
        except httpx.TransportError:
            # Dropped connection: resumable only if the server gave us an event id.
            if exch.last_event_id:
                return None
            raise
        for line in pending.replace("\r\n", "\n").replace("\r", "\n").split("\n") + [""]:
            found = await _feed_line(line)
            if found is not None:
                return found
        return None

    # ---- lifecycle -------------------------------------------------------- #

    def _lock_for(self, key: str) -> asyncio.Lock:
        lock = self._init_locks.get(key)
        if lock is None:
            lock = self._init_locks[key] = asyncio.Lock()
        return lock

    async def _ensure_session(self, endpoint_url: str) -> MCPSessionState:
        key = self._key(endpoint_url)
        session = self._sessions.get(key)
        if session is not None:
            return session
        async with self._lock_for(key):
            session = self._sessions.get(key)
            if session is None:
                session = await self._initialize(key)
                self._sessions[key] = session
            return session

    async def _reinitialize(self, endpoint_url: str, stale: MCPSessionState) -> MCPSessionState:
        key = self._key(endpoint_url)
        async with self._lock_for(key):
            current = self._sessions.get(key)
            if current is not None and current is not stale:
                return current  # another caller already re-initialized
            self._sessions.pop(key, None)
            session = await self._initialize(key)
            self._sessions[key] = session
            return session

    async def _initialize(self, endpoint_url: str) -> MCPSessionState:
        rpc_id = _new_id("init")
        res = await self._send(
            "POST",
            endpoint_url,
            headers=self._headers(None),
            payload={
                "jsonrpc": "2.0",
                "id": rpc_id,
                "method": "initialize",
                "params": {
                    "protocolVersion": MCP_CLIENT_PROTOCOL_VERSIONS[0],
                    "capabilities": {},
                    "clientInfo": dict(MCP_CLIENT_INFO),
                },
            },
            expect_id=rpc_id,
        )
        if res.status != 200 or res.message is None:
            raise MCPClientError(f"External MCP initialize failed (HTTP {res.status})")
        msg = res.message
        if "error" in msg:
            err = msg["error"] if isinstance(msg["error"], dict) else {}
            if err.get("code") == JSONRPC_METHOD_NOT_FOUND_CODE:
                # Pre-lifecycle stateless JSON server: keep the plain JSON-RPC mode.
                return MCPSessionState(legacy=True)
            raise MCPClientError(f"External MCP initialize rejected: {str(msg['error'])[:200]}")

        result = msg.get("result") if isinstance(msg.get("result"), dict) else {}
        session_id = res.headers.get("mcp-session-id")
        if session_id is not None and not _MCP_SESSION_ID_RE.match(session_id):
            raise MCPClientError("External MCP server issued an invalid Mcp-Session-Id")
        version = result.get("protocolVersion")
        session = MCPSessionState(
            protocol_version=version if isinstance(version, str) else None,
            session_id=session_id,
            server_capabilities=dict(result.get("capabilities") or {})
            if isinstance(result.get("capabilities"), dict)
            else {},
            server_info=dict(result.get("serverInfo") or {}) if isinstance(result.get("serverInfo"), dict) else {},
        )
        if version not in MCP_CLIENT_PROTOCOL_VERSIONS:
            await self._terminate(endpoint_url, session)
            raise MCPClientError(f"External MCP server negotiated unsupported protocol version {str(version)[:32]!r}")

        notified = await self._send(
            "POST",
            endpoint_url,
            headers=self._headers(session),
            payload={"jsonrpc": "2.0", "method": "notifications/initialized"},
        )
        if notified.status not in (200, 202, 204):
            raise MCPClientError(f"External MCP server rejected notifications/initialized (HTTP {notified.status})")
        return session

    async def _terminate(self, endpoint_url: str, session: MCPSessionState) -> None:
        if not session.session_id:
            return
        try:
            await self._send("DELETE", endpoint_url, headers=self._headers(session))
        except (MCPClientError, SafeHTTPError):
            logger.debug("MCP session DELETE failed for %s", endpoint_url, exc_info=True)

    async def close_session(self, endpoint_url: str) -> None:
        """Forget the endpoint's session, sending DELETE if the server issued an id."""
        session = self._sessions.pop(self._key(endpoint_url), None)
        if session is not None:
            await self._terminate(self._key(endpoint_url), session)

    async def aclose(self) -> None:
        for key in list(self._sessions):
            await self.close_session(key)

    # ---- JSON-RPC --------------------------------------------------------- #

    async def _request(self, endpoint_url: str, method: str, params: Dict[str, Any]) -> Dict[str, Any]:
        session = await self._ensure_session(endpoint_url)
        for attempt in range(2):
            rpc_id = _new_id("rpc")
            res = await self._send(
                "POST",
                endpoint_url,
                headers=self._headers(session),
                payload={"jsonrpc": "2.0", "id": rpc_id, "method": method, "params": params},
                expect_id=rpc_id,
            )
            if res.status == 404 and session.session_id and attempt == 0:
                # Session expired / terminated server-side: re-initialize once.
                session = await self._reinitialize(endpoint_url, session)
                continue
            if res.status != 200 or res.message is None:
                raise MCPClientError(f"External MCP server returned HTTP {res.status}")
            return res.message
        raise MCPClientError("External MCP session could not be re-established")

    async def list_tools(self, endpoint_url: str) -> List[Dict[str, Any]]:
        """`tools/list`, following `nextCursor` for at most MCP_LIST_TOOLS_MAX_PAGES pages."""
        collected: List[Dict[str, Any]] = []
        seen_cursors: Set[str] = set()
        params: Dict[str, Any] = {}
        for _page in range(MCP_LIST_TOOLS_MAX_PAGES):
            res = await self._request(endpoint_url, "tools/list", params)
            if "error" in res:
                raise ValueError(str(res["error"])[:240])
            result = res.get("result") if isinstance(res.get("result"), dict) else {}
            tools = result.get("tools") if isinstance(result.get("tools"), list) else []
            collected.extend(t for t in tools if isinstance(t, dict) and t.get("name"))
            cursor = result.get("nextCursor")
            if not isinstance(cursor, str) or not cursor:
                return collected
            if len(cursor) > MCP_MAX_CURSOR_LENGTH or cursor in seen_cursors:
                logger.warning("MCP tools/list pagination stopped: invalid or repeated cursor from %s", endpoint_url)
                return collected
            seen_cursors.add(cursor)
            params = {"cursor": cursor}
        logger.warning(
            "MCP tools/list pagination stopped after %d pages for %s", MCP_LIST_TOOLS_MAX_PAGES, endpoint_url
        )
        return collected

    async def call_tool(
        self, endpoint_url: str, tool_name: str, arguments: Dict[str, Any]
    ) -> Dict[str, Any]:
        res = await self._request(endpoint_url, "tools/call", {"name": tool_name, "arguments": arguments})
        if "error" in res:
            raise ValueError(str(res["error"])[:240])
        return dict(res.get("result") or {})

    async def read_resource(self, endpoint_url: str, uri: str) -> Dict[str, Any]:
        """Fetch a resource (e.g. an MCP Apps `ui://` document) via `resources/read`."""
        res = await self._request(endpoint_url, "resources/read", {"uri": uri})
        if "error" in res:
            raise ValueError(str(res["error"])[:240])
        result = res.get("result")
        if not isinstance(result, dict):
            raise ValueError("External MCP server returned a malformed resources/read result")
        return result


def extract_mcp_app_resource_uri(raw_tool: Dict[str, Any]) -> Optional[str]:
    """Return the MCP Apps `ui://` resource a tool declares, if any.

    Supports the current `_meta.ui.resourceUri` shape and the legacy flat
    `_meta["ui/resourceUri"]` key. Non-`ui://` values are ignored.
    """
    meta = raw_tool.get("_meta")
    if not isinstance(meta, dict):
        return None
    candidate: Any = None
    ui = meta.get("ui")
    if isinstance(ui, dict):
        candidate = ui.get("resourceUri")
    if candidate is None:
        candidate = meta.get("ui/resourceUri")
    if isinstance(candidate, str) and candidate.startswith("ui://") and len(candidate) <= 512:
        return candidate
    return None


MCPToolHandler = Callable[[Dict[str, Any], Dict[str, Any]], Awaitable[Dict[str, Any]]]


@dataclass
class MCPToolSpec:
    name: str
    server_id: str
    description: str
    allowed_departments: FrozenSet[str]
    input_schema: Dict[str, Any]
    read_only: bool = True
    ui_resource_uri: Optional[str] = None  # MCP Apps `ui://` resource declared by the tool

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "server_id": self.server_id,
            "description": self.description,
            "allowed_departments": sorted(self.allowed_departments),
            "input_schema": self.input_schema,
            "read_only": self.read_only,
            "ui_resource_uri": self.ui_resource_uri,
        }


@dataclass
class MCPAppSpec:
    """P1 MCP App — declarative, XSS-safe interactive tool view bound to a governed MCP tool."""

    app_id: str
    title: str
    tool_name: str
    server_id: str
    description: str
    ui_schema: Dict[str, Any]
    protocol: str = "mcp-apps/v1"
    resource_uri: Optional[str] = None  # `ui://` resource rendered in a sandboxed iframe

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class MCPInvocationAudit:
    invocation_id: str
    tool_name: str
    server_id: str
    role: str
    department: str
    project_id: str
    status: str  # succeeded | denied | error
    reason: Optional[str] = None
    action: str = "tools/call"  # tools/call | resources/read
    resource_uri: Optional[str] = None
    created_at: str = field(default_factory=_utc_now)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class MCPGateway:
    """Governed MCP tool registry with per-department RBAC, external HTTP transport, P1 MCP Apps, and audit trail."""

    def __init__(self, *, http_client: Optional[StreamableHTTPMCPClient] = None) -> None:
        self._tools: Dict[str, Tuple[MCPToolSpec, MCPToolHandler]] = {}
        self._apps: Dict[str, MCPAppSpec] = {}
        self._http_client = http_client or StreamableHTTPMCPClient()
        self._audit_persister: Optional[Callable[[Dict[str, Any]], Awaitable[Any]]] = None
        self._servers: Dict[str, Dict[str, Any]] = {
            "forge-workspace-mcp": {
                "server_id": "forge-workspace-mcp",
                "transport": "in-process",
                "status": "connected",
            }
        }
        self._audit_log: List[MCPInvocationAudit] = []
        self._register_builtin_tools()
        self._register_builtin_apps()

    def attach_audit_persister(
        self, persister: Optional[Callable[[Dict[str, Any]], Awaitable[Any]]]
    ) -> None:
        """Attach an async MongoDB persister for immutable MCP invocation audits."""
        self._audit_persister = persister

    def _register_builtin_apps(self) -> None:
        builtins = [
            MCPAppSpec(
                app_id="app_security_hygiene",
                title="Security Hygiene Inspector",
                tool_name="security.static_scan",
                server_id="forge-workspace-mcp",
                description="Interactive static scanner checking code snippets for hardcoded credentials, unsafe HTML sinks, and shell injection.",
                ui_schema={
                    "input_field": "code",
                    "input_label": "Code Snippet",
                    "action_label": "Run Static Scan",
                    "result_view": "findings_list",
                },
            ),
            MCPAppSpec(
                app_id="app_skill_router",
                title="Skill Router Workbench",
                tool_name="skills.route",
                server_id="forge-workspace-mcp",
                description="Inspect live 9-domain SKILL.md activation scores, transitive dependencies, and permission boundaries for any role.",
                ui_schema={
                    "input_field": "objective",
                    "input_label": "Engineering Objective",
                    "action_label": "Route Skills",
                    "result_view": "skill_table",
                },
            ),
            MCPAppSpec(
                app_id="app_blackboard_explorer",
                title="Shared Blackboard Explorer",
                tool_name="blackboard.query",
                server_id="forge-workspace-mcp",
                description="Query versioned cross-agent artifacts published by active multi-agent DAG runs within this project.",
                ui_schema={
                    "input_field": "run_id",
                    "input_label": "Kernel Run ID",
                    "action_label": "Query Blackboard",
                    "result_view": "artifact_feed",
                },
            ),
        ]
        for app in builtins:
            self._apps[app.app_id] = app

    def list_apps(self) -> List[Dict[str, Any]]:
        return [a.to_dict() for a in self._apps.values()]

    def register_app(self, app: MCPAppSpec) -> None:
        self._apps[app.app_id] = app

    def get_app(self, app_id: str) -> Optional[MCPAppSpec]:
        return self._apps.get(app_id)

    def get_tool_spec(self, tool_name: str) -> Optional[MCPToolSpec]:
        entry = self._tools.get(tool_name)
        return entry[0] if entry else None

    def get_server(self, server_id: str) -> Optional[Dict[str, Any]]:
        return self._servers.get(server_id)

    @property
    def http_client(self) -> StreamableHTTPMCPClient:
        return self._http_client

    async def aclose(self) -> None:
        """Terminate open external MCP sessions (DELETE) on shutdown."""
        await self._http_client.aclose()

    def _register_builtin_tools(self) -> None:
        all_depts = frozenset(
            {
                "leadership",
                "business",
                "architecture",
                "design",
                "engineering",
                "infrastructure",
                "security",
                "quality",
                "delivery",
            }
        )

        async def _list_blackboard_summary(args: Dict[str, Any], ctx: Dict[str, Any]) -> Dict[str, Any]:
            from core.agent_kernel import get_agent_kernel

            run_id = str(args.get("run_id") or "")
            active = get_agent_kernel().get_active_run(run_id)
            if active is None or active.project_id != ctx.get("project_id"):
                return {"run_id": run_id, "artifact_count": 0, "artifacts": []}
            return {
                "run_id": run_id,
                "artifact_count": len(active.artifacts),
                "artifacts": active.artifacts[-10:],
            }

        async def _route_skills_tool(args: Dict[str, Any], _ctx: Dict[str, Any]) -> Dict[str, Any]:
            from core.skill_engine import get_skill_router

            router = get_skill_router()
            matches = router.route_for_task(
                role=str(args.get("role") or "backend_engineer"),
                department=str(args.get("department") or "engineering"),
                objective=str(args.get("objective") or ""),
                top_k=min(5, max(1, int(args.get("top_k") or 3))),
            )
            return {"skills": [m.to_dict() for m in matches]}

        async def _security_hygiene_check(args: Dict[str, Any], _ctx: Dict[str, Any]) -> Dict[str, Any]:
            from core.execution_sandbox import run_static_security_hygiene_scan

            snippet = str(args.get("code") or "")[:10000]
            findings = run_static_security_hygiene_scan(snippet)
            return {"finding_count": len(findings), "findings": findings}

        self.register_tool(
            MCPToolSpec(
                name="blackboard.query",
                server_id="forge-workspace-mcp",
                description="Inspect published Shared Blackboard artifacts for an active project kernel run.",
                allowed_departments=all_depts,
                input_schema={"type": "object", "properties": {"run_id": {"type": "string"}}},
                read_only=True,
            ),
            _list_blackboard_summary,
        )
        self.register_tool(
            MCPToolSpec(
                name="skills.route",
                server_id="forge-workspace-mcp",
                description="Resolve relevant SKILL.md capabilities and permissions for an agent role.",
                allowed_departments=all_depts,
                input_schema={
                    "type": "object",
                    "properties": {
                        "role": {"type": "string"},
                        "department": {"type": "string"},
                        "objective": {"type": "string"},
                    },
                },
                read_only=True,
            ),
            _route_skills_tool,
        )
        self.register_tool(
            MCPToolSpec(
                name="security.static_scan",
                server_id="forge-workspace-mcp",
                description="Run static security hygiene checks for hardcoded secrets, unsafe HTML sinks, or shell execution.",
                allowed_departments=frozenset({"security", "quality", "engineering", "architecture"}),
                input_schema={"type": "object", "properties": {"code": {"type": "string"}}},
                read_only=True,
            ),
            _security_hygiene_check,
        )

    def register_external_server(self, server_id: str, endpoint_url: str) -> Dict[str, Any]:
        ok, err = validate_mcp_endpoint_url(endpoint_url)
        if not ok:
            raise ValueError(err or "Invalid MCP server URL")
        clean_id = "".join(ch for ch in (server_id or "").strip() if ch.isalnum() or ch in "-_")[:48]
        if not clean_id:
            raise ValueError("Invalid MCP server_id")
        entry = {
            "server_id": clean_id,
            "endpoint_url": endpoint_url.strip(),
            "transport": "streamable-http",
            "status": "registered",
        }
        self._servers[clean_id] = entry
        return entry

    async def discover_external_tools(
        self,
        server_id: str,
        *,
        allowed_departments: Optional[FrozenSet[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Discover and register tools from a registered external Streamable HTTP MCP server."""
        server = self._servers.get(server_id)
        if not server or server.get("transport") != "streamable-http":
            raise ValueError(f"External Streamable HTTP MCP server '{server_id}' not found")
        endpoint_url = str(server["endpoint_url"])
        raw_tools = await self._http_client.list_tools(endpoint_url)
        depts = allowed_departments or frozenset({"engineering", "architecture", "security", "quality"})
        registered: List[Dict[str, Any]] = []

        for raw in raw_tools[:30]:
            remote_name = str(raw.get("name") or "").strip()[:64]
            if not remote_name:
                continue
            scoped_name = f"{server_id}.{remote_name}"
            desc = str(raw.get("description") or f"External MCP tool {remote_name}")[:280]
            schema = raw.get("inputSchema") if isinstance(raw.get("inputSchema"), dict) else {"type": "object"}

            def _make_proxy(ep: str, rname: str) -> MCPToolHandler:
                async def _proxy_handler(args: Dict[str, Any], _ctx: Dict[str, Any]) -> Dict[str, Any]:
                    return await self._http_client.call_tool(ep, rname, args)
                return _proxy_handler

            ui_uri = extract_mcp_app_resource_uri(raw)
            spec = MCPToolSpec(
                name=scoped_name,
                server_id=server_id,
                description=desc,
                allowed_departments=depts,
                input_schema=schema,
                read_only=bool(raw.get("readOnly", True)),
                ui_resource_uri=ui_uri,
            )
            self.register_tool(spec, _make_proxy(endpoint_url, remote_name))
            if ui_uri:
                app_id = "app_" + "".join(
                    ch if ch.isalnum() else "_" for ch in scoped_name
                )[:96]
                self.register_app(
                    MCPAppSpec(
                        app_id=app_id,
                        title=str(raw.get("title") or remote_name)[:120],
                        tool_name=scoped_name,
                        server_id=server_id,
                        description=desc,
                        ui_schema={"kind": "mcp-app-resource", "resource_uri": ui_uri},
                        resource_uri=ui_uri,
                    )
                )
            registered.append(spec.to_dict())

        server["status"] = "connected"
        server["discovered_tools"] = len(registered)
        return registered

    def register_tool(self, spec: MCPToolSpec, handler: MCPToolHandler) -> None:
        self._tools[spec.name] = (spec, handler)

    def list_tools(self, *, department: Optional[str] = None) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for spec, _ in sorted(self._tools.values(), key=lambda pair: pair[0].name):
            if department and department not in spec.allowed_departments:
                continue
            out.append(spec.to_dict())
        return out

    def list_servers(self) -> List[Dict[str, Any]]:
        return list(self._servers.values())

    def get_audit_log(self, *, project_id: Optional[str] = None, limit: int = 50) -> List[Dict[str, Any]]:
        entries = self._audit_log
        if project_id:
            entries = [e for e in entries if e.project_id == project_id]
        return [e.to_dict() for e in entries[-limit:]]

    async def record_audit(self, audit: MCPInvocationAudit) -> None:
        await self._record_audit(audit)

    async def _record_audit(self, audit: MCPInvocationAudit) -> None:
        self._audit_log.append(audit)
        if len(self._audit_log) > 500:
            del self._audit_log[: len(self._audit_log) - 500]
        if self._audit_persister is not None:
            try:
                await self._audit_persister(audit.to_dict())
            except Exception:
                logger.debug("MCP audit persistence failed open", exc_info=True)

    async def invoke_tool(
        self,
        *,
        tool_name: str,
        arguments: Dict[str, Any],
        role: str,
        department: str,
        project_id: str,
    ) -> Dict[str, Any]:
        entry = self._tools.get(tool_name)
        if entry is None:
            audit = MCPInvocationAudit(
                invocation_id=_new_id("mcp"),
                tool_name=tool_name,
                server_id="unknown",
                role=role,
                department=department,
                project_id=project_id,
                status="denied",
                reason=f"Unknown MCP tool '{tool_name}'",
            )
            await self._record_audit(audit)
            return {"ok": False, "error": audit.reason, "audit": audit.to_dict()}

        spec, handler = entry
        if department not in spec.allowed_departments:
            audit = MCPInvocationAudit(
                invocation_id=_new_id("mcp"),
                tool_name=tool_name,
                server_id=spec.server_id,
                role=role,
                department=department,
                project_id=project_id,
                status="denied",
                reason=f"Department '{department}' is not permitted to invoke '{tool_name}'",
            )
            await self._record_audit(audit)
            return {"ok": False, "error": audit.reason, "audit": audit.to_dict()}

        try:
            result = await handler(
                dict(arguments or {}),
                {"role": role, "department": department, "project_id": project_id},
            )
            audit = MCPInvocationAudit(
                invocation_id=_new_id("mcp"),
                tool_name=tool_name,
                server_id=spec.server_id,
                role=role,
                department=department,
                project_id=project_id,
                status="succeeded",
            )
            await self._record_audit(audit)
            return {"ok": True, "result": result, "audit": audit.to_dict()}
        except Exception as exc:
            audit = MCPInvocationAudit(
                invocation_id=_new_id("mcp"),
                tool_name=tool_name,
                server_id=spec.server_id,
                role=role,
                department=department,
                project_id=project_id,
                status="error",
                reason=str(exc)[:300],
            )
            await self._record_audit(audit)
            return {"ok": False, "error": audit.reason, "audit": audit.to_dict()}


# --------------------------------------------------------------------------- #
# 3. A2UI Declarative Generative Surface Builder (XSS-Safe Typed Components)
# --------------------------------------------------------------------------- #
#
# Every A2UI component is a flat, typed JSON object: ``{"type": <name>, ...props}``.
# Each component type has a closed prop schema; unknown component types, unknown
# props (at any nesting depth), wrong types, oversize strings/lists, control
# characters and non-http(s) URLs are rejected. Components never carry raw HTML:
# every string is data that the client renders as escaped text nodes, so markup
# such as ``<script>`` stays inert.

A2UI_LINK_URL_SCHEMES: FrozenSet[str] = frozenset({"http", "https"})
A2UI_TONES: FrozenSet[str] = frozenset({"info", "success", "warning", "error"})
A2UI_TASK_STATUSES: FrozenSet[str] = frozenset(
    {"pending", "running", "completed", "failed", "blocked", "cancelled"}
)
A2UI_AGENT_STATUSES: FrozenSet[str] = frozenset({"idle", "active", "completed", "failed", "blocked"})
A2UI_TIMELINE_STATUSES: FrozenSet[str] = A2UI_TASK_STATUSES | frozenset(
    {"info", "answered", "rejected", "timeout"}
)


@dataclass(frozen=True)
class A2UIProp:
    """Declarative schema node for a single A2UI prop (or list item / object field)."""

    kind: str  # str | int | num | bool | enum | url | list | obj
    required: bool = True
    nullable: bool = False
    max_len: int = 200
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    choices: FrozenSet[str] = frozenset()
    item: Optional["A2UIProp"] = None
    fields: Optional[Dict[str, "A2UIProp"]] = None
    max_items: int = 50
    multiline: bool = False


def _p_str(
    max_len: int = 200, *, required: bool = True, nullable: bool = False, multiline: bool = False
) -> A2UIProp:
    return A2UIProp("str", required=required, nullable=nullable, max_len=max_len, multiline=multiline)


def _p_int(
    lo: Optional[float] = None, hi: Optional[float] = None, *, required: bool = True, nullable: bool = False
) -> A2UIProp:
    return A2UIProp("int", required=required, nullable=nullable, min_value=lo, max_value=hi)


def _p_num(
    lo: Optional[float] = None, hi: Optional[float] = None, *, required: bool = True, nullable: bool = False
) -> A2UIProp:
    return A2UIProp("num", required=required, nullable=nullable, min_value=lo, max_value=hi)


def _p_bool(*, required: bool = True, nullable: bool = False) -> A2UIProp:
    return A2UIProp("bool", required=required, nullable=nullable)


def _p_enum(choices: FrozenSet[str], *, required: bool = True) -> A2UIProp:
    return A2UIProp("enum", required=required, choices=frozenset(choices))


def _p_url(*, required: bool = True) -> A2UIProp:
    return A2UIProp("url", required=required, max_len=2048)


def _p_list(item: A2UIProp, max_items: int = 50, *, required: bool = True) -> A2UIProp:
    return A2UIProp("list", required=required, item=item, max_items=max_items)


def _p_obj(fields: Dict[str, A2UIProp]) -> A2UIProp:
    return A2UIProp("obj", fields=fields)


A2UI_COMPONENT_SCHEMAS: Dict[str, Dict[str, A2UIProp]] = {
    # --- Original six components -------------------------------------------
    "heading": {
        "text": _p_str(200),
        "level": _p_int(1, 4, required=False),
    },
    "metric_row": {
        "items": _p_list(_p_obj({"label": _p_str(80), "value": _p_str(80)}), 12),
    },
    "checklist": {
        "items": _p_list(_p_obj({"label": _p_str(200), "checked": _p_bool()}), 50),
    },
    "approval_card": {
        "gate_id": _p_str(120, nullable=True),
        "gate_name": _p_str(200, nullable=True),
        "reason": _p_str(1000, required=False, nullable=True, multiline=True),
        "wave_index": _p_int(0, None, required=False, nullable=True),
        "risk_level": _p_str(40, required=False, nullable=True),
        "actions": _p_list(_p_enum(frozenset({"approve", "reject"})), 2),
    },
    "conflict_list": {
        "items": _p_list(
            _p_obj(
                {
                    "file_path": _p_str(500, nullable=True),
                    "wave_index": _p_int(0, None, required=False, nullable=True),
                    "roles": A2UIProp("list", required=False, nullable=True, item=_p_str(80), max_items=20),
                    "status": _p_str(40, required=False, nullable=True),
                }
            ),
            50,
        ),
    },
    "eval_table": {
        "rows": _p_list(
            _p_obj(
                {
                    "role": _p_str(80, nullable=True),
                    "artifact_type": _p_str(80, nullable=True),
                    "score": _p_num(0, 1, nullable=True),
                    "passed": _p_bool(nullable=True),
                }
            ),
            50,
        ),
    },
    # --- Agent-surface components -------------------------------------------
    "text_block": {
        # "markdown" is rendered client-side from a tiny safe subset (headings,
        # bullets, paragraphs) into React text nodes; it is never turned into HTML.
        "text": _p_str(4000, multiline=True),
        "format": _p_enum(frozenset({"plain", "markdown"}), required=False),
    },
    "key_value_list": {
        "items": _p_list(_p_obj({"key": _p_str(80), "value": _p_str(500)}), 30),
    },
    "progress_bar": {
        "label": _p_str(120),
        "value": _p_num(0, None),
        "max": _p_num(0, None),
        "tone": _p_enum(A2UI_TONES, required=False),
    },
    "timeline": {
        "events": _p_list(
            _p_obj(
                {
                    "timestamp": _p_str(64, required=False, nullable=True),
                    "actor": _p_str(80, required=False, nullable=True),
                    "label": _p_str(300),
                    "status": _p_enum(A2UI_TIMELINE_STATUSES, required=False),
                }
            ),
            50,
        ),
    },
    "status_list": {
        "items": _p_list(
            _p_obj(
                {
                    "id": _p_str(120, required=False),
                    "title": _p_str(200),
                    "status": _p_enum(A2UI_TASK_STATUSES),
                    "owner": _p_str(80, required=False, nullable=True),
                    "detail": _p_str(500, required=False, nullable=True),
                }
            ),
            100,
        ),
    },
    "code_diff": {
        # Unified-diff text only; rendered line-by-line as escaped text.
        "diff": _p_str(20000, multiline=True),
        "file_path": _p_str(500, required=False, nullable=True),
        "language": _p_str(40, required=False, nullable=True),
    },
    "cost_breakdown": {
        "currency": _p_enum(frozenset({"USD"})),
        "total": _p_num(0, None),
        "budget": _p_num(0, None, required=False, nullable=True),
        "items": _p_list(_p_obj({"label": _p_str(120), "amount": _p_num(0, None)}), 30),
    },
    "agent_roster": {
        "agents": _p_list(
            _p_obj(
                {
                    "role": _p_str(80),
                    "department": _p_str(80, required=False, nullable=True),
                    "status": _p_enum(A2UI_AGENT_STATUSES),
                    "task_count": _p_int(0, None, required=False),
                    "model": _p_str(120, required=False, nullable=True),
                }
            ),
            50,
        ),
    },
    "callout": {
        "tone": _p_enum(A2UI_TONES),
        "title": _p_str(200, required=False, nullable=True),
        "text": _p_str(2000, multiline=True),
    },
    "link_list": {
        "links": _p_list(_p_obj({"label": _p_str(200), "url": _p_url()}), 30),
    },
}

ALLOWED_A2UI_COMPONENTS: FrozenSet[str] = frozenset(A2UI_COMPONENT_SCHEMAS)


def _a2ui_has_bad_control_chars(value: str, multiline: bool) -> bool:
    allowed = {"\n", "\t", "\r"} if multiline else {"\t"}
    return any((ord(ch) < 32 or ord(ch) == 127) and ch not in allowed for ch in value)


def validate_a2ui_url(url: Any) -> Tuple[bool, Optional[str]]:
    """Allow only absolute http(s) URLs with a host; rejects javascript:/data:/file: etc."""
    if not isinstance(url, str) or not url:
        return False, "URL must be a non-empty string"
    if len(url) > 2048:
        return False, "URL exceeds 2048 characters"
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in url):
        return False, "URL must not contain whitespace or control characters"
    try:
        parsed = urlparse(url)
        hostname = parsed.hostname
        has_credentials = bool(parsed.username or parsed.password)
    except ValueError:
        return False, "URL could not be parsed"
    if parsed.scheme.lower() not in A2UI_LINK_URL_SCHEMES:
        return False, f"URL scheme '{parsed.scheme}' is not allowed (http/https only)"
    if not hostname:
        return False, "URL must include a host"
    if has_credentials:
        return False, "URL must not embed credentials"
    return True, None


def _validate_a2ui_value(value: Any, spec: A2UIProp, path: str) -> Optional[str]:
    if value is None:
        return None if spec.nullable else f"{path}: must not be null"
    kind = spec.kind
    if kind == "str":
        if not isinstance(value, str):
            return f"{path}: expected string"
        if len(value) > spec.max_len:
            return f"{path}: exceeds {spec.max_len} characters"
        if _a2ui_has_bad_control_chars(value, spec.multiline):
            return f"{path}: contains control characters"
        return None
    if kind in ("int", "num"):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return f"{path}: expected {'integer' if kind == 'int' else 'number'}"
        if kind == "int" and not isinstance(value, int):
            return f"{path}: expected integer"
        if value != value or value in (float("inf"), float("-inf")):
            return f"{path}: must be finite"
        if spec.min_value is not None and value < spec.min_value:
            return f"{path}: must be >= {spec.min_value}"
        if spec.max_value is not None and value > spec.max_value:
            return f"{path}: must be <= {spec.max_value}"
        return None
    if kind == "bool":
        return None if isinstance(value, bool) else f"{path}: expected boolean"
    if kind == "enum":
        if not isinstance(value, str) or value not in spec.choices:
            return f"{path}: must be one of {sorted(spec.choices)}"
        return None
    if kind == "url":
        ok, reason = validate_a2ui_url(value)
        return None if ok else f"{path}: {reason}"
    if kind == "list":
        if not isinstance(value, list):
            return f"{path}: expected list"
        if len(value) > spec.max_items:
            return f"{path}: exceeds {spec.max_items} items"
        if spec.item is None:
            return f"{path}: list schema has no item spec"
        for idx, item in enumerate(value):
            err = _validate_a2ui_value(item, spec.item, f"{path}[{idx}]")
            if err:
                return err
        return None
    if kind == "obj":
        if not isinstance(value, dict):
            return f"{path}: expected object"
        return _validate_a2ui_props(value, spec.fields or {}, path)
    return f"{path}: unsupported schema kind '{kind}'"


def _validate_a2ui_props(obj: Dict[str, Any], schema: Dict[str, A2UIProp], path: str) -> Optional[str]:
    unknown = sorted(str(k) for k in obj if k not in schema)
    if unknown:
        return f"{path}: unknown prop(s) {unknown}"
    for name, spec in schema.items():
        if name not in obj:
            if spec.required:
                return f"{path}.{name}: is required"
            continue
        err = _validate_a2ui_value(obj[name], spec, f"{path}.{name}")
        if err:
            return err
    return None


def validate_a2ui_component(component: Any) -> Tuple[bool, Optional[str]]:
    """Validate one A2UI component against the allowlist and its closed prop schema."""
    if not isinstance(component, dict):
        return False, "component must be an object"
    ctype = component.get("type")
    if not isinstance(ctype, str) or ctype not in A2UI_COMPONENT_SCHEMAS:
        return False, f"component type {ctype!r} is not allowed"
    props = {k: v for k, v in component.items() if k != "type"}
    err = _validate_a2ui_props(props, A2UI_COMPONENT_SCHEMAS[ctype], ctype)
    return (err is None), err


def validate_a2ui_surface(surface: Any) -> Tuple[bool, Optional[str]]:
    """Validate an A2UI surface envelope and every component it contains."""
    if not isinstance(surface, dict):
        return False, "surface must be an object"
    allowed_keys = {"surface_id", "protocol", "title", "components"}
    unknown = sorted(str(k) for k in surface if k not in allowed_keys)
    if unknown:
        return False, f"surface: unknown key(s) {unknown}"
    if surface.get("protocol") != "a2ui/v1":
        return False, "surface: protocol must be 'a2ui/v1'"
    for key in ("surface_id", "title"):
        err = _validate_a2ui_value(surface.get(key), _p_str(200), f"surface.{key}")
        if err:
            return False, err
    components = surface.get("components")
    if not isinstance(components, list) or len(components) > 50:
        return False, "surface.components must be a list of at most 50 components"
    for idx, comp in enumerate(components):
        ok, reason = validate_a2ui_component(comp)
        if not ok:
            return False, f"components[{idx}]: {reason}"
    return True, None


def _finalize_a2ui_surface(surface: Dict[str, Any]) -> Dict[str, Any]:
    """Drop (and log) any component that fails validation so emitted surfaces are schema-safe."""
    surface["title"] = _a2ui_text(surface.get("title"), 200)
    surface["surface_id"] = _a2ui_text(surface.get("surface_id"), 200)
    safe_components: List[Dict[str, Any]] = []
    for comp in surface.get("components", []):
        ok, reason = validate_a2ui_component(comp)
        if ok:
            safe_components.append(comp)
        else:
            logger.warning("Dropping invalid A2UI component in %s: %s", surface.get("surface_id"), reason)
    surface["components"] = safe_components[:50]
    return surface


def _a2ui_text(value: Any, max_len: int, *, multiline: bool = False) -> str:
    """Coerce run data into a schema-safe string (strip control chars, clamp length)."""
    text = "" if value is None else str(value)
    allowed = {"\n", "\t"} if multiline else {"\t"}
    text = "".join(ch for ch in text if ch in allowed or not (ord(ch) < 32 or ord(ch) == 127))
    if len(text) > max_len:
        text = text[: max_len - 1] + "…"
    return text


def _a2ui_opt_text(value: Any, max_len: int, *, multiline: bool = False) -> Optional[str]:
    return None if value is None or value == "" else _a2ui_text(value, max_len, multiline=multiline)


def _a2ui_amount(value: Any) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return 0.0
    if num != num or num in (float("inf"), float("-inf")) or num < 0:
        return 0.0
    return num


def _derive_agent_status(statuses: List[str]) -> str:
    if "running" in statuses:
        return "active"
    if "failed" in statuses:
        return "failed"
    if "blocked" in statuses:
        return "blocked"
    if statuses and all(s == "completed" for s in statuses):
        return "completed"
    return "idle"


def _build_a2ui_activity_components(
    run_dict: Dict[str, Any], tasks: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """Agent activity components derived strictly from data present in the run snapshot."""
    components: List[Dict[str, Any]] = []
    cost_summary = run_dict.get("cost_summary") or {}
    delegations = [d for d in (run_dict.get("delegations") or []) if isinstance(d, dict)]

    # Run overview (objective + key facts that are actually present)
    if run_dict.get("objective"):
        components.append(
            {
                "type": "text_block",
                "format": "plain",
                "text": _a2ui_text(run_dict["objective"], 4000, multiline=True),
            }
        )
    overview: List[Dict[str, str]] = []
    duration_ms = run_dict.get("duration_ms")
    for key, value in (
        ("Status", run_dict.get("status")),
        ("Risk Level", run_dict.get("risk_level")),
        ("Waves", len(run_dict.get("waves") or []) or None),
        ("Duration", f"{int(duration_ms)} ms" if isinstance(duration_ms, (int, float)) and duration_ms else None),
        ("Plan", run_dict.get("plan_id")),
    ):
        if value not in (None, ""):
            overview.append({"key": key, "value": _a2ui_text(value, 500)})
    if overview:
        components.append({"type": "key_value_list", "items": overview})

    # Alerts
    statuses = [str(t.get("status") or "pending") for t in tasks]
    statuses = [s if s in A2UI_TASK_STATUSES else "pending" for s in statuses]
    failed = statuses.count("failed")
    blocked = statuses.count("blocked")
    if failed or blocked:
        parts = []
        if failed:
            parts.append(f"{failed} task(s) failed")
        if blocked:
            parts.append(f"{blocked} task(s) blocked")
        components.append(
            {"type": "callout", "tone": "error", "title": "Execution issues", "text": ", ".join(parts) + "."}
        )
    risk_level = str(run_dict.get("risk_level") or "").lower()
    if risk_level in ("high", "critical") and run_dict.get("risk_notes"):
        components.append(
            {
                "type": "callout",
                "tone": "warning",
                "title": f"{risk_level.capitalize()} risk",
                "text": _a2ui_text(run_dict.get("risk_notes"), 2000, multiline=True),
            }
        )

    # Progress
    completed = statuses.count("completed")
    components.append(
        {
            "type": "progress_bar",
            "label": "Tasks completed",
            "value": completed,
            "max": len(tasks),
            "tone": "error" if failed else ("success" if completed == len(tasks) else "info"),
        }
    )

    # Agent roster (one entry per role, aggregated over that role's tasks)
    roster: Dict[str, Dict[str, Any]] = {}
    for task, status in zip(tasks, statuses):
        role = _a2ui_text(task.get("role") or "agent", 80)
        entry = roster.setdefault(role, {"department": task.get("department"), "statuses": [], "model": None})
        entry["statuses"].append(status)
        if task.get("model_id"):
            entry["model"] = task.get("model_id")
    components.append(
        {
            "type": "agent_roster",
            "agents": [
                {
                    "role": role,
                    "department": _a2ui_opt_text(entry["department"], 80),
                    "status": _derive_agent_status(entry["statuses"]),
                    "task_count": len(entry["statuses"]),
                    "model": _a2ui_opt_text(entry["model"], 120),
                }
                for role, entry in list(roster.items())[:50]
            ],
        }
    )

    # Task board
    board: List[Dict[str, Any]] = []
    for idx, (task, status) in enumerate(zip(tasks, statuses)):
        wave = task.get("wave_index")
        detail = _a2ui_opt_text(task.get("error"), 500) or (
            f"Wave {wave}" if isinstance(wave, int) and not isinstance(wave, bool) else None
        )
        board.append(
            {
                "id": _a2ui_text(task.get("id") or f"task_{idx}", 120),
                "title": _a2ui_text(task.get("title") or task.get("id") or "Task", 200),
                "status": status,
                "owner": _a2ui_opt_text(task.get("role"), 80),
                "detail": detail,
            }
        )
    components.append({"type": "status_list", "items": board[:100]})

    # Activity timeline from task start/finish timestamps and delegation records
    events: List[Dict[str, Any]] = []
    for task, status in zip(tasks, statuses):
        title = _a2ui_text(task.get("title") or task.get("id") or "Task", 200)
        role = _a2ui_opt_text(task.get("role"), 80)
        if task.get("started_at"):
            events.append(
                {
                    "timestamp": _a2ui_text(task["started_at"], 64),
                    "actor": role,
                    "label": f"Started: {title}",
                    "status": "running",
                }
            )
        if task.get("finished_at"):
            events.append(
                {
                    "timestamp": _a2ui_text(task["finished_at"], 64),
                    "actor": role,
                    "label": f"Finished: {title}",
                    "status": status,
                }
            )
    for d in delegations:
        if not d.get("created_at"):
            continue
        status = str(d.get("status") or "info")
        question = _a2ui_text(d.get("question") or "", 240)
        label = f"Delegated to {_a2ui_text(d.get('to_role') or 'agent', 40)}" + (f": {question}" if question else "")
        events.append(
            {
                "timestamp": _a2ui_text(d["created_at"], 64),
                "actor": _a2ui_opt_text(d.get("from_role"), 80),
                "label": label,
                "status": status if status in A2UI_TIMELINE_STATUSES else "info",
            }
        )
    if events:
        events.sort(key=lambda e: e["timestamp"])
        components.append({"type": "timeline", "events": events[-50:]})

    # Cost breakdown by role (per-task cost_usd plus the budget guard summary)
    role_costs: Dict[str, float] = {}
    for task in tasks:
        label = _a2ui_text(task.get("role") or "agent", 120)
        role_costs[label] = role_costs.get(label, 0.0) + _a2ui_amount(task.get("cost_usd"))
    total = _a2ui_amount(cost_summary.get("spent_usd", sum(role_costs.values())))
    budget = cost_summary.get("max_budget_usd")
    if total > 0 or any(v > 0 for v in role_costs.values()):
        components.append(
            {
                "type": "cost_breakdown",
                "currency": "USD",
                "total": round(total, 6),
                "budget": round(_a2ui_amount(budget), 6) if budget is not None else None,
                "items": [
                    {"label": label, "amount": round(amount, 6)}
                    for label, amount in sorted(role_costs.items(), key=lambda kv: -kv[1])
                    if amount > 0
                ][:30],
            }
        )
    return components


def build_a2ui_surfaces_for_run(run_dict: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Synthesize declarative A2UI surfaces from a KernelRun snapshot."""
    surfaces: List[Dict[str, Any]] = []
    metrics = run_dict.get("metrics") or {}
    gates = run_dict.get("approval_gates") or []
    conflicts = run_dict.get("conflicts") or []
    evaluations = run_dict.get("evaluations") or []
    repairs = run_dict.get("repair_cycles") or []

    # 1. Pending Governance Approval Surface (interactive A2UI card)
    pending_gates = [g for g in gates if g.get("status") == "pending"]
    for gate in pending_gates:
        surfaces.append(
            {
                "surface_id": f"a2ui_gate_{gate.get('gate_id')}",
                "protocol": "a2ui/v1",
                "title": f"Approval Required: {gate.get('gate_name')}",
                "components": [
                    {
                        "type": "approval_card",
                        "gate_id": gate.get("gate_id"),
                        "gate_name": gate.get("gate_name"),
                        "reason": _a2ui_opt_text(gate.get("reason"), 1000, multiline=True),
                        "wave_index": gate.get("wave_index"),
                        "risk_level": run_dict.get("risk_level", "medium"),
                        "actions": ["approve", "reject"],
                    }
                ],
            }
        )

    # 2. Execution & Quality Summary Surface
    summary_components: List[Dict[str, Any]] = [
        {
            "type": "metric_row",
            "items": [
                {"label": "Tasks Completed", "value": f"{metrics.get('completed_tasks', 0)}/{metrics.get('total_tasks', 0)}"},
                {"label": "Blackboard Artifacts", "value": str(metrics.get("artifact_count", 0))},
                {"label": "Repair Cycles", "value": str(len(repairs))},
                {"label": "Avg Quality", "value": f"{int(round(float(metrics.get('avg_quality_score', 0)) * 100))}%"},
                {"label": "Estimated Cost", "value": f"${float(metrics.get('total_cost_usd', 0.0)):.4f}"},
            ],
        }
    ]
    if conflicts:
        summary_components.append(
            {
                "type": "conflict_list",
                "items": [
                    {
                        "file_path": c.get("file_path"),
                        "wave_index": c.get("wave_index"),
                        "roles": c.get("roles", []),
                        "status": c.get("status", "detected"),
                    }
                    for c in conflicts
                ],
            }
        )
    if evaluations:
        summary_components.append(
            {
                "type": "eval_table",
                "rows": [
                    {
                        "role": ev.get("producer_role"),
                        "artifact_type": ev.get("artifact_type"),
                        "score": ev.get("overall_score"),
                        "passed": ev.get("passed"),
                    }
                    for ev in evaluations[-8:]
                ],
            }
        )

    surfaces.append(
        {
            "surface_id": f"a2ui_summary_{run_dict.get('id', 'run')}",
            "protocol": "a2ui/v1",
            "title": "Run Execution & Quality Surface",
            "components": summary_components,
        }
    )

    # 3. Agent Activity Surface (roster, task board, timeline, costs) -- only when tasks exist
    tasks = [t for t in (run_dict.get("tasks") or []) if isinstance(t, dict)]
    if tasks:
        surfaces.append(
            {
                "surface_id": f"a2ui_activity_{run_dict.get('id', 'run')}",
                "protocol": "a2ui/v1",
                "title": "Agent Activity Surface",
                "components": _build_a2ui_activity_components(run_dict, tasks),
            }
        )
    return [_finalize_a2ui_surface(surface) for surface in surfaces]


# --------------------------------------------------------------------------- #
# 4. P1 AI SDK UI Stream Protocol v1 Adapter (x-vercel-ai-ui-message-stream)
# --------------------------------------------------------------------------- #


def agui_event_to_ai_sdk_chunks(event: AGUIEvent) -> List[str]:
    """Translate an AGUIEvent into AI SDK UI Stream Protocol v1 SSE data frames."""
    chunks: List[str] = []
    part_id = f"ev_{event.fallback_id}" if event.fallback_id else f"ev_{event.event_id}"

    def _frame(obj: Dict[str, Any]) -> str:
        return f"data: {json.dumps(obj, default=str)}\n\n"

    if event.agui_type == "HEARTBEAT":
        return chunks

    if event.kernel_event == "kernel_run_started":
        chunks.append(_frame({"type": "start", "messageId": f"msg_{event.run_id}"}))
        chunks.append(
            _frame(
                {
                    "type": "data-kernel-state",
                    "id": part_id,
                    "data": {
                        "event_id": event.event_id,
                        "kernel_event": event.kernel_event,
                        "payload": event.payload,
                    },
                }
            )
        )
    elif event.kernel_event == "kernel_wave_started":
        chunks.append(_frame({"type": "start-step"}))
        chunks.append(
            _frame(
                {
                    "type": "data-kernel-state",
                    "id": part_id,
                    "data": {
                        "event_id": event.event_id,
                        "kernel_event": event.kernel_event,
                        "payload": event.payload,
                    },
                }
            )
        )
    elif event.kernel_event == "kernel_delegation":
        chunks.append(
            _frame(
                {
                    "type": "tool-output-available",
                    "toolCallId": str(
                        event.payload.get("delegation_id") or f"del_{event.event_id}"
                    ),
                    "output": event.payload,
                }
            )
        )
    elif event.kernel_event == "kernel_run_completed":
        chunks.append(_frame({"type": "finish-step"}))
        chunks.append(
            _frame(
                {
                    "type": "data-kernel-state",
                    "id": part_id,
                    "data": {
                        "event_id": event.event_id,
                        "kernel_event": event.kernel_event,
                        "status": event.payload.get("status", "completed"),
                    },
                }
            )
        )
        chunks.append(_frame({"type": "finish"}))
        chunks.append("data: [DONE]\n\n")
    else:
        chunks.append(
            _frame(
                {
                    "type": "data-kernel-state",
                    "id": part_id,
                    "data": {
                        "event_id": event.event_id,
                        "agui_type": event.agui_type,
                        "kernel_event": event.kernel_event,
                        "payload": event.payload,
                    },
                }
            )
        )
    return chunks


_agui_broker: Optional[AGUIStreamBroker] = None
_mcp_gateway: Optional[MCPGateway] = None


def get_agui_broker() -> AGUIStreamBroker:
    global _agui_broker
    if _agui_broker is None:
        _agui_broker = AGUIStreamBroker()
    return _agui_broker


def get_mcp_gateway() -> MCPGateway:
    global _mcp_gateway
    if _mcp_gateway is None:
        _mcp_gateway = MCPGateway()
    return _mcp_gateway
