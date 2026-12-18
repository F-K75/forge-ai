"""Manual multi-worker integration check: two real backend workers, real Mongo + Redis.

Not a pytest module (pytest only collects ``tests/``); run it by hand. It
verifies, against a real MongoDB and Redis shared by TWO uvicorn worker
processes, the features whose unit tests run on in-memory fakes:

1. durable kernel gates   -- decide on the other worker, crash + resume, races, reject
2. cross-worker AG-UI     -- stream on B while the run executes on A; Redis outage
3. OS session streams     -- stream on B, turn posted on A; Last-Event-ID resume
4. unique indexes         -- duplicate billing webhooks grant once; duplicate
                             ``client_turn_id`` creates one OS session

Prerequisites (see docs/os/MULTIWORKER_VERIFICATION.md):
  * a throwaway mongod reachable at ``MW_MONGODB_URL`` (default
    ``mongodb://127.0.0.1:27027/forge_mw``; the app always uses database ``forge``),
  * ``redis-server`` on PATH. The script starts (and later stops) its own
    Redis on ``MW_REDIS_PORT`` (default 6390) with persistence off, because
    check 2 stops and restarts it.

Run from ``backend/``::

    python scripts/integration/multiworker_check.py            # all checks
    python scripts/integration/multiworker_check.py --only 1,4 # a subset

The workers serve ``scripts.integration.deterministic_app:app`` (the real app
with a deterministic kernel task executor, so no LLM keys are needed) on
ports ``MW_PORT_A``/``MW_PORT_B`` (8101/8102). Worker logs go to
``MW_LOG_DIR`` (default: a temp dir). Exit status is non-zero if any check
fails. Everything the script starts is stopped on exit.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import hmac
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import traceback
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import httpx

BACKEND = Path(__file__).resolve().parents[2]
MONGO_URL = os.environ.get("MW_MONGODB_URL", "mongodb://127.0.0.1:27027/forge_mw")
REDIS_PORT = int(os.environ.get("MW_REDIS_PORT", "6390"))
PORT_A = int(os.environ.get("MW_PORT_A", "8101"))
PORT_B = int(os.environ.get("MW_PORT_B", "8102"))
LOG_DIR = Path(os.environ.get("MW_LOG_DIR") or tempfile.mkdtemp(prefix="forge-mw-"))
WEBHOOK_SECRET = "whsec_mw_check"
LEASE_SECONDS = 15.0  # core.agent_kernel.EXECUTOR_LEASE_SECONDS
STANDARD_CREDITS: Optional[int] = None  # filled from core.billing at runtime

WORKER_ENV = {
    "MONGODB_URL": MONGO_URL,
    "REDIS_URL": f"redis://127.0.0.1:{REDIS_PORT}",
    "JWT_SECRET": "mw-check-jwt-secret-0123456789abcdef0123456789",
    "FIELD_ENCRYPTION_KEY": "6d" * 32,
    "APP_ENV": "development",
    "CORS_ORIGINS": "http://localhost:5173",
    "CASHFREE_WEBHOOK_SECRET": WEBHOOK_SECRET,
    "CASHFREE_STANDARD_MONTHLY_PLAN_ID": "plan_cf_std",
    "CASHFREE_PRO_MONTHLY_PLAN_ID": "plan_cf_pro",
    "MW_TASK_DELAY": os.environ.get("MW_TASK_DELAY", "0.4"),
    # No LLM provider keys on purpose.
    "OPENAI_API_KEY": "",
    "ANTHROPIC_API_KEY": "",
    "GEMINI_API_KEY": "",
}


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


class CheckFailed(AssertionError):
    pass


def expect(cond: Any, msg: str) -> None:
    if not cond:
        raise CheckFailed(msg)


# --------------------------------------------------------------------------- #
# Processes
# --------------------------------------------------------------------------- #


def _env() -> Dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")}
    env.update(WORKER_ENV)
    return env


class Redis:
    def start(self) -> None:
        subprocess.run(
            ["redis-server", "--port", str(REDIS_PORT), "--bind", "127.0.0.1", "--daemonize", "yes",
             "--save", "", "--appendonly", "no", "--dir", str(LOG_DIR),
             "--logfile", str(LOG_DIR / "redis.log")],
            check=True,
        )
        for _ in range(50):
            if self.ping():
                return
            time.sleep(0.1)
        raise RuntimeError("redis-server did not start")

    def stop(self) -> None:
        subprocess.run(["redis-cli", "-p", str(REDIS_PORT), "shutdown", "nosave"],
                       capture_output=True, check=False)
        for _ in range(50):
            if not self.ping():
                return
            time.sleep(0.1)

    def ping(self) -> bool:
        r = subprocess.run(["redis-cli", "-p", str(REDIS_PORT), "ping"], capture_output=True, text=True)
        return r.stdout.strip() == "PONG"


class Worker:
    def __init__(self, name: str, port: int):
        self.name, self.port = name, port
        self.url = f"http://127.0.0.1:{port}"
        self.proc: Optional[subprocess.Popen] = None
        self.generation = 0

    def start(self) -> None:
        self.generation += 1
        logf = open(LOG_DIR / f"worker-{self.name}-{self.generation}.log", "wb")
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "scripts.integration.deterministic_app:app",
             "--host", "127.0.0.1", "--port", str(self.port), "--log-level", "warning"],
            cwd=str(BACKEND), env=_env(), stdout=logf, stderr=subprocess.STDOUT,
        )
        deadline = time.time() + 60
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"worker {self.name} exited; see {logf.name}")
            try:
                if httpx.get(self.url + "/health", timeout=1).status_code == 200:
                    return
            except httpx.HTTPError:
                pass
            time.sleep(0.3)
        raise RuntimeError(f"worker {self.name} did not become healthy")

    def kill(self) -> None:
        """SIGKILL: a crash, no shutdown hooks."""
        if self.proc and self.proc.poll() is None:
            self.proc.send_signal(signal.SIGKILL)
            self.proc.wait(10)

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(15)
            except subprocess.TimeoutExpired:
                self.proc.kill()


def run_migrations() -> None:
    code = (
        "import asyncio\n"
        "from core.database import get_db\n"
        "from core.migrations import run_migrations\n"
        "from core.os.indexes import ensure_os_indexes\n"
        "async def m():\n"
        "    db = await get_db()\n"
        "    await run_migrations(db)\n"
        "    print('os indexes:', len(await ensure_os_indexes(db)))\n"
        "asyncio.run(m())\n"
    )
    subprocess.run([sys.executable, "-c", code], cwd=str(BACKEND), env=_env(), check=True)


# --------------------------------------------------------------------------- #
# HTTP helpers
# --------------------------------------------------------------------------- #


class Api:
    """One authenticated user; the cookie jar is shared by both workers."""

    def __init__(self) -> None:
        self.http = httpx.AsyncClient(timeout=30)
        self.user_id = ""

    async def register(self, base: str) -> None:
        email = f"mw-{uuid.uuid4().hex[:10]}@example.com"
        ephemeral_pw = f"MwCheck-{uuid.uuid4().hex[:12]}!1A"
        r = await self.http.post(
            f"{base}/v1/auth/register",
            json={"email": email, "name": "MW Check", "password": ephemeral_pw},
        )
        expect(r.status_code in (200, 201), f"register: {r.status_code} {r.text[:300]}")
        me = await self.http.get(f"{base}/v1/auth/me")
        expect(me.status_code == 200, f"/auth/me: {me.status_code} {me.text[:200]}")
        self.user_id = me.json().get("id") or me.json().get("user", {}).get("id")

    async def csrf(self, base: str) -> str:
        r = await self.http.get(f"{base}/v1/auth/csrf-token")
        expect(r.status_code == 200, f"csrf: {r.status_code} {r.text[:200]}")
        return r.json()["csrf_token"]

    async def post(self, base: str, path: str, body: Any = None) -> httpx.Response:
        # The server keeps ONE CSRF token per session (fetching a new one
        # replaces it), so reuse it -- concurrent requests must share it.
        for attempt in range(2):
            if not getattr(self, "_csrf", None) or attempt:
                self._csrf = await self.csrf(base)
            r = await self.http.post(f"{base}{path}", json=body if body is not None else {},
                                     headers={"X-CSRF-Token": self._csrf})
            if not (r.status_code == 403 and "CSRF" in r.text):
                return r
        return r

    async def get(self, base: str, path: str) -> httpx.Response:
        return await self.http.get(f"{base}{path}")


async def sse_collect(
    http: httpx.AsyncClient, url: str, *, headers: Optional[Dict[str, str]] = None,
    until: Callable[[Dict[str, Any]], bool], timeout: float = 60.0,
    started: Optional[asyncio.Event] = None, stop: Optional[asyncio.Event] = None,
) -> List[Dict[str, Any]]:
    """Read SSE frames into ``{"id", "event", "data"}`` dicts until ``until(frame)`` or ``stop``."""
    frames: List[Dict[str, Any]] = []

    async def _read() -> None:
        async with http.stream("GET", url, headers=headers or {}, timeout=httpx.Timeout(timeout, read=timeout)) as resp:
            if resp.status_code != 200:
                raise CheckFailed(f"stream {url}: {resp.status_code} {(await resp.aread())[:200]!r}")
            if started:
                started.set()
            buf = ""
            async for text in resp.aiter_text():
                if stop is not None and stop.is_set():
                    return
                buf += text.replace("\r\n", "\n")
                while "\n\n" in buf:
                    block, buf = buf.split("\n\n", 1)
                    cur: Dict[str, Any] = {}
                    for line in block.split("\n"):
                        key, _, value = line.partition(":")
                        cur[key] = value[1:] if value.startswith(" ") else value
                    if "data" not in cur:
                        continue
                    cur["data"] = json.loads(cur["data"])
                    frames.append(cur)
                    if until(cur):
                        return

    try:
        await asyncio.wait_for(_read(), timeout)
    except asyncio.TimeoutError:
        pass
    return frames


async def wait_for(fn: Callable[[], Any], what: str, timeout: float = 30.0, interval: float = 0.3) -> Any:
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = await fn()
        if last:
            return last
        await asyncio.sleep(interval)
    raise CheckFailed(f"timed out waiting for {what} (last={str(last)[:300]})")


# --------------------------------------------------------------------------- #
# The checks
# --------------------------------------------------------------------------- #


class Ctx:
    def __init__(self, api: Api, a: Worker, b: Worker, redis: Redis, project_id: str):
        self.api, self.a, self.b, self.redis, self.project_id = api, a, b, redis, project_id

    def kpath(self, suffix: str = "") -> str:
        return f"/v1/projects/{self.project_id}/kernel{suffix}"

    async def start_run(self, worker: Worker, *, gate: bool = True, chain: int = 2) -> Dict[str, Any]:
        tasks = [{"id": f"t_eng{i}", "title": f"Build part {i}", "role": "backend_engineer",
                  "department": "engineering", "description": "Implement it.",
                  "depends_on": [f"t_eng{i - 1}"] if i else []} for i in range(chain - 1)]
        tasks.append({"id": "t_rel", "title": "Deploy release", "role": "release_manager",
                      "department": "delivery", "description": "Deploy it.",
                      "depends_on": [tasks[-1]["id"]] if tasks else []})
        r = await self.api.post(worker.url, self.kpath("/runs"), {
            "objective": "Multi-worker verification run", "tasks": tasks,
            "require_delivery_approval": gate, "approval_timeout_seconds": 900,
            "isolate_worktrees": False, "max_retries": 0, "max_repair_rounds": 0,
        })
        expect(r.status_code == 200, f"start run: {r.status_code} {r.text[:300]}")
        return r.json()

    async def run_doc(self, worker: Worker, run_id: str) -> Dict[str, Any]:
        r = await self.api.get(worker.url, self.kpath(f"/runs/{run_id}"))
        expect(r.status_code == 200, f"get run: {r.status_code} {r.text[:200]}")
        return r.json()

    async def wait_gate(self, worker: Worker, run_id: str) -> Dict[str, Any]:
        async def _pending():
            doc = await self.run_doc(worker, run_id)
            gates = doc.get("approval_gates") or []
            if doc.get("status") == "waiting_approval" and gates and gates[-1].get("status") == "pending":
                return doc
            return None
        return await wait_for(_pending, f"gate on {run_id}", timeout=30)

    async def wait_terminal(self, worker: Worker, run_id: str, timeout: float = 30) -> Dict[str, Any]:
        async def _done():
            doc = await self.run_doc(worker, run_id)
            return doc if doc.get("status") in ("completed", "partial_failure", "failed", "cancelled") else None
        return await wait_for(_done, f"run {run_id} to finish", timeout=timeout)

    async def decide(self, worker: Worker, run_id: str, gate_id: str, action: str) -> httpx.Response:
        return await self.api.post(worker.url, self.kpath(f"/runs/{run_id}/gates/{gate_id}/{action}"), {"note": f"mw {action}"})


def _task(doc: Dict[str, Any], tid: str) -> Dict[str, Any]:
    return next(t for t in doc["tasks"] if t["id"] == tid)


async def check_gates(c: Ctx) -> List[str]:
    notes: List[str] = []

    # 1a. run on A, decided on B while A's executor is parked and alive.
    run = await c.start_run(c.a)
    doc = await c.wait_gate(c.b, run["id"])
    gate_id = doc["approval_gates"][-1]["gate_id"]
    r = await c.decide(c.b, run["id"], gate_id, "approve")
    expect(r.status_code == 200, f"approve on B: {r.status_code} {r.text[:300]}")
    expect(r.json().get("resumption") == "live_elsewhere", f"approve on B resumption: {r.json()}")
    done = await c.wait_terminal(c.b, run["id"])
    expect(done["status"] == "completed", f"1a run status {done['status']}")
    expect(_task(done, "t_rel")["status"] == "completed", "1a t_rel not completed")
    notes.append("1a decide-on-B with live executor on A: run completed (resumption=live_elsewhere)")

    # 1b. crash A at the gate, restart it, approve on B -> B resumes from saved state.
    run = await c.start_run(c.a)
    doc = await c.wait_gate(c.b, run["id"])
    gate_id = doc["approval_gates"][-1]["gate_id"]
    before = _task(doc, "t_eng0")
    c.a.kill()
    c.a.start()
    log(f"  A crashed + restarted; waiting {LEASE_SECONDS:.0f}s for the dead executor's lease to lapse")
    await asyncio.sleep(LEASE_SECONDS + 1)
    doc = await c.run_doc(c.b, run["id"])
    expect(doc["status"] == "waiting_approval", f"1b after crash status {doc['status']}")
    r = await c.decide(c.b, run["id"], gate_id, "approve")
    expect(r.status_code == 200, f"1b approve on B: {r.status_code} {r.text[:300]}")
    expect(r.json().get("resumption") == "resumed", f"1b resumption: {r.json()}")
    done = await c.wait_terminal(c.b, run["id"])
    expect(done["status"] == "completed", f"1b run status {done['status']}")
    after = _task(done, "t_eng0")
    expect(after.get("finished_at") == before.get("finished_at"), "1b completed wave was re-executed")
    expect(_task(done, "t_rel")["status"] == "completed", "1b t_rel not completed")
    notes.append("1b crash A at gate, restart, approve on B: resumed on B from the gated wave, wave 0 not re-run")

    # 1c. concurrent decisions on A and B.
    for actions in (("approve", "approve"), ("approve", "reject")):
        run = await c.start_run(c.a)
        doc = await c.wait_gate(c.b, run["id"])
        gate_id = doc["approval_gates"][-1]["gate_id"]
        ra, rb = await asyncio.gather(c.decide(c.a, run["id"], gate_id, actions[0]),
                                      c.decide(c.b, run["id"], gate_id, actions[1]))
        bodies = [(x.status_code, x.json()) for x in (ra, rb)]
        winners = [b for s, b in bodies if s == 200 and b.get("idempotent") is False]
        expect(len(winners) == 1, f"1c {actions}: expected exactly one winner, got {bodies}")
        losers = [(s, b) for s, b in bodies if not (s == 200 and b.get("idempotent") is False)]
        if actions[0] == actions[1]:
            expect(losers[0][0] == 200 and losers[0][1].get("idempotent") is True, f"1c loser {losers}")
        else:
            expect(losers[0][0] == 409, f"1c loser should be 409: {losers}")
        won = winners[0]["gate"]["status"]
        done = await c.wait_terminal(c.b, run["id"])
        expect(done["approval_gates"][-1]["status"] == won, f"1c persisted gate {done['approval_gates'][-1]} vs {won}")
        expect(done["status"] == ("completed" if won == "approved" else "partial_failure"),
               f"1c run status {done['status']} for {won}")
        notes.append(f"1c concurrent {actions[0]}@A + {actions[1]}@B: exactly one winner ({won}), run consistent")

    # 1d. reject on B while A executes -> persisted halt.
    run = await c.start_run(c.a)
    doc = await c.wait_gate(c.b, run["id"])
    gate_id = doc["approval_gates"][-1]["gate_id"]
    r = await c.decide(c.b, run["id"], gate_id, "reject")
    expect(r.status_code == 200, f"1d reject: {r.status_code} {r.text[:300]}")
    done = await c.wait_terminal(c.a, run["id"])
    expect(done["status"] == "partial_failure", f"1d status {done['status']}")
    expect(_task(done, "t_rel")["status"] == "blocked", f"1d t_rel {_task(done, 't_rel')['status']}")
    expect(done["approval_gates"][-1]["status"] == "rejected", "1d gate not rejected")
    again = await c.decide(c.a, run["id"], gate_id, "approve")
    expect(again.status_code == 409, f"1d approve after reject: {again.status_code}")
    notes.append("1d reject on B (executor on A): run halted, t_rel blocked, rejection persisted; later approve -> 409")
    return notes


def _agui_key(frame: Dict[str, Any]) -> str:
    """Identity of one kernel event across workers: a remote copy keeps the origin's timestamp."""
    d = frame["data"]
    return json.dumps([d.get("kernel_event"), d.get("timestamp"), d.get("payload")], sort_keys=True, default=str)


def _is_ordered_subsequence(sub: List[str], full: List[str]) -> bool:
    it = iter(full)
    return all(any(x == y for y in it) for x in sub)


async def check_agui(c: Ctx) -> List[str]:
    notes: List[str] = []
    done_pred = lambda f: f["data"].get("kernel_event") == "kernel_run_completed"  # noqa: E731

    def stream_url(w: Worker, run_id: str) -> str:
        return f"{w.url}/v1/projects/{c.project_id}/protocols/agui/runs/{run_id}/stream"

    # 2a. run parked on A; B and A both subscribed; approve; compare.
    run = await c.start_run(c.a, chain=4)
    await c.wait_gate(c.b, run["id"])
    sa, sb = asyncio.Event(), asyncio.Event()
    ta = asyncio.create_task(sse_collect(c.api.http, stream_url(c.a, run["id"]), until=done_pred, started=sa))
    tb = asyncio.create_task(sse_collect(c.api.http, stream_url(c.b, run["id"]), until=done_pred, started=sb))
    await asyncio.wait_for(asyncio.gather(sa.wait(), sb.wait()), 10)
    await asyncio.sleep(1.0)  # let B's pub/sub listener subscribe
    gate_id = (await c.run_doc(c.b, run["id"]))["approval_gates"][-1]["gate_id"]
    r = await c.decide(c.b, run["id"], gate_id, "approve")
    expect(r.status_code == 200, f"2a approve {r.status_code}")
    fa, fb = await asyncio.gather(ta, tb)
    fb = [f for f in fb if f["data"].get("kernel_event") != "heartbeat"]
    fa = [f for f in fa if f["data"].get("kernel_event") != "heartbeat"]
    expect(fb and done_pred(fb[-1]), f"2a B never saw kernel_run_completed ({len(fb)} frames)")
    ids_b = [int(f["id"]) for f in fb]
    expect(ids_b == sorted(set(ids_b)), f"2a B event ids not strictly increasing: {ids_b}")
    keys_a, keys_b = [_agui_key(f) for f in fa], [_agui_key(f) for f in fb]
    expect(len(keys_b) == len(set(keys_b)), "2a duplicate events on B")
    expect(keys_b == keys_a[-len(keys_b):], f"2a B's events are not A's live suffix in order:\nA={keys_a}\nB={keys_b}")
    notes.append(f"2a stream on B, run on A: {len(fb)} live events, same order as A, ids monotonic, no duplicates")

    # 2b. Redis outage mid-run: both workers keep local delivery; B recovers after Redis returns.
    run = await c.start_run(c.a, gate=False, chain=24)
    sa, sb = asyncio.Event(), asyncio.Event()
    ta = asyncio.create_task(sse_collect(c.api.http, stream_url(c.a, run["id"]), until=done_pred, started=sa, timeout=90))
    tb = asyncio.create_task(sse_collect(c.api.http, stream_url(c.b, run["id"]), until=done_pred, started=sb, timeout=90))
    await asyncio.wait_for(asyncio.gather(sa.wait(), sb.wait()), 10)
    await asyncio.sleep(2.0)
    c.redis.stop()
    t_down = time.time()
    log("  Redis stopped")
    await asyncio.sleep(3.0)
    c.redis.start()
    t_up = time.time()
    log("  Redis restarted")
    fa, fb = await asyncio.gather(ta, tb)
    fa = [f for f in fa if f["data"].get("kernel_event") != "heartbeat"]
    fb = [f for f in fb if f["data"].get("kernel_event") != "heartbeat"]
    expect(fa and done_pred(fa[-1]), f"2b A lost local delivery during the outage ({len(fa)} frames)")
    ids_a = [int(f["id"]) for f in fa]
    expect(ids_a == list(range(ids_a[0], ids_a[0] + len(ids_a))), "2b A has gaps in its local event ids")
    expect(fb and done_pred(fb[-1]), f"2b B did not recover after Redis returned ({len(fb)} frames)")
    ids_b = [int(f["id"]) for f in fb]
    expect(ids_b == sorted(set(ids_b)), "2b B ids not monotonic")
    keys_a, keys_b = [_agui_key(f) for f in fa], [_agui_key(f) for f in fb]
    expect(len(keys_b) == len(set(keys_b)), "2b duplicate events on B")
    expect(_is_ordered_subsequence(keys_b, keys_a), "2b B's events are not an in-order subset of A's")
    missed = len(fa) - len(fb)
    notes.append(f"2b Redis down {t_up - t_down:.1f}s mid-run: A delivered all {len(fa)} events locally; "
                 f"B delivered {len(fb)} (missed {missed} during the outage), recovered and saw run completion")
    return notes


async def check_os_stream(c: Ctx) -> List[str]:
    notes: List[str] = []
    api = c.api
    terminal = lambda f: f.get("event") in ("turn.completed", "turn.failed", "turn.cancelled")  # noqa: E731

    r = await api.post(c.a.url, "/v1/os/sessions/new/turns", {"client_turn_id": f"ct_{uuid.uuid4().hex[:12]}", "prompt": "hello from A"})
    expect(r.status_code == 202, f"3 new turn: {r.status_code} {r.text[:300]}")
    session_id = r.json()["session_id"]
    first = await sse_collect(api.http, f"{c.b.url}/v1/os/sessions/{session_id}/stream?after_seq=0", until=terminal, timeout=30)
    expect(first and terminal(first[-1]), f"3 replay on B never reached the first turn's end: {[f.get('event') for f in first]}")
    last_seq = int(first[-1]["id"])

    # Live: stream open on B, then post the turn on A.
    started = asyncio.Event()
    tb = asyncio.create_task(sse_collect(api.http, f"{c.b.url}/v1/os/sessions/{session_id}/stream",
                                         headers={"Last-Event-ID": str(last_seq)}, until=terminal, started=started, timeout=30))
    await asyncio.wait_for(started.wait(), 10)
    await asyncio.sleep(0.5)
    r = await api.post(c.a.url, f"/v1/os/sessions/{session_id}/turns", {"client_turn_id": f"ct_{uuid.uuid4().hex[:12]}", "prompt": "second, posted on A"})
    expect(r.status_code == 202, f"3 turn 2: {r.status_code} {r.text[:300]}")
    turn2 = r.json()["turn_id"]
    live = await tb
    expect(live and terminal(live[-1]), f"3 live stream on B missed turn 2's end: {[f.get('event') for f in live]}")
    seqs = [int(f["id"]) for f in live]
    expect(seqs == sorted(set(seqs)) and seqs[0] > last_seq, f"3 live seqs {seqs} after {last_seq}")
    expect(all(f["data"].get("turn_id") in (turn2, None) for f in live), "3 events from another turn")
    notes.append(f"3a stream on B, turn posted on A: {len(live)} live events ({live[0]['event']} .. {live[-1]['event']}), seq ordered")

    # Resume: disconnected; a third turn runs; reconnect with Last-Event-ID.
    resume_from = seqs[-1]
    r = await api.post(c.a.url, f"/v1/os/sessions/{session_id}/turns", {"client_turn_id": f"ct_{uuid.uuid4().hex[:12]}", "prompt": "third, while disconnected"})
    expect(r.status_code == 202, f"3 turn 3: {r.status_code} {r.text[:300]}")
    resumed = await sse_collect(api.http, f"{c.b.url}/v1/os/sessions/{session_id}/stream",
                                headers={"Last-Event-ID": str(resume_from)}, until=terminal, timeout=30)
    rseqs = [int(f["id"]) for f in resumed]
    expect(resumed and terminal(resumed[-1]), f"3 resume never reached turn 3's end: {[f.get('event') for f in resumed]}")
    expect(rseqs[0] == resume_from + 1 and rseqs == list(range(rseqs[0], rseqs[0] + len(rseqs))),
           f"3 resume seqs {rseqs} after {resume_from} (gap or duplicate)")
    notes.append(f"3b Last-Event-ID={resume_from} resume on B: {len(resumed)} events from seq {rseqs[0]}, no gap/duplicate")
    return notes


async def check_unique_indexes(c: Ctx) -> List[str]:
    from motor.motor_asyncio import AsyncIOMotorClient

    notes: List[str] = []
    mongo = AsyncIOMotorClient(MONGO_URL)
    db = mongo.forge
    try:
        # 4a. cashfree: duplicate signed webhooks, concurrently on both workers.
        sub_id = f"sub_mw_{uuid.uuid4().hex[:8]}"
        await db.subscriptions.insert_one({
            "id": str(uuid.uuid4()), "cashfree_subscription_id": sub_id, "user_id": c.api.user_id,
            "cashfree_plan_id": "plan_cf_std", "provider": "cashfree",
        })
        start_credits = (await db.users.find_one({"id": c.api.user_id}))["credits"]

        def signed(body: Dict[str, Any]) -> Tuple[str, Dict[str, str]]:
            raw = json.dumps(body)
            sig = hmac.new(WEBHOOK_SECRET.encode(), raw.encode(), hashlib.sha256).hexdigest()
            return raw, {"X-Cashfree-Signature": sig, "Content-Type": "application/json"}

        async def blast(body: Dict[str, Any], n: int = 4) -> List[int]:
            raw, headers = signed(body)
            reqs = [c.api.http.post(f"{w.url}/v1/cashfree/webhook", content=raw, headers=headers)
                    for _ in range(n) for w in (c.a, c.b)]
            return [x.status_code for x in await asyncio.gather(*reqs)]

        act = {"type": "SUBSCRIPTION.ACTIVATED", "data": {"subscription": {"subscription_id": sub_id, "plan_id": "plan_cf_std"}}}
        codes = await blast(act)
        expect(all(s == 200 for s in codes), f"4a activation webhook codes {codes}")
        pay = {"type": "SUBSCRIPTION_PAYMENT_SUCCESS", "data": {"payment": {
            "cf_payment_id": "cfp_mw_2", "subscription_id": sub_id, "plan_id": "plan_cf_std", "payment_status": "SUCCESS"}}}
        await blast({**pay, "data": {"payment": {**pay["data"]["payment"], "cf_payment_id": "cfp_mw_1"}}})
        codes = await blast(pay)
        expect(all(s == 200 for s in codes), f"4a payment webhook codes {codes}")
        docs = [g async for g in db.plan_credit_grants.find({"subscription_id": sub_id}, {"_id": 0})]
        # The first charge is absorbed by the activation grant: a zero-credit claim row.
        absorbed = [g["grant_id"] for g in docs if g.get("status") == "absorbed"]
        expect(absorbed == [f"cashfree:{sub_id}:payment:cfp_mw_1"], f"4a absorbed rows {absorbed}")
        grants = [g for g in docs if g.get("status") != "absorbed"]
        ids = sorted(g["grant_id"] for g in grants)
        expect(ids == sorted([f"cashfree:{sub_id}:activation", f"cashfree:{sub_id}:payment:cfp_mw_2"]),
               f"4a grants {ids}")
        expect(all(g["status"] == "applied" for g in grants), f"4a grant statuses {[g['status'] for g in grants]}")
        per_grant = grants[0]["credits"]
        end_credits = (await db.users.find_one({"id": c.api.user_id}))["credits"]
        # Renewal expires the unused previous grant, so the balance is start + one period's grant.
        expect(end_credits == start_credits + per_grant, f"4a credits {start_credits} -> {end_credits} (grant {per_grant})")
        notes.append(f"4a 8x activation + 8x first payment + 8x renewal webhooks across A/B: "
                     f"{len(grants)} grants (activation, renewal), balance +{per_grant} once")

        # 4b. duplicate client_turn_id on the new-session endpoint, concurrently on both workers.
        ctid = f"ct_dup_{uuid.uuid4().hex[:10]}"
        body = {"client_turn_id": ctid, "prompt": "duplicate submit"}
        resps = await asyncio.gather(*[c.api.post(w.url, "/v1/os/sessions/new/turns", body) for _ in range(3) for w in (c.a, c.b)])
        codes = [x.status_code for x in resps]
        expect(all(s == 202 for s in codes), f"4b codes {codes} {[x.text[:120] for x in resps]}")
        pairs = {(x.json()["session_id"], x.json()["turn_id"]) for x in resps}
        expect(len(pairs) == 1, f"4b responses name {len(pairs)} different session/turn pairs: {pairs}")
        n_turns = await db.os_turns.count_documents({"user_id": c.api.user_id, "client_turn_id": ctid})
        expect(n_turns == 1, f"4b os_turns docs for client_turn_id: {n_turns}")
        sid = next(iter(pairs))[0]
        listed = (await c.api.get(c.b.url, "/v1/os/sessions")).json()
        items = listed.get("items", listed.get("sessions", listed)) if isinstance(listed, dict) else listed
        titled = [s for s in items if s.get("title", "").startswith("duplicate submit")]
        expect([s["id"] for s in titled] == [sid], f"4b visible sessions for the prompt: {[s.get('id') for s in titled]}")
        notes.append("4b 6x concurrent new-session turns with one client_turn_id across A/B: 1 turn, 1 visible session")

        # 4c. provider ids only some rows carry: unique where set, never colliding on null.
        from pymongo.errors import DuplicateKeyError

        tag = uuid.uuid4().hex[:8]
        for i in range(2):  # the shapes the Razorpay / Cashfree routes write (no Stripe id)
            await db.subscriptions.replace_one({"cashfree_subscription_id": f"mw_{tag}_{i}"},
                                               {"user_id": c.api.user_id, "cashfree_subscription_id": f"mw_{tag}_{i}", "provider": "cashfree"}, upsert=True)
            await db.subscriptions.insert_one({"user_id": c.api.user_id, "razorpay_subscription_id": f"mw_{tag}_r{i}",
                                               "provider": "razorpay", "stripe_subscription_id": None})
            await db.credit_purchases.insert_one({"user_id": c.api.user_id, "cashfree_order_id": f"mw_{tag}_{i}"})
        await db.subscriptions.insert_one({"user_id": c.api.user_id, "stripe_subscription_id": f"sub_mw_{tag}"})
        try:
            await db.subscriptions.insert_one({"user_id": c.api.user_id, "stripe_subscription_id": f"sub_mw_{tag}"})
            raise CheckFailed("4c duplicate Stripe subscription id was accepted")
        except DuplicateKeyError:
            pass
        legacy = [n for n in (await db.subscriptions.index_information()) if n == "stripe_subscription_id_1"]
        expect(not legacy, "4c legacy null-colliding index still present after migrations")
        notes.append("4c several non-Stripe subscriptions/credit purchases coexist; duplicate Stripe id still rejected")
    finally:
        mongo.close()
    return notes


CHECKS = {"1": ("durable kernel gates", check_gates), "2": ("cross-worker AG-UI", check_agui),
          "3": ("OS stream fan-out", check_os_stream), "4": ("unique indexes", check_unique_indexes)}


async def main_async(only: List[str]) -> int:
    redis, a, b = Redis(), Worker("A", PORT_A), Worker("B", PORT_B)
    results: Dict[str, Tuple[bool, List[str]]] = {}
    try:
        if not redis.ping():
            redis.start()
        log(f"logs: {LOG_DIR}")
        run_migrations()
        a.start()
        b.start()
        log(f"workers up: A={a.url} B={b.url}")
        api = Api()
        await api.register(a.url)
        r = await api.post(b.url, "/v1/projects/", {"name": "Multi-worker check", "description": "Two-worker integration check"})
        expect(r.status_code in (200, 201), f"create project: {r.status_code} {r.text[:300]}")
        ctx = Ctx(api, a, b, redis, r.json()["id"])
        for key in only:
            name, fn = CHECKS[key]
            log(f"check {key}: {name}")
            try:
                notes = await fn(ctx)
                results[key] = (True, notes)
                for n in notes:
                    log(f"  PASS {n}")
            except Exception as exc:  # report and continue with the next check
                results[key] = (False, [f"{type(exc).__name__}: {exc}"])
                log(f"  FAIL {type(exc).__name__}: {exc}")
                traceback.print_exc()
                if not redis.ping():
                    redis.start()
        await api.http.aclose()
    finally:
        a.stop()
        b.stop()
        redis.stop()
    print("\nSUMMARY")
    for key in only:
        ok, notes = results.get(key, (False, ["not run"]))
        print(f"  [{'PASS' if ok else 'FAIL'}] {key}. {CHECKS[key][0]}")
    return 0 if all(results.get(k, (False,))[0] for k in only) else 1


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--only", default="1,2,3,4", help="comma-separated check numbers (default: all)")
    args = parser.parse_args()
    only = [x.strip() for x in args.only.split(",") if x.strip()]
    if not shutil.which("redis-server"):
        sys.exit("redis-server not found on PATH")
    sys.exit(asyncio.run(main_async(only)))


if __name__ == "__main__":
    main()
