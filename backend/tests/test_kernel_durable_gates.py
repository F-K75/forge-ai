"""Durable governance-gate decisions for runs with no live executor in this process.

Covers: deciding a gate on a persisted run after a restart (approve resumes the
run from the gated wave; reject halts it), concurrent deciders (exactly one
wins), a parked executor on another worker picking up the decision, the
``/resume`` recovery path, authorisation, and the OS ``governance.approvals``
action going through the same durable path.
"""

from __future__ import annotations

import asyncio
from typing import Any, Dict, List

import pytest

import api.kernel as kernel_module
from core.agent_kernel import AgentKernel, KernelRunStatus, KernelTask
from tests.test_kernel_gate_decisions import OWNER_ID, PROJECT_ID, Harness


class CountingExec:
    def __init__(self) -> None:
        self.calls: List[str] = []

    async def __call__(self, task: KernelTask, _ctx, _dctx):
        self.calls.append(task.id)
        return {"summary": f"{task.role} delivered.", "touched_files": [f"src/{task.id}.py"]}


@pytest.fixture
async def h(monkeypatch):
    async def _noop_outcomes(_run):
        return None

    monkeypatch.setattr(kernel_module, "record_kernel_run_outcomes", _noop_outcomes)
    harness = Harness(monkeypatch)
    try:
        yield harness
    finally:
        await harness.close()


async def _crash_at_gate(h: Harness, run_id: str = "krun_durable") -> tuple[str, CountingExec]:
    """Park a run at its gate with a durable store, then lose the process."""
    _run, gate_id, task = await h.start_paused_run(run_id)
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    # The "restarted" worker: a fresh kernel with nothing in memory, and the old
    # executor's lease expired.
    executor = CountingExec()
    h.kernel = AgentKernel(task_executor=executor)
    await h.repo.db.kernel_runs.update_one({"id": run_id}, {"$set": {"executor": None, "status": "waiting_approval"}})
    doc = await h.repo.get(PROJECT_ID, run_id)
    assert doc["status"] == "waiting_approval"
    assert doc["approval_gates"][0]["status"] == "pending"
    return gate_id, executor


async def _wait_resumed() -> None:
    await asyncio.wait_for(asyncio.gather(*list(kernel_module._RESUME_TASKS)), timeout=5.0)


async def _doc(h: Harness, run_id: str = "krun_durable") -> Dict[str, Any]:
    return await h.repo.get(PROJECT_ID, run_id)


def _task(doc: Dict[str, Any], tid: str) -> Dict[str, Any]:
    return next(t for t in doc["tasks"] if t["id"] == tid)


async def test_approve_after_restart_resumes_from_gated_wave(h):
    gate_id, executor = await _crash_at_gate(h)

    resp = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": "go"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["idempotent"] is False and body["resumption"] == "resumed"
    assert body["gate"]["status"] == "approved" and body["gate"]["decided_by"] == f"{OWNER_ID}@forge.test"
    await _wait_resumed()

    doc = await _doc(h)
    assert doc["status"] == "completed"
    assert executor.calls == ["t_rel"]  # completed wave 0 was not re-executed
    assert _task(doc, "t_be")["status"] == "completed" and _task(doc, "t_rel")["status"] == "completed"
    assert [g["status"] for g in doc["approval_gates"]] == ["approved"]  # no second gate asked
    assert len(h.audit("kernel.gate.approved")) == 1
    assert h.audit("kernel.gate.approved")[0]["changes"]["resumption"] == "resumed"

    again = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": "go"})
    assert again.status_code == 200 and again.json()["idempotent"] is True


async def test_reject_after_restart_halts_and_persists(h):
    gate_id, executor = await _crash_at_gate(h)

    resp = await h.client.post(h.url("krun_durable", gate_id, "reject"), json={"note": "no"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "halted"
    doc = await _doc(h)
    assert doc["status"] == "partial_failure" and doc["finished_at"]
    assert _task(doc, "t_rel")["status"] == "blocked"
    assert "rejected" in _task(doc, "t_rel")["error"]
    assert doc["approval_gates"][0]["status"] == "rejected"
    assert executor.calls == []
    assert len(h.audit("kernel.gate.rejected")) == 1

    conflict = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": ""})
    assert conflict.status_code == 409


async def test_concurrent_decisions_exactly_one_wins(h):
    gate_id, _executor = await _crash_at_gate(h)
    h.as_user("user-admin")  # both deciders are authorised; the second request below is the owner
    admin_user = h.current_user

    async def decide(user, action):
        h.current_user = user
        return await h.client.post(h.url("krun_durable", gate_id, action), json={"note": ""})

    from tests.test_kernel_gate_decisions import _user

    results = await asyncio.gather(decide(admin_user, "reject"), decide(_user(OWNER_ID), "approve"))
    codes = sorted(r.status_code for r in results)
    assert codes == [200, 409]
    await asyncio.gather(*list(kernel_module._RESUME_TASKS), return_exceptions=True)
    assert len(h.audit("kernel.gate.approved")) + len(h.audit("kernel.gate.rejected")) == 1


async def test_repository_decide_gate_is_compare_and_set(h):
    gate_id, _ = await _crash_at_gate(h)
    outcomes = await asyncio.gather(*(
        h.repo.decide_gate(PROJECT_ID, "krun_durable", gate_id, decision="approved" if i % 2 else "rejected",
                           actor=f"worker-{i}", note="", decided_at="2026-01-01T00:00:00Z")
        for i in range(10)
    ))
    winners = [o for o in outcomes if o is not None]
    assert len(winners) == 1
    doc = await _doc(h)
    assert doc["approval_gates"][0]["decided_by"] == winners[0]["decided_by"]


async def test_parked_executor_on_other_worker_picks_up_decision(h):
    # Worker A executes the run; the API request lands on worker B (h.kernel).
    worker_a = AgentKernel(task_executor=Harness._exec)
    worker_a.gate_poll_interval_seconds = 0.02
    api_kernel = h.kernel
    h.kernel = worker_a
    run, gate_id, task = await h.start_paused_run("krun_remote")
    h.kernel = AgentKernel(task_executor=Harness._exec)  # worker B: run not in memory
    assert api_kernel is not h.kernel

    resp = await h.client.post(h.url(run.id, gate_id, "approve"), json={"note": ""})
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "live_elsewhere"
    result = await asyncio.wait_for(task, timeout=3.0)
    assert result.status == KernelRunStatus.COMPLETED
    assert result.approval_gates[0]["decided_by"] == f"{OWNER_ID}@forge.test"
    assert kernel_module._RESUME_TASKS == set()  # worker B did not start a second executor


async def test_member_cannot_decide_persisted_gate(h):
    gate_id, executor = await _crash_at_gate(h)
    h.as_user("user-member")
    resp = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": ""})
    assert resp.status_code == 403
    assert (await _doc(h))["approval_gates"][0]["status"] == "pending"
    assert len(h.audit("kernel.gate.decision_denied")) == 1
    assert executor.calls == []


async def test_resume_endpoint_recovers_run_whose_executor_died_after_decision(h):
    gate_id, executor = await _crash_at_gate(h)
    # Decision recorded while a (now dead) executor still held a fresh lease.
    await h.repo.decide_gate(PROJECT_ID, "krun_durable", gate_id, decision="approved",
                             actor=f"{OWNER_ID}@forge.test", note="", decided_at="2026-01-01T00:00:00Z")
    url = f"/v1/projects/{PROJECT_ID}/kernel/runs/krun_durable/resume"

    h.as_user("user-viewer")
    assert (await h.client.post(url)).status_code == 403

    h.as_user(OWNER_ID)
    resp = await h.client.post(url)
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "resumed"
    await _wait_resumed()
    assert (await _doc(h))["status"] == "completed"
    assert executor.calls == ["t_rel"]
    assert (await h.client.post(url)).status_code == 409  # finished: nothing to resume


async def test_unrehydratable_run_is_flagged_resumable(h):
    await h.repo.db.kernel_runs.insert_one({
        "id": "krun_bare", "project_id": PROJECT_ID, "status": "waiting_approval",
        "approval_gates": [{"gate_id": "gate_bare", "status": "pending", "gate_name": "pre_delivery_approval"}],
    })
    resp = await h.client.post(h.url("krun_bare", "gate_bare", "approve"), json={"note": ""})
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "resumable"
    doc = await _doc(h, "krun_bare")
    assert doc["resumable"] is True and doc["approval_gates"][0]["status"] == "approved"


async def test_os_governance_approvals_action_uses_durable_path(h):
    from core.os_capabilities import get_handler
    from tests.test_os_capability_fakes import make_ctx

    gate_id, executor = await _crash_at_gate(h)
    ctx = make_ctx(h.current_user, "governance.approvals", "approve", project_id=PROJECT_ID)
    outcome = await get_handler("governance.approvals", "approve")(
        ctx, {"project_id": PROJECT_ID, "run_id": "krun_durable", "gate_id": gate_id}
    )
    assert outcome.status == "completed", ctx.metadata
    assert ctx.metadata["result"]["resumption"] == "resumed"
    await _wait_resumed()
    assert (await _doc(h))["status"] == "completed"
    assert executor.calls == ["t_rel"]
    assert len(h.audit("kernel.gate.approved")) == 1


@pytest.mark.parametrize("decision", ["approve", "reject"])
async def test_os_governance_decision_updates_the_card_in_place(h, decision):
    """Deciding from a card swaps that card (same component id) for a read-only callout."""
    from core.os.surface_validation import sanitize_a2ui_message
    from core.os_capabilities import get_handler
    from tests.test_os_capability_fakes import make_ctx

    gate_id, _executor = await _crash_at_gate(h)
    ctx = make_ctx(h.current_user, "governance.approvals", decision, project_id=PROJECT_ID,
                   surface_id="srf_gates_1", source_component_id="gate_0")
    outcome = await get_handler("governance.approvals", decision)(
        ctx, {"project_id": PROJECT_ID, "run_id": "krun_durable", "gate_id": gate_id}
    )
    assert outcome.status == "completed", ctx.metadata
    assert len(outcome.a2ui_messages) == 1
    update = outcome.a2ui_messages[0]["updateComponents"]
    assert update["surfaceId"] == "srf_gates_1"
    [card] = update["components"]
    assert card["id"] == "gate_0" and card["component"] == "Callout"
    assert "approve" not in card and "reject" not in card
    assert card["title"] == ("Gate approved" if decision == "approve" else "Gate rejected")
    assert h.current_user.name in card["text"] and gate_id in card["text"]
    safe, problems = sanitize_a2ui_message(outcome.a2ui_messages[0])
    assert safe is not None, problems
    if decision == "approve":
        await _wait_resumed()


async def test_os_governance_decision_without_a_card_sends_no_update(h):
    from core.os_capabilities import get_handler
    from tests.test_os_capability_fakes import make_ctx

    gate_id, _executor = await _crash_at_gate(h)
    ctx = make_ctx(h.current_user, "governance.approvals", "reject", project_id=PROJECT_ID)
    outcome = await get_handler("governance.approvals", "reject")(
        ctx, {"project_id": PROJECT_ID, "run_id": "krun_durable", "gate_id": gate_id}
    )
    assert outcome.status == "completed" and outcome.a2ui_messages == []
