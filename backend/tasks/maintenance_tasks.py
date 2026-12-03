"""Daily Celery beat maintenance: purge soft-deleted projects past retention.

Retention is PROJECT_PURGE_AFTER_DAYS (default 30; 0 disables). The logic
lives in services/project_purge.py.
"""

import logging

from celery_app import celery_app as current_app
from core.config import get_settings
from core.database import get_db
from services.project_purge import purge_soft_deleted_projects
from tasks.pm_tasks import _run_async  # one event loop per worker process (Motor is loop-bound)

logger = logging.getLogger(__name__)


@current_app.task(
    name="backend.tasks.maintenance_tasks.purge_deleted_projects",
    max_retries=0,  # idempotent; the next daily run picks up anything missed
    ignore_result=True,
)
def purge_deleted_projects() -> dict:
    settings = get_settings()

    async def _run():
        db = await get_db()
        return await purge_soft_deleted_projects(
            db,
            older_than_days=settings.project_purge_after_days,
            limit=settings.project_purge_batch_size,
        )

    return _run_async(_run())
