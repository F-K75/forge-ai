"""ASGI entry point for the multi-worker check: the real app, no LLM calls.

``uvicorn scripts.integration.deterministic_app:app`` serves ``main.app``
unchanged except that the kernel singleton's task executor is a
deterministic stub (sleeps ``MW_TASK_DELAY`` seconds, default 0.4, and
returns a canned artifact). Everything else -- Mongo, Redis, gates, leases,
AG-UI fan-out, OS streams, webhooks -- is the production code path. Used by
``multiworker_check.py``; never deploy this.
"""

from __future__ import annotations

import asyncio
import os

from core.agent_kernel import AgentKernel, KernelTask, get_agent_kernel
from main import app  # noqa: F401  (re-exported for uvicorn)

_DELAY = float(os.environ.get("MW_TASK_DELAY", "0.4"))


async def _deterministic_executor(task: KernelTask, _ctx, _dctx):
    await asyncio.sleep(_DELAY)
    return {"summary": f"{task.role} delivered {task.id}.", "touched_files": [f"src/{task.id}.py"]}


_kernel: AgentKernel = get_agent_kernel()
_kernel._task_executor = _deterministic_executor
