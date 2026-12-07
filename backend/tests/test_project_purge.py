"""Purge of soft-deleted projects past retention (services/project_purge.py)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from api import gdpr
from api.gdpr import _PROJECT_COLLECTIONS, anonymised_project_id
from api.gdpr import _INITIATIVE_COLLECTIONS, _SPRINT_COLLECTIONS
from services.project_purge import purge_soft_deleted_projects
from tests.test_os_capability_fakes import FakeMongo

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)


def _ago(days: float) -> str:
    return (NOW - timedelta(days=days)).isoformat()


def _db() -> FakeMongo:
    projects = [
        {"id": "old", "user_id": "u1", "deleted_at": _ago(45)},
        {"id": "old-dt", "user_id": "u1", "deleted_at": NOW - timedelta(days=31)},  # datetime value
        {"id": "recent", "user_id": "u1", "deleted_at": _ago(5)},
        {"id": "live", "user_id": "u1", "deleted_at": None},
    ]
    cols = {
        "projects": projects,
        "builds": [{"id": f"b-{p['id']}", "project_id": p["id"], "user_id": "u1"} for p in projects],
        "build_files": [{"build_id": f"b-{p['id']}", "path": "a.txt"} for p in projects],
        "messages": [{"project_id": p["id"], "user_id": "u1"} for p in projects],
        "decision_log": [{"project_id": p["id"]} for p in projects],
        "budget_limits": [{"scope_id": p["id"]} for p in projects] + [{"scope_id": "u1"}],
        "mcp_audit_logs": [{"project_id": p["id"]} for p in projects],
        "deployments": [
            {"id": "d1", "project_id": "old", "user_id": "u1", "status": "failed"},
            {"id": "d-other", "project_id": "live", "user_id": "u1", "status": "live"},
        ],
    }
    for name in _PROJECT_COLLECTIONS:
        cols[name] = [{"project_id": p["id"]} for p in projects]
    return FakeMongo(**cols)


def _pids(db: FakeMongo, name: str, field: str = "project_id") -> set:
    return {d.get(field) for d in db[name].docs}


async def test_purges_only_projects_soft_deleted_beyond_retention() -> None:
    db = _db()
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW)
    assert sorted(out["purged"]) == ["old", "old-dt"]
    assert {p["id"] for p in db.projects.docs} == {"recent", "live"}
    for name in _PROJECT_COLLECTIONS + ("builds", "messages", "decision_log"):
        assert _pids(db, name) == {"recent", "live"}, name
    assert {d["build_id"] for d in db.build_files.docs} == {"b-recent", "b-live"}
    assert _pids(db, "budget_limits", "scope_id") == {"recent", "live", "u1"}
    # audit trail kept but detached from the purged project ids
    assert _pids(db, "mcp_audit_logs") == {"recent", "live", anonymised_project_id("old"), anonymised_project_id("old-dt")}
    assert [d["id"] for d in db.deployments.docs] == ["d-other"]  # finished deployment of a purged project removed
    assert out["counts"]["projects"] == 2


async def test_retention_is_configurable_and_zero_disables() -> None:
    db = _db()
    assert (await purge_soft_deleted_projects(db, older_than_days=0, now=NOW))["purged"] == []
    out = await purge_soft_deleted_projects(db, older_than_days=40, now=NOW)
    assert out["purged"] == ["old"]
    out = await purge_soft_deleted_projects(db, older_than_days=1, now=NOW)
    assert sorted(out["purged"]) == ["old-dt", "recent"]
    assert {p["id"] for p in db.projects.docs} == {"live"}


async def test_purge_is_idempotent_batched_and_skips_restored_projects(monkeypatch) -> None:
    db = _db()
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW, limit=1)
    assert len(out["purged"]) == 1

    # Restore the other old project between scan and purge: it must survive.
    real = gdpr.purge_project_data
    remaining = next(p for p in db.projects.docs if p["id"] in ("old", "old-dt"))
    remaining["deleted_at"] = None
    calls = []

    async def spy(db_, pid):
        calls.append(pid)
        return await real(db_, pid)

    monkeypatch.setattr(gdpr, "purge_project_data", spy)
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW)
    assert out["purged"] == [] and calls == []
    assert any(p["id"] == remaining["id"] for p in db.projects.docs)


def _initiative_db(*deployments: dict) -> FakeMongo:
    """One old soft-deleted project "p" with initiatives and deployments."""
    cols = {
        "projects": [{"id": "p", "user_id": "u1", "deleted_at": _ago(45)}],
        "initiatives": [
            {"id": "i-only", "user_id": "u1", "project_ids": ["p"]},
            {"id": "i-shared", "user_id": "u1", "project_ids": ["p", "q"]},
            {"id": "i-other", "user_id": "u1", "project_ids": ["q"]},
        ],
        "sprints": [{"id": f"s-{i}", "initiative_id": i} for i in ("i-only", "i-shared", "i-other")],
        "decision_log": [{"initiative_id": i} for i in ("i-only", "i-shared", "i-other")],
        "deployments": list(deployments),
        "audit_logs": [],
    }
    for name in _INITIATIVE_COLLECTIONS:
        cols[name] = [{"initiative_id": i} for i in ("i-only", "i-shared", "i-other")]
    for name in _SPRINT_COLLECTIONS:
        cols[name] = [{"sprint_id": f"s-{i}"} for i in ("i-only", "i-shared", "i-other")]
    return FakeMongo(**cols)


async def test_purge_removes_initiatives_linked_only_to_the_project_and_their_children() -> None:
    db = _initiative_db()
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW)
    assert out["purged"] == ["p"] and out["blocked"] == []
    by_id = {i["id"]: i for i in db.initiatives.docs}
    assert set(by_id) == {"i-shared", "i-other"}
    assert by_id["i-shared"]["project_ids"] == ["q"]  # shared initiative kept, just unlinked
    for name in _INITIATIVE_COLLECTIONS + ("sprints", "decision_log"):
        assert {d["initiative_id"] for d in db[name].docs} == {"i-shared", "i-other"}, name
    for name in _SPRINT_COLLECTIONS:
        assert {d["sprint_id"] for d in db[name].docs} == {"s-i-shared", "s-i-other"}, name
    assert out["counts"]["initiatives"] == 1 and out["counts"]["initiatives_unlinked"] == 1


async def test_finished_deployments_are_purged() -> None:
    db = _initiative_db(
        {"id": "d-failed", "project_id": "p", "status": "failed"},
        {"id": "d-cancelled", "project_id": "p", "status": "cancelled"},
        {"id": "d-elsewhere", "project_id": "q", "status": "cancelled"},
    )
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW)
    assert out["purged"] == ["p"]
    assert [d["id"] for d in db.deployments.docs] == ["d-elsewhere"]
    assert db.projects.docs == []
    assert db.audit_logs.docs == []


async def test_live_deployment_is_kept_flagged_and_holds_the_project_row() -> None:
    db = _initiative_db(
        {"id": "d-live", "project_id": "p", "status": "live"},
        {"id": "d-building", "project_id": "p", "status": "building"},
        {"id": "d-failed", "project_id": "p", "status": "failed"},
    )
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW)
    assert out["purged"] == [] and out["blocked"] == ["p"]
    # Everything else is purged; the project row stays soft-deleted.
    assert [p["id"] for p in db.projects.docs] == ["p"]
    assert db.projects.docs[0]["deleted_at"] is not None
    assert {i["id"] for i in db.initiatives.docs} == {"i-shared", "i-other"}
    kept = {d["id"]: d for d in db.deployments.docs}
    assert set(kept) == {"d-live", "d-building"}
    assert all(d["purge_blocked_reason"] == "live deployment" for d in kept.values())
    audits = db.audit_logs.docs
    assert sorted(a["resource_id"] for a in audits) == ["d-building", "d-live"]
    assert all(a["action"] == "project_purge_blocked" and a["changes"]["project_id"] == "p" for a in audits)

    # A rerun while still live changes nothing and does not re-audit.
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW)
    assert out["blocked"] == ["p"] and len(db.audit_logs.docs) == 2


async def test_later_run_completes_the_purge_after_teardown() -> None:
    db = _initiative_db({"id": "d-live", "project_id": "p", "status": "live"})
    assert (await purge_soft_deleted_projects(db, older_than_days=30, now=NOW))["blocked"] == ["p"]
    db.deployments.docs[0]["status"] = "cancelled"  # torn down (DELETE /deployments/{id})
    out = await purge_soft_deleted_projects(db, older_than_days=30, now=NOW)
    assert out["purged"] == ["p"] and out["blocked"] == []
    assert db.projects.docs == [] and db.deployments.docs == []


def test_beat_schedule_runs_the_purge_task() -> None:
    from celery_app import celery_app

    entry = celery_app.conf.beat_schedule["purge-deleted-projects-daily"]
    assert entry["task"] == "backend.tasks.maintenance_tasks.purge_deleted_projects"
    assert entry["task"] in celery_app.tasks
