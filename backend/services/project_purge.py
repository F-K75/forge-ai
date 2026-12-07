"""Purge soft-deleted projects after a retention window.

`DELETE /projects/{id}` only sets `deleted_at`. This maintenance sweep
hard-deletes projects whose `deleted_at` is older than N days, using the
project-keyed GDPR inventory (`api.gdpr.purge_project_data`), which also
removes initiatives linked only to the project and its finished deployments.
A project with a deployment that may still be running keeps its (soft-deleted)
row and that deployment record, flagged `purge_blocked_reason`; the next run
completes the purge once the deployment is torn down. Run daily by the Celery
beat task in tasks/maintenance_tasks.py, or call it directly.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

DEFAULT_PURGE_AFTER_DAYS = 30


def _as_utc(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str) and value:
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def purge_soft_deleted_projects(
    db,
    *,
    older_than_days: int = DEFAULT_PURGE_AFTER_DAYS,
    now: Optional[datetime] = None,
    limit: int = 100,
) -> Dict[str, Any]:
    """Hard-delete up to `limit` projects soft-deleted more than `older_than_days` ago.

    Live projects (`deleted_at` null) and recently deleted ones are never
    touched. Each project is re-checked just before its purge so one restored
    in the meantime survives. Returns `{"purged": [...ids], "blocked": [...ids],
    "counts": {...}}`; `blocked` lists projects whose data was purged but whose
    row is kept because a deployment may still be live.
    """
    from api.gdpr import purge_project_data

    if older_than_days <= 0:
        return {"purged": [], "blocked": [], "counts": {}, "skipped": "disabled"}
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(days=older_than_days)
    candidates = await db.projects.find(
        {"deleted_at": {"$ne": None}}, {"_id": 0, "id": 1, "deleted_at": 1}
    ).to_list(None)
    purged, blocked, totals = [], [], {}
    for doc in candidates:
        if len(purged) + len(blocked) >= limit:
            break
        pid = doc.get("id")
        deleted_at = _as_utc(doc.get("deleted_at"))
        if not pid or deleted_at is None or deleted_at > cutoff:
            continue
        current = await db.projects.find_one({"id": pid}, {"_id": 0, "deleted_at": 1})
        if not current or _as_utc(current.get("deleted_at")) is None:
            continue  # restored (or already gone) since the scan
        counts = await purge_project_data(db, pid)
        for k, v in counts.items():
            totals[k] = totals.get(k, 0) + v
        if counts.get("deployments_blocked"):
            blocked.append(pid)
        else:
            purged.append(pid)
    if purged:
        logger.info("Purged %d soft-deleted project(s) older than %d days", len(purged), older_than_days)
    if blocked:
        logger.warning(
            "%d soft-deleted project(s) kept: live deployment(s) need manual teardown: %s",
            len(blocked), ", ".join(blocked),
        )
    return {"purged": purged, "blocked": blocked, "counts": totals}
