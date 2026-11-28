"""Regression tests for docs/os/SECURITY_REVIEW.md (one section per finding, ``OS-SEC-<n>``)."""

from __future__ import annotations

import json
import time

import pytest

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
