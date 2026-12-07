"""A kernel run resumed after a gate decision runs as its launcher, not its approver.

The launcher (user, org, role snapshot) is persisted on the run when it starts.
On resume the launcher's write access to the project is re-checked; if it is
gone (or the launcher is unknown) the run is halted with a clear reason. The
approver is recorded separately on the gate.
"""

from __future__ import annotations

import asyncio
from typing import Any, Dict, List

import pytest

import api.kernel as kernel_module
from tests.test_kernel_durable_gates import _crash_at_gate, _doc, _task, _wait_resumed
from tests.test_kernel_gate_decisions import ORG_ID, OWNER_ID, PROJECT_ID, Harness


@pytest.fixture
async def h(monkeypatch):
    async def _noop_outcomes(_run):
        return None

    monkeypatch.setattr(kernel_module, "record_kernel_run_outcomes", _noop_outcomes)
    harness = Harness(monkeypatch)
    harness.identities: List[Dict[str, Any]] = []  # type: ignore[attr-defined]
    original = kernel_module._execute_and_persist_run

    async def _spy(run, *, user_id, org_id, resume=False):
        harness.identities.append({"run_id": run.id, "user_id": user_id, "org_id": org_id, "resume": resume})
        await original(run, user_id=user_id, org_id=org_id, resume=resume)

    monkeypatch.setattr(kernel_module, "_execute_and_persist_run", _spy)
    try:
        yield harness
    finally:
        await harness.close()


async def _set_launcher(h, launched_by, run_id: str = "krun_durable") -> None:
    await h.repo.db.kernel_runs.update_one({"id": run_id}, {"$set": {"launched_by": launched_by}})


async def test_kernel_records_launcher_when_run_starts(h):
    gate_id, _executor = await _crash_at_gate(h)
    doc = await _doc(h)
    assert doc["launched_by"]["user_id"] == OWNER_ID and doc["launched_by"]["org_id"] == ORG_ID


async def test_resume_runs_as_launcher_and_records_approver_separately(h):
    gate_id, executor = await _crash_at_gate(h)
    launcher = {"user_id": "user-member", "org_id": ORG_ID, "role": "member", "launched_at": "t"}
    await _set_launcher(h, launcher)

    h.as_user(OWNER_ID)  # the approver is a different user than the launcher
    resp = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": "ok"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["resumption"] == "resumed"
    assert body["gate"]["approver_user_id"] == OWNER_ID
    assert body["gate"]["decided_by"] == f"{OWNER_ID}@forge.test"
    await _wait_resumed()

    assert h.identities == [{"run_id": "krun_durable", "user_id": "user-member", "org_id": ORG_ID, "resume": True}]
    doc = await _doc(h)
    assert doc["status"] == "completed" and executor.calls == ["t_rel"]
    assert doc["launched_by"] == launcher  # the resume did not overwrite the launcher
    assert doc["approval_gates"][0]["approver_user_id"] == OWNER_ID


@pytest.mark.parametrize("launcher_id", ["user-viewer", "user-removed"])
async def test_launcher_without_write_access_halts_instead_of_running_as_approver(h, launcher_id):
    gate_id, executor = await _crash_at_gate(h)
    await _set_launcher(h, {"user_id": launcher_id, "org_id": ORG_ID, "role": "member"})

    resp = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": ""})
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "launcher_revoked"
    assert resp.json()["gate"]["status"] == "approved"

    assert h.identities == []  # nothing executed, as the approver or anyone else
    assert executor.calls == []
    doc = await _doc(h)
    assert doc["status"] == "partial_failure" and doc["finished_at"]
    assert "no longer has write access" in doc["halt_reason"]
    assert _task(doc, "t_rel")["status"] == "blocked"
    assert "no longer has write access" in _task(doc, "t_rel")["error"]
    audit = h.audit("kernel.gate.approved")
    assert len(audit) == 1 and audit[0]["changes"]["resumption"] == "launcher_revoked"


async def test_run_without_recorded_launcher_is_halted_on_resume(h):
    gate_id, executor = await _crash_at_gate(h)
    await h.repo.db.kernel_runs.update_one({"id": "krun_durable"}, {"$unset": {"launched_by": ""}})

    resp = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": ""})
    assert resp.json()["resumption"] == "launcher_revoked"
    doc = await _doc(h)
    assert "no recorded launcher" in doc["halt_reason"]
    assert executor.calls == [] and h.identities == []


async def test_resume_endpoint_also_rechecks_the_launcher(h):
    gate_id, executor = await _crash_at_gate(h)
    # Decision recorded while the old executor's lease still looked live.
    await h.repo.decide_gate(PROJECT_ID, "krun_durable", gate_id, decision="approved",
                             actor="x", note="", decided_at="t", approver_user_id="user-admin")
    await _set_launcher(h, {"user_id": "user-viewer", "org_id": ORG_ID})

    resp = await h.client.post(f"/v1/projects/{PROJECT_ID}/kernel/runs/krun_durable/resume")
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "launcher_revoked"
    assert executor.calls == [] and h.identities == []
    assert (await _doc(h))["approval_gates"][0]["approver_user_id"] == "user-admin"


async def test_live_gate_decision_records_approver_and_keeps_launcher(h):
    run, gate_id, task = await h.start_paused_run("krun_live")
    h.as_user("user-admin")
    resp = await h.client.post(h.url("krun_live", gate_id, "approve"), json={"note": ""})
    assert resp.status_code == 200, resp.text
    assert resp.json()["gate"]["approver_user_id"] == "user-admin"
    result = await asyncio.wait_for(task, timeout=3.0)
    assert result.launched_by["user_id"] == OWNER_ID
    gate = result.approval_gates[0]
    assert gate["approver_user_id"] == "user-admin" and gate["decided_by"] == "user-admin@forge.test"


async def test_start_endpoint_persists_launcher_with_role_snapshot(h):
    h.as_user("user-member")
    resp = await h.client.post(f"/v1/projects/{PROJECT_ID}/kernel/runs", json={"objective": "Ship billing feature"})
    assert resp.status_code == 200, resp.text
    run_id = resp.json()["id"]
    assert resp.json()["launched_by"]["user_id"] == "user-member"
    doc = await h.repo.get(PROJECT_ID, run_id)
    assert doc["launched_by"]["user_id"] == "user-member"
    assert doc["launched_by"]["org_id"] == ORG_ID and doc["launched_by"]["role"] == "member"
    assert h.identities[0]["user_id"] == "user-member" and h.identities[0]["resume"] is False


# --- Launcher account state (deleted / disabled / locked / email / session) ---

MEMBER = "user-member"


def _user_doc(h, user_id: str = MEMBER) -> Dict[str, Any]:
    return next(d for d in h.db.users.docs if d["id"] == user_id)


async def _approve_as_owner(h, gate_id: str) -> Dict[str, Any]:
    h.as_user(OWNER_ID)
    resp = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": ""})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _launcher(user_id: str = MEMBER, **extra: Any) -> Dict[str, Any]:
    return {"user_id": user_id, "org_id": ORG_ID, "role": "member", "launched_at": "t", **extra}


def _mutate_deleted(h):
    h.db.users.docs = [d for d in h.db.users.docs if d["id"] != MEMBER]  # GDPR erasure


def _mutate_deleted_at(h):
    _user_doc(h)["deleted_at"] = "2026-12-01T00:00:00Z"


def _mutate_banned(h):
    _user_doc(h)["banned"] = True


def _mutate_inactive(h):
    _user_doc(h)["is_active"] = False


def _mutate_locked(h):
    h.locked_emails.add(f"{MEMBER}@forge.test")


def _mutate_email_changed(h):
    _user_doc(h)["email"] = "someone-else@forge.test"


def _mutate_email_unverified(h):
    _user_doc(h)["email_verified"] = False


def _mutate_session_revoked(h, user_id: str = MEMBER):
    h.db.sessions.docs.append({"id": "sess-1", "user_id": user_id, "jti": "j", "revoked_at": "2026-12-01"})


@pytest.mark.parametrize(
    "mutate,expected",
    [
        (_mutate_deleted, "has been deleted"),
        (_mutate_deleted_at, "has been deleted"),
        (_mutate_banned, "is disabled"),
        (_mutate_inactive, "is disabled"),
        (_mutate_locked, "is locked"),
        (_mutate_email_changed, "email of the user who launched this run has changed"),
        (_mutate_email_unverified, "email verification"),
    ],
    ids=["deleted", "deleted_at", "banned", "inactive", "locked", "email_changed", "email_unverified"],
)
async def test_launcher_account_state_halts_resume(h, mutate, expected):
    gate_id, executor = await _crash_at_gate(h)
    await _set_launcher(h, _launcher(email=f"{MEMBER}@forge.test", email_verified=True, session_id="sess-1"))
    mutate(h)

    body = await _approve_as_owner(h, gate_id)
    assert body["resumption"] == "launcher_revoked"
    assert body["gate"]["status"] == "approved"
    assert h.identities == [] and executor.calls == []  # never ran as the approver (or anyone)
    doc = await _doc(h)
    assert doc["status"] == "partial_failure" and doc["finished_at"]
    assert expected in doc["halt_reason"]
    assert expected in _task(doc, "t_rel")["error"]


async def test_healthy_launcher_account_with_live_session_resumes(h):
    gate_id, executor = await _crash_at_gate(h)
    h.db.sessions.docs.append({"id": "sess-1", "user_id": MEMBER, "jti": "j", "revoked_at": None})
    await _set_launcher(h, _launcher(email=f"{MEMBER}@forge.test", email_verified=True, session_id="sess-1"))

    body = await _approve_as_owner(h, gate_id)
    assert body["resumption"] == "resumed"
    await _wait_resumed()
    assert h.identities[0]["user_id"] == MEMBER and executor.calls == ["t_rel"]


async def test_launcher_logout_does_not_halt_resume_by_another_approver(h):
    """An ordinary logout revokes the launch session; the run must still resume as the launcher."""
    gate_id, executor = await _crash_at_gate(h)
    _mutate_session_revoked(h)
    await _set_launcher(h, _launcher(email=f"{MEMBER}@forge.test", email_verified=True, session_id="sess-1"))

    body = await _approve_as_owner(h, gate_id)
    assert body["resumption"] == "resumed"
    await _wait_resumed()
    assert h.identities[0]["user_id"] == MEMBER and executor.calls == ["t_rel"]


async def test_revoked_launch_session_passes_when_launcher_approves_in_person(h):
    """The launcher approving with a live session has just re-authenticated."""
    gate_id, executor = await _crash_at_gate(h)
    _mutate_session_revoked(h, "user-admin")
    await _set_launcher(h, _launcher("user-admin", session_id="sess-1"))

    h.as_user("user-admin")
    resp = await h.client.post(h.url("krun_durable", gate_id, "approve"), json={"note": ""})
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "resumed"
    await _wait_resumed()
    assert executor.calls == ["t_rel"] and h.identities[0]["user_id"] == "user-admin"


async def test_account_check_failure_fails_closed(h, monkeypatch):
    gate_id, executor = await _crash_at_gate(h)
    await _set_launcher(h, _launcher())

    async def _boom(*_a, **_k):
        raise RuntimeError("redis down hard")

    monkeypatch.setattr(kernel_module, "check_login_lockout", _boom)
    body = await _approve_as_owner(h, gate_id)
    assert body["resumption"] == "launcher_revoked"
    assert "could not be verified" in (await _doc(h))["halt_reason"]
    assert executor.calls == [] and h.identities == []


async def test_resume_endpoint_rechecks_launcher_account(h):
    gate_id, executor = await _crash_at_gate(h)
    await h.repo.decide_gate(PROJECT_ID, "krun_durable", gate_id, decision="approved",
                             actor="x", note="", decided_at="t", approver_user_id="user-admin")
    await _set_launcher(h, _launcher())
    _mutate_banned(h)

    resp = await h.client.post(f"/v1/projects/{PROJECT_ID}/kernel/runs/krun_durable/resume")
    assert resp.status_code == 200, resp.text
    assert resp.json()["resumption"] == "launcher_revoked"
    assert "is disabled" in (await _doc(h))["halt_reason"]
    assert executor.calls == [] and h.identities == []


async def test_start_endpoint_snapshots_email_and_launch_session(h):
    h.as_user(MEMBER)
    resp = await h.client.post(f"/v1/projects/{PROJECT_ID}/kernel/runs", json={"objective": "Ship billing feature"})
    assert resp.status_code == 200, resp.text
    launched_by = resp.json()["launched_by"]
    assert launched_by["email"] == f"{MEMBER}@forge.test"
    assert launched_by["email_verified"] is False  # the test User model default
    assert "session_id" not in launched_by  # no auth session in this harness
