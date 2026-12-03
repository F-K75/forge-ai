"""Purge of soft-deleted projects past retention (services/project_purge.py)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from api import gdpr
from api.gdpr import _PROJECT_COLLECTIONS, anonymised_project_id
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
        "deployments": [{"id": "d1", "project_id": "old", "user_id": "u1"}],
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
    assert len(db.deployments.docs) == 1  # user-keyed records outside the project inventory are untouched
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


def test_beat_schedule_runs_the_purge_task() -> None:
    from celery_app import celery_app

    entry = celery_app.conf.beat_schedule["purge-deleted-projects-daily"]
    assert entry["task"] == "backend.tasks.maintenance_tasks.purge_deleted_projects"
    assert entry["task"] in celery_app.tasks
