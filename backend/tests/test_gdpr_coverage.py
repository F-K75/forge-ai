"""GDPR coverage guard: every MongoDB collection the backend touches must be
either covered by export + erasure (api/gdpr.py) or explicitly exempt with a
reason. Adding a collection without classifying it fails this test.

Also exercises export/erasure end-to-end over one owned and one foreign
document per covered collection.
"""
import json
import re
from pathlib import Path

import pytest

from api import gdpr
from tests.test_gdpr_cascade import FakeDB

BACKEND = Path(__file__).resolve().parents[1]

_PATTERNS = [
    # db.<name>.<op>(  (also ctx.rt.db.<name>...)
    re.compile(
        r"\bdb\.([a-z_][a-z0-9_]*)\.(?:find|find_one|insert_one|insert_many|update_one|"
        r"update_many|delete_one|delete_many|replace_one|count_documents|aggregate|"
        r"create_index|bulk_write|distinct|find_one_and_update|find_one_and_delete|"
        r"find_one_and_replace|watch)\b"
    ),
    # db["name"]
    re.compile(r"\bdb\[\s*[\"']([a-z_][a-z0-9_]*)[\"']\s*\]"),
    # FOO_COLLECTION = "name", _COLLECTION = "name"
    re.compile(r"^\s*_?[A-Z_]*COLLECTION[A-Z_]*\s*=\s*[\"']([a-z_][a-z0-9_]*)[\"']", re.M),
    # self._collection_name = "name", collection_name = "name", self._eval_collection = "name"
    re.compile(r"\b_?(?:[a-z]+_)?collection(?:_name)?\s*=\s*[\"']([a-z_][a-z0-9_]*)[\"']"),

]
# core/os/common.py collection-name constants: SESSIONS = "os_sessions"
_OS_CONSTANT = re.compile(r"^[A-Z_]+\s*=\s*[\"'](os_[a-z0-9_]+)[\"']", re.M)
_OS_COMMON = Path("core") / "os" / "common.py"


def _discovered_collections():
    found = {}
    for path in BACKEND.rglob("*.py"):
        rel = path.relative_to(BACKEND)
        if rel.parts[0] in {"tests", "scripts"} or "site-packages" in rel.parts:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        patterns = _PATTERNS + [_OS_CONSTANT] if rel == _OS_COMMON else _PATTERNS
        for pattern in patterns:
            for name in pattern.findall(text):
                found.setdefault(name, str(rel))
    return found


def test_every_collection_is_covered_or_explicitly_exempt():
    discovered = _discovered_collections()
    # Sanity: the scan must see the collections this test exists for.
    for expected in ("users", "kernel_runs", "os_sessions", "os_attachments", "mcp_audit_logs", "semantic_chunks"):
        assert expected in discovered, f"scanner missed {expected}"

    classified = set(gdpr.GDPR_COVERED_COLLECTIONS) | set(gdpr.GDPR_EXEMPT_COLLECTIONS)
    missing = {name: where for name, where in discovered.items() if name not in classified}
    assert not missing, (
        "Collections not classified for GDPR export/erasure — add them to the "
        f"inventory in api/gdpr.py (covered) or GDPR_EXEMPT_COLLECTIONS (with a reason): {missing}"
    )


def test_inventory_lists_are_disjoint_and_exemptions_have_reasons():
    assert not set(gdpr.GDPR_COVERED_COLLECTIONS) & set(gdpr.GDPR_EXEMPT_COLLECTIONS)
    assert all(reason.strip() for reason in gdpr.GDPR_EXEMPT_COLLECTIONS.values())


USER, OTHER = "user-1", "user-2"
EMAIL = "user@example.com"


def _seed():
    seed = {
        "users": [{"id": USER, "email": EMAIL, "hashed_password": "h"}, {"id": OTHER}],
        "projects": [{"id": "p1", "user_id": USER}, {"id": "p2", "user_id": OTHER}],
        "initiatives": [{"id": "i1", "user_id": USER}, {"id": "i2", "user_id": OTHER}],
        "sprints": [{"id": "s1", "initiative_id": "i1"}, {"id": "s2", "initiative_id": "i2"}],
        "decision_log": [
            {"id": "d-init", "initiative_id": "i1"},
            {"id": "d-proj", "project_id": "p1"},
            {"id": "d-other", "project_id": "p2"},
        ],
        "mcp_audit_logs": [{"project_id": "p1", "tool_name": "x"}, {"project_id": "p2"}],
        "a2a_audit_logs": [{"project_id": "p1", "actor": USER}, {"project_id": "p2", "actor": OTHER}],
        "audit_logs": [{"actor_id": USER, "actor_email": EMAIL}, {"actor_id": OTHER}],
        "budget_limits": [{"scope": "user", "scope_id": USER}, {"scope": "project", "scope_id": "p2"}],
        "waitlist": [{"email": EMAIL}, {"email": "x@example.com"}],
    }
    for name in gdpr._DIRECT_USER_COLLECTIONS + gdpr._DELETE_ONLY_USER_COLLECTIONS:
        seed.setdefault(name, []).extend(
            [{"user_id": USER, "secret": "s", "data": "d"}, {"user_id": OTHER}]
        )
    for name in gdpr._PROJECT_COLLECTIONS:
        seed[name] = [{"project_id": "p1", "access_token": "t"}, {"project_id": "p2"}]
    for name in gdpr._INITIATIVE_COLLECTIONS:
        seed.setdefault(name, []).extend([{"initiative_id": "i1"}, {"initiative_id": "i2"}])
    for name in gdpr._SPRINT_COLLECTIONS:
        seed[name] = [{"sprint_id": "s1"}, {"sprint_id": "s2"}]
    return seed


class _User:
    id = USER
    email = EMAIL


@pytest.mark.asyncio
async def test_export_covers_new_collections_and_strips_secrets():
    db = FakeDB(_seed())
    export = await gdpr._collect_user_data(db, _User())

    for name in gdpr._PROJECT_COLLECTIONS:
        docs = export["project_artifacts"][name]
        assert docs == [{"project_id": "p1"}], name  # access_token scrubbed, p2 excluded
    for name in gdpr._DIRECT_USER_COLLECTIONS:
        docs = export["direct"][name]
        assert [d["user_id"] for d in docs] == [USER], name
        assert "secret" not in docs[0]
    for name in gdpr._DELETE_ONLY_USER_COLLECTIONS:
        assert name not in json.dumps(list(export.keys()) + list(export["direct"].keys()))
    assert {d["id"] for d in export["decision_log"]} == {"d-init", "d-proj"}
    assert len(export["audit"]["mcp_audit_logs"]) == 1
    assert len(export["audit"]["a2a_audit_logs"]) == 1
    assert export["waitlist"] == [{"email": EMAIL}]
    assert OTHER not in json.dumps(export, default=str)


@pytest.mark.asyncio
async def test_streamed_export_is_valid_json_matching_collected_export():
    db = FakeDB(_seed())
    chunks = [c async for c in gdpr._stream_user_data(db, _User())]
    streamed = json.loads("".join(chunks))
    collected = await gdpr._collect_user_data(db, _User())
    streamed.pop("exported_at")
    collected.pop("exported_at")
    assert streamed == json.loads(json.dumps(collected, default=str))


@pytest.mark.asyncio
async def test_export_is_bounded_per_collection(monkeypatch):
    monkeypatch.setattr(gdpr, "EXPORT_MAX_DOCS_PER_COLLECTION", 2)
    seed = _seed()
    seed["notifications"] = [{"user_id": USER, "n": i} for i in range(5)]
    export = await gdpr._collect_user_data(FakeDB(seed), _User())
    assert len(export["direct"]["notifications"]) == 2
    assert "notifications" in export["_truncated"]


@pytest.mark.asyncio
async def test_cascade_erases_every_covered_collection_and_anonymises_audits():
    db = FakeDB(_seed())
    await gdpr.delete_user_data_cascade(db, USER, EMAIL)

    erased = (
        gdpr._DIRECT_USER_COLLECTIONS
        + gdpr._DELETE_ONLY_USER_COLLECTIONS
        + gdpr._PROJECT_COLLECTIONS
        + gdpr._INITIATIVE_COLLECTIONS
        + gdpr._SPRINT_COLLECTIONS
    )
    for name in erased:
        remaining = getattr(db, name).documents
        dumped = json.dumps(remaining)
        assert USER not in dumped and '"p1"' not in dumped and '"i1"' not in dumped and '"s1"' not in dumped, (
            name, remaining
        )
        assert remaining, f"{name}: foreign document was deleted too"

    assert [d["id"] for d in db.decision_log.documents] == ["d-other"]
    assert db.waitlist.documents == [{"email": "x@example.com"}]
    assert db.budget_limits.documents == [{"scope": "project", "scope_id": "p2"}]

    # Audit trails are retained but no longer point at the user or project.
    mcp = db.mcp_audit_logs.documents
    assert len(mcp) == 2 and mcp[0]["project_id"].startswith("deleted-project:")
    a2a = db.a2a_audit_logs.documents
    assert len(a2a) == 2
    assert a2a[0]["actor"].startswith("deleted:") and a2a[0]["project_id"].startswith("deleted-project:")
    assert a2a[1] == {"project_id": "p2", "actor": OTHER}
    assert db.audit_logs.documents[0]["actor_id"].startswith("deleted:")

    # Idempotent retry.
    counts = await gdpr.delete_user_data_cascade(db, USER, EMAIL)
    assert counts["users"] == 0
