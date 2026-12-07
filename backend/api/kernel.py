"""API surface for the Multi-Agent Orchestration Kernel.

Exposes project-scoped planning, parallel DAG wave execution, run inspection,
cooperative cancellation, and the 9-department autonomous engineering org
blueprint under `/v1/projects/{project_id}/kernel/*`.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field

from api.auth import get_current_user
from core.agent_kernel import (
    EXECUTOR_LEASE_SECONDS,
    KERNEL_WORKER_ID,
    CycleDetectedError,
    DelegationPolicy,
    KernelExecutionConfig,
    KernelRun,
    KernelTask,
    UnknownDependencyError,
    RunRehydrationError,
    compute_execution_waves,
    find_gate,
    get_agent_kernel,
    get_kernel_run_repository,
    get_org_blueprint_summary,
    halt_run_after_rejection,
    halt_run_for_launcher,
    kernel_run_from_dict,
    launcher_record,
    plan_objective_dag,
    record_kernel_run_outcomes,
)
from core.database import get_db
from core.models import User
from core.audit import record_audit_log
from core.permissions import can_decide_project_gates, has_project_access, has_project_write_access
from core.security import check_login_lockout

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/projects/{project_id}/kernel", tags=["agent-kernel"])


async def _assert_project_access(db, project_id: str, user_id: str) -> Dict[str, Any]:
    project = await db.projects.find_one({"id": project_id, "deleted_at": None}, {"_id": 0})
    if not project or not await has_project_access(db, user_id, project):
        raise HTTPException(status_code=404, detail="Project not found")
    return project


async def _assert_project_write_access(db, project_id: str, user_id: str) -> Dict[str, Any]:
    """Like _assert_project_access, but read-only (viewer) roles get 403."""
    project = await _assert_project_access(db, project_id, user_id)
    if not await has_project_write_access(db, user_id, project):
        raise HTTPException(status_code=403, detail="Write access to this project is required")
    return project


async def _project_role(db, user_id: str, project: Dict[str, Any]) -> Optional[str]:
    """The user's role on the project right now (owner, or their org role)."""
    if project.get("user_id") == user_id:
        return "owner"
    org_id = project.get("org_id")
    if not org_id:
        return None
    membership = await db.team_members.find_one({"org_id": org_id, "user_id": user_id}, {"_id": 0})
    if not membership:
        return None
    role = membership.get("role")
    return str(getattr(role, "value", role))


class KernelPlanRequest(BaseModel):
    objective: str = Field(..., min_length=3, max_length=2000)
    max_agents: int = Field(8, ge=1, le=16)
    include_governance_gates: bool = True
    plan_id: Optional[str] = Field(None, max_length=128)


class CustomTaskInput(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=200)
    role: str = Field(..., min_length=1, max_length=64)
    department: str = Field(..., min_length=1, max_length=64)
    description: str = Field(..., min_length=1, max_length=2000)
    depends_on: List[str] = Field(default_factory=list)


class ExecuteKernelRunRequest(BaseModel):
    objective: str = Field(..., min_length=3, max_length=2000)
    max_agents: int = Field(8, ge=1, le=16)
    include_governance_gates: bool = True
    plan_id: Optional[str] = Field(None, max_length=128)
    max_concurrency: int = Field(4, ge=1, le=8)
    task_timeout_seconds: float = Field(60.0, ge=5.0, le=300.0)
    max_retries: int = Field(1, ge=0, le=3)
    fail_fast: bool = False
    max_repair_rounds: int = Field(2, ge=0, le=3)
    require_delivery_approval: bool = False
    approval_timeout_seconds: float = Field(300.0, ge=10.0, le=3600.0)
    max_budget_usd: float = Field(2.50, ge=0.05, le=100.0)
    isolate_worktrees: bool = True
    prefer_local_llm: bool = False
    max_delegations_per_run: int = Field(12, ge=0, le=20)
    max_delegation_depth: int = Field(2, ge=1, le=4)
    tasks: Optional[List[CustomTaskInput]] = None


class GateDecisionRequest(BaseModel):
    note: str = Field("", max_length=1000)


async def _build_org_event_sink(project_id: str):
    async def _sink(event_name: str, payload: Dict[str, Any]) -> None:
        try:
            from agent_registry.ws_events import OrgEvent, OrgEventType
            from services.org_ws_manager import get_org_manager

            event_type = OrgEventType(event_name)
            await get_org_manager().emit(
                OrgEvent(type=event_type, project_id=project_id, data=payload)
            )
        except Exception:
            logger.debug("Org WS event emission skipped for %s", event_name, exc_info=True)

    return _sink


async def _execute_and_persist_run(
    run: KernelRun,
    *,
    user_id: str,
    org_id: Optional[str],
    resume: bool = False,
) -> None:
    repo = get_kernel_run_repository()
    kernel = get_agent_kernel()
    sink = await _build_org_event_sink(run.project_id)

    try:
        await repo.save(run)
        await kernel.execute_run(
            run,
            shared_context={"user_id": user_id, "org_id": org_id},
            event_sink=sink,
            run_store=repo,
            resume=resume,
        )
        await repo.save(run)
        await record_kernel_run_outcomes(run)
    except Exception:
        logger.exception("Kernel run %s crashed unexpectedly", run.id)


@router.get("/org-blueprint")
async def get_org_blueprint(
    project_id: str,
    current_user: User = Depends(get_current_user),
):
    """Return the 9-department Autonomous Engineering Org topology & delegation policy."""
    db = await get_db()
    await _assert_project_access(db, project_id, current_user.id)
    return get_org_blueprint_summary()


@router.post("/plan")
async def create_kernel_plan(
    project_id: str,
    req: KernelPlanRequest,
    current_user: User = Depends(get_current_user),
):
    """Generate a dependency-aware multi-agent DAG and parallel execution waves."""
    db = await get_db()
    await _assert_project_access(db, project_id, current_user.id)

    run = plan_objective_dag(
        project_id,
        req.objective,
        max_agents=req.max_agents,
        include_governance_gates=req.include_governance_gates,
        plan_id=req.plan_id,
    )
    return run.to_dict()


@router.post("/runs")
async def start_kernel_run(
    project_id: str,
    req: ExecuteKernelRunRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    current_user: User = Depends(get_current_user),
):
    """Launch a governed parallel multi-agent execution run."""
    db = await get_db()
    project = await _assert_project_write_access(db, project_id, current_user.id)

    exec_config = KernelExecutionConfig(
        max_concurrency=req.max_concurrency,
        task_timeout_seconds=req.task_timeout_seconds,
        max_retries=req.max_retries,
        fail_fast=req.fail_fast,
        max_repair_rounds=req.max_repair_rounds,
        require_delivery_approval=req.require_delivery_approval,
        approval_timeout_seconds=req.approval_timeout_seconds,
        max_budget_usd=req.max_budget_usd,
        isolate_worktrees=req.isolate_worktrees,
        prefer_local_llm=req.prefer_local_llm,
        delegation_policy=DelegationPolicy(
            max_delegations_per_run=req.max_delegations_per_run,
            max_depth=req.max_delegation_depth,
        ),
    )

    if req.tasks:
        tasks = [
            KernelTask(
                id=t.id,
                title=t.title,
                role=t.role,
                department=t.department,
                description=t.description,
                depends_on=list(t.depends_on),
            )
            for t in req.tasks
        ]
        try:
            waves = compute_execution_waves(tasks)
        except (CycleDetectedError, UnknownDependencyError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        run = KernelRun(
            id=plan_objective_dag(project_id, req.objective).id,
            project_id=project_id,
            objective=req.objective,
            tasks=tasks,
            waves=waves,
            config=exec_config,
            plan_id=req.plan_id,
        )
    else:
        run = plan_objective_dag(
            project_id,
            req.objective,
            max_agents=req.max_agents,
            include_governance_gates=req.include_governance_gates,
            plan_id=req.plan_id,
            config=exec_config,
        )

    org_id = project.get("org_id")
    # Persist who launched the run: a resume after a gate decision runs as them.
    run.launched_by = launcher_record(
        current_user.id,
        org_id,
        await _project_role(db, current_user.id, project),
        email=current_user.email,
        email_verified=current_user.email_verified,
        session_id=await _launch_session_id(db, current_user.id, request),
    )
    repo = get_kernel_run_repository()
    await repo.save(run)

    background_tasks.add_task(
        _execute_and_persist_run,
        run,
        user_id=current_user.id,
        org_id=org_id,
    )
    return run.to_dict()


@router.get("/runs")
async def list_kernel_runs(
    project_id: str,
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
):
    db = await get_db()
    await _assert_project_access(db, project_id, current_user.id)
    repo = get_kernel_run_repository()
    runs = await repo.list_for_project(project_id, limit=limit)
    return {"runs": runs}


@router.get("/runs/{run_id}")
async def get_kernel_run(
    project_id: str,
    run_id: str,
    current_user: User = Depends(get_current_user),
):
    db = await get_db()
    await _assert_project_access(db, project_id, current_user.id)
    active = get_agent_kernel().get_active_run(run_id)
    if active is not None and active.project_id == project_id:
        return active.to_dict()
    repo = get_kernel_run_repository()
    run_doc = await repo.get(project_id, run_id)
    if not run_doc:
        raise HTTPException(status_code=404, detail="Kernel run not found")
    return run_doc


@router.get("/runs/{run_id}/artifacts")
async def get_kernel_run_artifacts(
    project_id: str,
    run_id: str,
    current_user: User = Depends(get_current_user),
):
    """Inspect Shared Blackboard artifacts, file conflicts, repair cycles, and approval gates."""
    db = await get_db()
    await _assert_project_access(db, project_id, current_user.id)
    active = get_agent_kernel().get_active_run(run_id)
    if active is not None and active.project_id == project_id:
        run_doc = active.to_dict()
    else:
        repo = get_kernel_run_repository()
        run_doc = await repo.get(project_id, run_id)
        if not run_doc:
            raise HTTPException(status_code=404, detail="Kernel run not found")
    return {
        "run_id": run_id,
        "status": run_doc.get("status"),
        "artifacts": run_doc.get("artifacts", []),
        "conflicts": run_doc.get("conflicts", []),
        "reconciliations": run_doc.get("reconciliations", []),
        "repair_cycles": run_doc.get("repair_cycles", []),
        "approval_gates": run_doc.get("approval_gates", []),
    }


_GATE_ID_PATH = Path(..., min_length=1, max_length=128, pattern=r"^[A-Za-z0-9][A-Za-z0-9_.:\-]{0,127}$")


_find_gate = find_gate

# Resumptions started by this worker (strong refs so they are not GC'd mid-run).
_RESUME_TASKS: "set[asyncio.Task]" = set()
_TERMINAL_RUN_STATUSES = ("completed", "partial_failure", "failed", "cancelled")


def _lease_is_live(run_doc: Dict[str, Any]) -> bool:
    executor = run_doc.get("executor") or {}
    if not isinstance(executor, dict) or not executor.get("heartbeat_at"):
        return False
    try:
        beat = datetime.fromisoformat(str(executor["heartbeat_at"]).replace("Z", "+00:00"))
    except ValueError:
        return False
    return (datetime.now(timezone.utc) - beat).total_seconds() < EXECUTOR_LEASE_SECONDS


async def _launch_session_id(db, user_id: str, request: Optional[Request]) -> Optional[str]:
    """The id of the auth session (``db.sessions``) the run is launched from.

    Sessions keep their id across token refreshes (only ``jti`` rotates), so
    the id is what a later revocation (``DELETE /auth/sessions/...``, logout)
    marks with ``revoked_at``. Best effort: None when it cannot be resolved.
    """
    jti = getattr(getattr(request, "state", None), "jti", None) if request is not None else None
    if not jti:
        return None
    try:
        doc = await db.sessions.find_one({"user_id": user_id, "jti": jti}, {"_id": 0, "id": 1})
    except Exception:  # noqa: BLE001 - a missing session record must not block a launch
        logger.debug("could not resolve launch session for %s", user_id, exc_info=True)
        return None
    return (doc or {}).get("id")


def _flag_set(value: Any) -> bool:
    return value is not None and value is not False


async def _launcher_account_block_reason(
    db, launched_by: Dict[str, Any], *, approver_user_id: Optional[str] = None
) -> Optional[str]:
    """Why the launcher's *account* may not act any more, or None if it may.

    How account states are represented in this codebase:

    * deleted -- GDPR erasure (``api/gdpr.py``) hard-deletes the ``users``
      document, so a missing user doc means the account is gone. A
      ``deleted_at`` stamp is also honoured.
    * disabled -- ``users.banned`` (set by admins in ``api/admin.py``);
      ``disabled: true`` / ``is_active: false`` are honoured too.
    * locked -- the login lockout in Redis (``core.security.check_login_lockout``,
      keyed by email) after repeated failed logins.
    * email revoked -- the snapshotted launch email no longer matches the
      account, or it was verified at launch and no longer is.
    * session revoked -- the auth session the run was launched from has
      ``revoked_at`` set (logout, "log out this device", "log out all other
      devices"). If the launcher is the approver, they have just
      re-authenticated with a live session, so this one check passes.
    """
    launcher_id = launched_by.get("user_id")
    user_doc = await db.users.find_one({"id": launcher_id}, {"_id": 0})
    if not user_doc or _flag_set(user_doc.get("deleted_at")):
        return "the account of the user who launched this run has been deleted"
    if (
        user_doc.get("banned")
        or user_doc.get("disabled")
        or user_doc.get("is_active") is False
    ):
        return "the account of the user who launched this run is disabled"
    current_email = str(user_doc.get("email") or "")
    if current_email:
        locked, _ttl = await check_login_lockout(current_email)
        if locked:
            return "the account of the user who launched this run is locked"
    snap_email = launched_by.get("email")
    if snap_email and snap_email.strip().lower() != current_email.strip().lower():
        return "the email of the user who launched this run has changed since launch, so the launch identity is revoked"
    if launched_by.get("email_verified") and not user_doc.get("email_verified"):
        return "the email verification of the user who launched this run has been revoked"
    session_id = launched_by.get("session_id")
    if session_id and approver_user_id != launcher_id:
        session = await db.sessions.find_one({"id": session_id}, {"_id": 0})
        if session is not None and session.get("revoked_at"):
            return "the session the run was launched from has been revoked"
    return None


async def _launcher_block_reason(
    db, run: KernelRun, project: Dict[str, Any], *, approver_user_id: Optional[str] = None
) -> Optional[str]:
    """Why ``run`` may not resume as its launcher, or None if it may.

    Checks project write access, then the launcher's account state (deleted,
    disabled, locked, email or session revoked). Any failure -- including an
    error while checking -- halts the run; it never runs as someone else.
    """
    launched_by = run.launched_by or {}
    launcher_id = launched_by.get("user_id")
    if not launcher_id:
        return "run has no recorded launcher, so it cannot be resumed under the launcher's identity"
    if not await has_project_write_access(db, launcher_id, project):
        return "the user who launched this run no longer has write access to the project"
    try:
        return await _launcher_account_block_reason(db, launched_by, approver_user_id=approver_user_id)
    except Exception:  # noqa: BLE001 - fail closed
        logger.exception("launcher account check failed for run %s", run.id)
        return "the launcher's account state could not be verified"


async def _continue_decided_run(
    run_doc: Dict[str, Any], gate: Dict[str, Any], *, db, project: Dict[str, Any]
) -> str:
    """Carry a durable decision through for a run whose executor is not in this process.

    Returns how the run proceeds: ``live_elsewhere`` (another worker holds a
    live executor lease and picks the decision up from the run document),
    ``resumed`` (approve: this worker re-hydrated the run and continues it from
    the gated wave, as the user who launched it), ``halted`` (reject: downstream
    tasks skipped, run halted and persisted), ``launcher_revoked`` (approve, but
    the launcher lost write access to the project, is unknown, or their account
    is deleted, disabled, locked or had its email/session revoked: the run is
    halted with that reason instead of running as the approver), ``resumable`` (the run could not be re-hydrated; it is
    flagged and ``POST .../resume`` retries) or ``finished``.
    """
    repo = get_kernel_run_repository()
    project_id, run_id = run_doc["project_id"], run_doc["id"]
    if str(run_doc.get("status")) in _TERMINAL_RUN_STATUSES:
        return "finished"
    if _lease_is_live(run_doc) and (run_doc.get("executor") or {}).get("worker_id") != KERNEL_WORKER_ID:
        return "live_elsewhere"
    if not await repo.claim_executor(project_id, run_id, KERNEL_WORKER_ID, lease_seconds=EXECUTOR_LEASE_SECONDS):
        return "live_elsewhere"  # another worker claimed it between our read and now
    latest = await repo.get(project_id, run_id) or run_doc
    try:
        run = kernel_run_from_dict(latest)
    except RunRehydrationError as exc:
        await repo.mark_resumable(project_id, run_id, str(exc))
        return "resumable"
    if gate.get("status") != "approved":
        halt_run_after_rejection(run, gate)
        await repo.save(run)
        await record_kernel_run_outcomes(run)
        return "halted"
    blocked = await _launcher_block_reason(
        db, run, project, approver_user_id=gate.get("approver_user_id")
    )
    if blocked is not None:
        logger.warning("Kernel run %s halted on resume: %s", run_id, blocked)
        halt_run_for_launcher(run, blocked)
        await repo.save(run)
        await record_kernel_run_outcomes(run)
        return "launcher_revoked"
    launcher = run.launched_by
    task = asyncio.get_running_loop().create_task(
        _execute_and_persist_run(
            run, user_id=launcher["user_id"], org_id=launcher.get("org_id", project.get("org_id")), resume=True
        )
    )
    _RESUME_TASKS.add(task)
    task.add_done_callback(_RESUME_TASKS.discard)
    return "resumed"


async def _decide_kernel_gate(
    *,
    project_id: str,
    run_id: str,
    gate_id: str,
    approved: bool,
    note: str,
    request: Request,
    current_user: User,
) -> Dict[str, Any]:
    """Shared approve/reject flow for human-in-the-loop governance gates.

    Order of checks: project access (404, so foreign projects are not
    disclosed) -> approver role (403, audited) -> run / gate existence (404)
    -> gate state. A repeat of the same decision by the same actor is an
    idempotent 200; any other decision on an already-resolved gate is a 409.

    The decision is durable: one conditional update on the run document
    (gate pending -> approved/rejected), so exactly one of any number of
    concurrent deciders -- on any worker -- wins. Then the run proceeds: a
    live executor in this process is woken; otherwise see
    ``_continue_decided_run``. The OS shell's ``governance.approvals`` actions
    call these same route functions, so they share this path.
    """
    db = await get_db()
    project = await _assert_project_access(db, project_id, current_user.id)
    decision = "approved" if approved else "rejected"
    actor = current_user.email or current_user.id
    audit_changes = {"project_id": project_id, "run_id": run_id, "decision": decision}

    if not await can_decide_project_gates(db, current_user.id, project):
        await record_audit_log(
            db,
            request,
            current_user,
            action="kernel.gate.decision_denied",
            resource_type="kernel_gate",
            resource_id=gate_id,
            changes=audit_changes,
        )
        raise HTTPException(
            status_code=403,
            detail="Only the project owner or an org owner/admin can decide governance gates",
        )

    kernel = get_agent_kernel()
    repo = get_kernel_run_repository()
    active = kernel.get_active_run(run_id)
    if active is not None and active.project_id != project_id:
        active = None
    run_doc = await repo.get(project_id, run_id)
    if active is None and not run_doc:
        raise HTTPException(status_code=404, detail="Kernel run not found")
    persisted_gates = (run_doc or {}).get("approval_gates")
    gate_doc = _find_gate(active.approval_gates if active is not None else None, gate_id) or _find_gate(
        persisted_gates, gate_id
    )
    if gate_doc is None:
        raise HTTPException(status_code=404, detail="Approval gate not found")

    if gate_doc.get("status") == "pending":
        decided_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        resumption = "live"
        decided: Optional[Dict[str, Any]] = await repo.decide_gate(
            project_id, run_id, gate_id,
            decision=decision, actor=actor, note=note, decided_at=decided_at,
            approver_user_id=current_user.id,
        )
        if decided is not None:
            # We won the durable decision; now let the run proceed.
            if active is not None:
                kernel.resolve_approval_gate(
                    run_id, gate_id, approved=approved, actor=actor, note=note, decided_at=decided_at,
                    approver_user_id=current_user.id,
                )
            else:
                latest = await repo.get(project_id, run_id) or run_doc or {}
                resumption = await _continue_decided_run(latest, decided, db=db, project=project)
        else:
            persisted = _find_gate((await repo.get(project_id, run_id) or {}).get("approval_gates"), gate_id)
            if persisted is not None and persisted.get("status") != "pending":
                gate_doc = persisted  # lost the race: answer against the winning decision
            elif active is not None:
                # The gate exists only in memory (run executed without a durable store).
                resolved = kernel.resolve_approval_gate(
                    run_id, gate_id, approved=approved, actor=actor, note=note, decided_at=decided_at,
                    approver_user_id=current_user.id,
                )
                if resolved is not None:
                    decided = resolved.to_dict()
                else:
                    latest_gate = _find_gate(active.approval_gates, gate_id)
                    if latest_gate is None or latest_gate.get("status") == "pending":
                        raise HTTPException(
                            status_code=409, detail="Approval gate is no longer awaiting a decision"
                        )
                    gate_doc = latest_gate
            else:
                raise HTTPException(
                    status_code=409, detail="Approval gate is no longer awaiting a decision"
                )
        if decided is not None:
            await record_audit_log(
                db,
                request,
                current_user,
                action=f"kernel.gate.{decision}",
                resource_type="kernel_gate",
                resource_id=gate_id,
                changes={
                    **audit_changes,
                    "gate_name": decided.get("gate_name"),
                    "note": decided.get("note"),
                    "resumption": resumption,
                },
            )
            # The Command Center caches its summary briefly; don't let the
            # decider keep seeing the gate as pending.
            from api.command_center import invalidate_summary_cache

            await invalidate_summary_cache(current_user.id)
            return {"run_id": run_id, "gate": dict(decided), "idempotent": False, "resumption": resumption}

    status = gate_doc.get("status")
    if status == decision and gate_doc.get("decided_by") == actor:
        return {"run_id": run_id, "gate": dict(gate_doc), "idempotent": True}
    raise HTTPException(status_code=409, detail=f"Approval gate already {status}")


@router.post("/runs/{run_id}/gates/{gate_id}/approve")
async def approve_kernel_gate(
    project_id: str,
    run_id: str,
    request: Request,
    req: GateDecisionRequest,
    gate_id: str = _GATE_ID_PATH,
    current_user: User = Depends(get_current_user),
):
    """Approve a pending human-in-the-loop governance gate and resume run execution."""
    return await _decide_kernel_gate(
        project_id=project_id,
        run_id=run_id,
        gate_id=gate_id,
        approved=True,
        note=req.note,
        request=request,
        current_user=current_user,
    )


@router.post("/runs/{run_id}/gates/{gate_id}/reject")
async def reject_kernel_gate(
    project_id: str,
    run_id: str,
    request: Request,
    req: GateDecisionRequest,
    gate_id: str = _GATE_ID_PATH,
    current_user: User = Depends(get_current_user),
):
    """Reject a pending human-in-the-loop governance gate and halt downstream waves."""
    return await _decide_kernel_gate(
        project_id=project_id,
        run_id=run_id,
        gate_id=gate_id,
        approved=False,
        note=req.note,
        request=request,
        current_user=current_user,
    )


@router.post("/runs/{run_id}/resume")
async def resume_kernel_run(
    project_id: str,
    run_id: str,
    current_user: User = Depends(get_current_user),
):
    """Recovery path: continue a run whose gate was decided while no executor was live.

    A decision normally resumes (or halts) the run itself. This covers a run
    flagged ``resumable`` and a run whose executor died after the decision was
    recorded (its lease looked live at decision time). Needs a write role, a
    decided last gate, and no live executor lease.
    """
    db = await get_db()
    project = await _assert_project_write_access(db, project_id, current_user.id)
    if get_agent_kernel().get_active_run(run_id) is not None:
        raise HTTPException(status_code=409, detail="Kernel run is executing on this worker")
    repo = get_kernel_run_repository()
    run_doc = await repo.get(project_id, run_id)
    if not run_doc:
        raise HTTPException(status_code=404, detail="Kernel run not found")
    gates = [g for g in run_doc.get("approval_gates") or [] if isinstance(g, dict)]
    if run_doc.get("status") != "waiting_approval" or not gates or gates[-1].get("status") == "pending":
        raise HTTPException(status_code=409, detail="Kernel run is not awaiting resumption")
    outcome = await _continue_decided_run(run_doc, gates[-1], db=db, project=project)
    if outcome == "live_elsewhere":
        raise HTTPException(status_code=409, detail="Kernel run is executing on another worker")
    if outcome == "resumable":
        raise HTTPException(status_code=409, detail="Kernel run cannot be resumed from its persisted state")
    return {"run_id": run_id, "resumption": outcome}


@router.post("/runs/{run_id}/cancel")
async def cancel_kernel_run(
    project_id: str,
    run_id: str,
    current_user: User = Depends(get_current_user),
):
    db = await get_db()
    await _assert_project_write_access(db, project_id, current_user.id)
    repo = get_kernel_run_repository()
    run_doc = await repo.get(project_id, run_id)
    if not run_doc:
        raise HTTPException(status_code=404, detail="Kernel run not found")

    cancelled = get_agent_kernel().cancel_run(run_id)
    return {"run_id": run_id, "cancel_requested": cancelled}
