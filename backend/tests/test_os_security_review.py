"""Regression tests for docs/os/SECURITY_REVIEW.md (one section per finding, ``OS-SEC-<n>``)."""

from __future__ import annotations

import json
import time

import pytest
from fastapi import Depends, Path, Query

from api.auth import get_current_user
from core.models import PaginationParams, User
from core.os import attachments as attachments_module
from core.os.common import OsHTTPError
from core.os_capabilities import data_analyze


# --------------------------------------------------------------------------- #
# OS-SEC-1: JSON datasets with many distinct keys were parsed in O(keys^2)
# (list membership) and, in data.analyze, materialised rows x keys cells.
# --------------------------------------------------------------------------- #


def _many_keys_json(n: int) -> bytes:
    # One object per row, each with a new key: ~14 bytes per key, far below 5 MB.
    return json.dumps([{f"k{i}": 1} for i in range(n)]).encode()


def test_sec1_attachment_dataset_with_many_keys_is_rejected_fast():
    raw = _many_keys_json(40_000)
    started = time.monotonic()
    with pytest.raises(OsHTTPError) as exc:
        attachments_module.parse_dataset(raw, "json")
    assert exc.value.status == 422
    assert time.monotonic() - started < 1.0


def test_sec1_data_analyze_with_many_keys_is_bounded():
    one_wide_row = {f"k{i}": i for i in range(40_000)}
    raw = json.dumps([one_wide_row] + [{"k0": 1}] * 999).encode()
    started = time.monotonic()
    ds = data_analyze.parse_dataset(raw, "json")
    assert time.monotonic() - started < 1.0
    assert len(ds.columns) == data_analyze.MAX_COLUMNS
    assert [c.key for c in ds.columns][:3] == ["k0", "k1", "k2"]  # first-seen order is kept


# --------------------------------------------------------------------------- #
# OS-SEC-2: deeply nested JSON raised RecursionError (an unhandled 500 on upload)
# --------------------------------------------------------------------------- #


def test_sec2_deeply_nested_json_dataset_is_a_validation_error():
    raw = b"[" * 200_000
    with pytest.raises(OsHTTPError) as exc:
        attachments_module.parse_dataset(raw, "json")
    assert exc.value.status == 422
    with pytest.raises(data_analyze.DatasetError):
        data_analyze.parse_dataset(raw, "json")


# --------------------------------------------------------------------------- #
# OS-SEC-3: in-process route calls ignored Query()/Path() constraints
# (le / ge / max_length / pattern), e.g. ``per_page`` and ``limit`` caps.
# --------------------------------------------------------------------------- #


def _ctx(user_id: str = "alice", **kw):
    from core.os_contracts import ActionContext
    from tests.os_fakes import make_user

    async def _emit(t, d):
        return None

    return ActionContext(user=make_user(user_id, **kw), capability_id="projects.manage", action="list",
                         session_id=None, turn_id=None, project_id=None, emit=_emit, metadata={})


_SEC3_SEEN: list = []


async def _sec3_route(
    item_id: str = Path(..., max_length=8, pattern=r"^[a-z0-9]+$"),
    limit: int = Query(50, ge=1, le=200),
    params: PaginationParams = Depends(),
    current_user: User = Depends(get_current_user),
):
    _SEC3_SEEN.append((item_id, limit, params.per_page))
    return {"ok": True}


async def test_sec3_query_and_path_constraints_are_enforced_in_process():
    from core.os_capabilities.invoke import guarded_call

    _SEC3_SEEN.clear()
    ok, _ = await guarded_call(_sec3_route, _ctx(), {"item_id": "abc", "limit": 10, "per_page": 50})
    assert ok and _SEC3_SEEN == [("abc", 10, 50)]
    for bad in (
        {"item_id": "abc", "limit": 10_000_000},
        {"item_id": "abc", "per_page": 10_000_000},
        {"item_id": "abc", "limit": 0},
        {"item_id": "x" * 500},
        {"item_id": "../etc"},
    ):
        ok, outcome = await guarded_call(_sec3_route, _ctx(), bad)
        assert not ok and outcome.status == "rejected", bad
    assert len(_SEC3_SEEN) == 1
