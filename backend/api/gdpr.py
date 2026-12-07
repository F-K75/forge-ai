from fastapi import APIRouter, HTTPException, Depends, Request
from fastapi.responses import StreamingResponse
from typing import Dict, Any, Iterable, List
import asyncio
import hashlib
import logging
from types import SimpleNamespace
import httpx
import json
import stripe

from core.models import DeploymentStatus, User, utcnow
from core.database import get_db
from core.config import get_settings
from core.audit import record_audit_log
from api.auth import get_current_user
from api.growth import send_email

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/gdpr", tags=["gdpr"])
settings = get_settings()

# Fields that must never leave the server in an export (password hash, raw
# tokens, verification secrets, MFA secrets). Encrypted secrets are dropped
# rather than exported: they are not reversibly readable by the user and
# exporting ciphertext adds leak surface without portability value.
_EXPORT_STRIP_FIELDS = {
    "_id",
    "hashed_password",
    "github_token",
    "llm_api_key",
    "verification_token",
    "verification_expires",
    "totp_secret",
    "mfa_backup_codes",
}

# Secret-bearing keys dropped from every exported document, at any depth:
# credential hashes, signing secrets, OAuth/API tokens and revocation ids.
_EXPORT_SECRET_KEYS = _EXPORT_STRIP_FIELDS | {
    "key_hash",
    "hashed_token",
    "secret",
    "access_token",
    "refresh_token",
    "api_key",
    "token",
    "password",
    "jti",
}
_EXPORT_SECRET_PREFIXES = ("hashed_", "encrypted_")
_EXPORT_SECRET_SUFFIXES = ("_hash", "_encrypted", "_secret", "_token")

# Upper bound per collection so one export can't hold a worker indefinitely.
# Hitting it is reported in the export's "_truncated" list.
EXPORT_MAX_DOCS_PER_COLLECTION = 50_000


def _is_secret_key(key: str) -> bool:
    return (
        key in _EXPORT_SECRET_KEYS
        or key.startswith(_EXPORT_SECRET_PREFIXES)
        or key.endswith(_EXPORT_SECRET_SUFFIXES)
    )


def _scrub(value: Any) -> Any:
    """Recursively drop secret-bearing keys from an exported document."""
    if isinstance(value, dict):
        return {k: _scrub(v) for k, v in value.items() if not _is_secret_key(str(k))}
    if isinstance(value, list):
        return [_scrub(v) for v in value]
    return value


# ---------------------------------------------------------------------------
# Collection inventory. Every MongoDB collection the backend touches must be
# listed in exactly one place below (tests/test_gdpr_coverage.py enforces it):
# covered (exported + erased/anonymised) or exempt with a reason.
# ---------------------------------------------------------------------------

# Keyed directly on user_id: exported under "direct", deleted outright.
_DIRECT_USER_COLLECTIONS = (
    "agent_executions",
    "ai_usage",
    "analytics_events",
    "api_keys",
    "build_dead_letters",
    "credit_purchases",
    "plan_credit_grants",
    "deployments",
    "initiative_integrations",
    "invoices",
    "notifications",
    "onboarding_progress",
    "security_events",
    "sessions",
    "subscriptions",
    "support_tickets",
    "webhooks",
    # Forge OS shell (core/os): every document carries user_id.
    "os_sessions",
    "os_messages",
    "os_turns",
    "os_surfaces",
    "os_workspaces",
    "os_events",
    "os_attachments",
)

# Deleted by user_id but not exported: raw attachment bytes (ephemeral, 30-day
# TTL). Their metadata is exported via os_attachments.
_DELETE_ONLY_USER_COLLECTIONS = ("os_attachment_chunks",)

# Keyed on project_id of a project the user owns: kernel runs and traces,
# memory/knowledge nodes, retrieval chunks, agent-org state, A2A task state.
_PROJECT_COLLECTIONS = (
    "a2a_task_slots",
    "a2a_tasks",
    "agent_profiles",
    "agui_run_counters",
    "agui_run_events",
    "benchmark_reports",
    "change_requests",
    "engineering_orgs",
    "kernel_runs",
    "kernel_traces",
    "knowledge_fabric_nodes",
    "knowledge_nodes",
    "marketplace_installations",
    "monitoring_findings",
    "plans",
    "repository_memory",
    "semantic_chunks",
    "team_messages",
    "tenant_governance_policies",
)

_SPRINT_COLLECTIONS = ("standups", "sprint_reviews", "sprint_retros")

_INITIATIVE_COLLECTIONS = (
    "prds", "epics", "stories", "tasks", "releases", "risk_reports",
    "tech_debt_summaries", "agent_executions", "initiative_comments",
    "initiative_approvals", "prd_comments", "prd_approvals",
)

# Security/legal audit trails: kept, but the subject is anonymised on erasure.
_ANONYMISED_AUDIT_COLLECTIONS = ("audit_logs", "mcp_audit_logs", "a2a_audit_logs")

# Collections handled by bespoke queries in the export plan / cascade.
_SPECIAL_COLLECTIONS = (
    "users", "projects", "builds", "build_files", "messages", "initiatives",
    "sprints", "decision_log", "marketplace_items", "referrals", "invitations",
    "team_members", "organizations", "waitlist", "budget_limits",
    "llm_org_policy_overrides", "feature_flags",
)

# Collections with no per-user/per-project personal data, with the reason.
GDPR_EXEMPT_COLLECTIONS: Dict[str, str] = {
    "__forge_migrations": "schema migration bookkeeping",
    "few_shot_examples": "global prompt-engineering corpus, not user-owned",
    "prompt_versions": "global prompt registry",
    "prompt_templates": "global role prompt templates",
    "loop_results": "global loop-engineer evaluation results",
    "harness_ab_tests": "global harness evaluation data",
    "harness_baselines": "global harness evaluation data",
    "harness_benchmarks": "global harness evaluation data",
    "harness_evaluations": "global harness evaluation data",
    "gateway_audit_log": "LLM gateway routing audit: request id/provider/model only, no user or project id",
    "llm_agent_overrides": "global per-agent model overrides (admin config)",
    "marketplace_packages": "global skill package registry",
    "rate_limits": "short-lived (5 min TTL) counters keyed by request key",
    "token_blacklist": "revoked-JWT ids retained until expiry for security; no user id",
}

GDPR_COVERED_COLLECTIONS = frozenset(
    _DIRECT_USER_COLLECTIONS
    + _DELETE_ONLY_USER_COLLECTIONS
    + _PROJECT_COLLECTIONS
    + _SPRINT_COLLECTIONS
    + _INITIATIVE_COLLECTIONS
    + _ANONYMISED_AUDIT_COLLECTIONS
    + _SPECIAL_COLLECTIONS
)


async def _user_owned_ids(db, user_id: str) -> Dict[str, List[str]]:
    """Resolve the project/build/initiative/sprint/org id sets that scope a
    user's derived documents. delete_user_data_cascade uses the same helper so
    export and deletion cover exactly the same documents."""
    projects = await db.projects.find(
        {"user_id": user_id}, {"_id": 0, "id": 1}
    ).to_list(None)
    project_ids = [p["id"] for p in projects]

    builds = await db.builds.find(
        {"$or": [{"user_id": user_id}, {"project_id": {"$in": project_ids}}]},
        {"_id": 0, "id": 1},
    ).to_list(None)
    build_ids = [b["id"] for b in builds]

    initiatives = await db.initiatives.find(
        {"user_id": user_id}, {"_id": 0, "id": 1}
    ).to_list(None)
    initiative_ids = [i["id"] for i in initiatives]

    sprints = await db.sprints.find(
        {"initiative_id": {"$in": initiative_ids}}, {"_id": 0, "id": 1}
    ).to_list(None)
    sprint_ids = [s["id"] for s in sprints]

    orgs = await db.organizations.find(
        {"owner_id": user_id}, {"_id": 0, "id": 1}
    ).to_list(None)
    org_ids = [o["id"] for o in orgs if o.get("id")]

    return {
        "project_ids": project_ids,
        "build_ids": build_ids,
        "initiative_ids": initiative_ids,
        "sprint_ids": sprint_ids,
        "org_ids": org_ids,
    }


def _decision_log_query(ids: Dict[str, List[str]]) -> dict:
    return {"$or": [
        {"initiative_id": {"$in": ids["initiative_ids"]}},
        {"project_id": {"$in": ids["project_ids"]}},
    ]}


def _budget_limits_query(user_id: str, ids: Dict[str, List[str]]) -> dict:
    return {"scope_id": {"$in": [user_id, *ids["project_ids"], *ids["org_ids"]]}}


def _export_plan(user: User, ids: Dict[str, List[str]]):
    """(section, sub_key or None, collection, query) in export order. Entries
    sharing a section are consecutive and nest under it by sub_key."""
    uid = user.id
    plan = [
        ("projects", None, "projects", {"id": {"$in": ids["project_ids"]}}),
        ("builds", None, "builds", {"id": {"$in": ids["build_ids"]}}),
        ("build_files", None, "build_files", {"build_id": {"$in": ids["build_ids"]}}),
        ("messages", None, "messages",
         {"$or": [{"user_id": uid}, {"project_id": {"$in": ids["project_ids"]}}]}),
        ("initiatives", None, "initiatives", {"id": {"$in": ids["initiative_ids"]}}),
        ("sprints", None, "sprints", {"id": {"$in": ids["sprint_ids"]}}),
    ]
    plan += [("sprint_artifacts", c, c, {"sprint_id": {"$in": ids["sprint_ids"]}})
             for c in _SPRINT_COLLECTIONS]
    plan += [("initiative_artifacts", c, c, {"initiative_id": {"$in": ids["initiative_ids"]}})
             for c in _INITIATIVE_COLLECTIONS]
    plan.append(("decision_log", None, "decision_log", _decision_log_query(ids)))
    plan += [("project_artifacts", c, c, {"project_id": {"$in": ids["project_ids"]}})
             for c in _PROJECT_COLLECTIONS]
    plan += [("direct", c, c, {"user_id": uid}) for c in _DIRECT_USER_COLLECTIONS]
    plan += [
        ("marketplace_items", None, "marketplace_items", {"author_id": uid}),
        ("referrals", None, "referrals",
         {"$or": [{"referrer_id": uid}, {"referred_email": user.email}]}),
        ("invitations", None, "invitations",
         {"$or": [{"email": user.email}, {"invited_by": uid}]}),
        ("team_members", None, "team_members", {"user_id": uid}),
        ("organizations", None, "organizations", {"owner_id": uid}),
        ("llm_org_policy_overrides", None, "llm_org_policy_overrides",
         {"org_id": {"$in": ids["org_ids"]}}),
        ("budget_limits", None, "budget_limits", _budget_limits_query(uid, ids)),
        ("waitlist", None, "waitlist", {"email": user.email}),
        ("audit", "audit_logs", "audit_logs",
         {"$or": [{"actor_id": uid}, {"resource_id": uid}]}),
        ("audit", "mcp_audit_logs", "mcp_audit_logs",
         {"project_id": {"$in": ids["project_ids"]}}),
        ("audit", "a2a_audit_logs", "a2a_audit_logs",
         {"$or": [{"actor": uid}, {"project_id": {"$in": ids["project_ids"]}}]}),
    ]
    return plan


async def _as_async(items):
    for item in items:
        yield item


async def _iter_docs(db, collection: str, query: dict, truncated: List[str]):
    """Yield scrubbed documents, streaming from the cursor when supported and
    stopping at EXPORT_MAX_DOCS_PER_COLLECTION."""
    cursor = getattr(db, collection).find(query, {"_id": 0})
    if hasattr(cursor, "__aiter__"):
        source = cursor
    else:  # test doubles without async iteration
        source = _as_async(await cursor.to_list(None))
    count = 0
    async for doc in source:
        if count >= EXPORT_MAX_DOCS_PER_COLLECTION:
            truncated.append(collection)
            break
        count += 1
        yield _scrub(doc)


async def _user_document(db, user: User):
    user_doc = await db.users.find_one(
        {"id": user.id},
        {"_id": 0, **{f: 0 for f in _EXPORT_STRIP_FIELDS}},
    )
    # Also strip defensively in Python so the export is privacy-safe even if
    # the underlying driver/projection doesn't drop the fields.
    return _scrub(user_doc) if user_doc else user_doc


async def _collect_user_data(db, user: User) -> Dict[str, Any]:
    """Gather every data category the deletion cascade erases, so a data-subject
    access request is complete (GDPR Art. 15 / 20). In-memory twin of
    _stream_user_data (same plan)."""
    ids = await _user_owned_ids(db, user.id)
    truncated: List[str] = []
    export: Dict[str, Any] = {
        "user": await _user_document(db, user),
        "exported_at": utcnow().isoformat(),
    }
    for section, sub, collection, query in _export_plan(user, ids):
        docs = [d async for d in _iter_docs(db, collection, query, truncated)]
        if sub is None:
            export[section] = docs
        else:
            export.setdefault(section, {})[sub] = docs
    export["_truncated"] = truncated
    return export


async def _stream_user_data(db, user: User):
    """Yield the export as JSON text one document at a time, so large accounts
    never buffer entirely in memory."""
    ids = await _user_owned_ids(db, user.id)
    truncated: List[str] = []

    def dumps(value: Any) -> str:
        return json.dumps(value, default=str)

    yield '{"user": ' + dumps(await _user_document(db, user))
    yield ', "exported_at": ' + dumps(utcnow().isoformat())
    open_section = None
    first_sub = True
    for section, sub, collection, query in _export_plan(user, ids):
        if open_section is not None and section != open_section:
            yield "}"
            open_section = None
        if sub is None:
            yield ", " + dumps(section) + ": ["
        else:
            if open_section is None:
                yield ", " + dumps(section) + ": {"
                open_section, first_sub = section, True
            yield ("" if first_sub else ", ") + dumps(sub) + ": ["
            first_sub = False
        first = True
        async for doc in _iter_docs(db, collection, query, truncated):
            yield ("" if first else ", ") + dumps(doc)
            first = False
        yield "]"
    if open_section is not None:
        yield "}"
    yield ', "_truncated": ' + dumps(truncated) + "}"


async def _delete_many(db, collection_names: Iterable[str], query: dict) -> int:
    deleted = 0
    for name in collection_names:
        result = await getattr(db, name).delete_many(query)
        deleted += result.deleted_count
    return deleted


def anonymised_subject_id(user_id: str) -> str:
    return "deleted:" + hashlib.sha256(user_id.encode()).hexdigest()[:16]


def anonymised_project_id(project_id: str) -> str:
    return "deleted-project:" + hashlib.sha256(project_id.encode()).hexdigest()[:16]


# Deployment statuses that are over: their records can be purged. Any other
# status (pending, building, deploying, live, or unknown) may still have
# running infrastructure behind it, so its record is kept for manual teardown.
_FINISHED_DEPLOYMENT_STATUSES = (DeploymentStatus.FAILED.value, DeploymentStatus.CANCELLED.value)
LIVE_DEPLOYMENT_PURGE_BLOCK = "live deployment"
_PURGE_ACTOR = SimpleNamespace(id="system:project-purge", email="system@forge.local")


async def _purge_project_initiatives(db, pid: str) -> Dict[str, int]:
    """Remove initiatives linked only to this project, with their
    initiative-keyed children (same inventory as account erasure). An
    initiative that also links other projects is kept and just unlinked."""
    counts = {"sprint_artifacts": 0, "initiative_artifacts": 0, "initiatives": 0, "initiatives_unlinked": 0}
    linked = await db.initiatives.find(
        {"project_ids": pid}, {"_id": 0, "id": 1, "project_ids": 1}
    ).to_list(None)
    doomed: List[str] = []
    for ini in linked:
        others = [p for p in (ini.get("project_ids") or []) if p != pid]
        if others:
            await db.initiatives.update_one({"id": ini["id"]}, {"$set": {"project_ids": others}})
            counts["initiatives_unlinked"] += 1
        elif ini.get("id"):
            doomed.append(ini["id"])
    if not doomed:
        return counts
    sprints = await db.sprints.find({"initiative_id": {"$in": doomed}}, {"_id": 0, "id": 1}).to_list(None)
    sprint_ids = [sp["id"] for sp in sprints if sp.get("id")]
    counts["sprint_artifacts"] = await _delete_many(db, _SPRINT_COLLECTIONS, {"sprint_id": {"$in": sprint_ids}})
    counts["initiative_artifacts"] = await _delete_many(
        db, _INITIATIVE_COLLECTIONS + ("sprints",), {"initiative_id": {"$in": doomed}}
    )
    counts["initiative_artifacts"] += (
        await db.decision_log.delete_many({"initiative_id": {"$in": doomed}})
    ).deleted_count
    counts["initiatives"] = (await db.initiatives.delete_many({"id": {"$in": doomed}})).deleted_count
    return counts


async def _purge_project_deployments(db, pid: str) -> Dict[str, int]:
    """Delete finished deployment records; keep and flag any that may still be
    running so someone can tear them down by hand."""
    deleted = (
        await db.deployments.delete_many(
            {"project_id": pid, "status": {"$in": list(_FINISHED_DEPLOYMENT_STATUSES)}}
        )
    ).deleted_count
    blocking = await db.deployments.find(
        {"project_id": pid}, {"_id": 0, "id": 1, "status": 1, "purge_blocked_reason": 1}
    ).to_list(None)
    for dep in blocking:
        logger.warning(
            "Project purge: deployment %s of project %s is %s; record kept, tear it down manually",
            dep.get("id"), pid, dep.get("status"),
        )
        if dep.get("purge_blocked_reason") == LIVE_DEPLOYMENT_PURGE_BLOCK:
            continue  # already flagged and audited on an earlier run
        await db.deployments.update_one(
            {"id": dep.get("id"), "project_id": pid},
            {"$set": {"purge_blocked_reason": LIVE_DEPLOYMENT_PURGE_BLOCK, "purge_blocked_at": utcnow()}},
        )
        await record_audit_log(
            db, None, _PURGE_ACTOR, "project_purge_blocked", "deployment",
            resource_id=dep.get("id"),
            changes={"project_id": pid, "status": dep.get("status"),
                     "purge_blocked_reason": LIVE_DEPLOYMENT_PURGE_BLOCK},
        )
    return {"deployments": deleted, "deployments_blocked": len(blocking)}


async def purge_project_data(db, project_id: str) -> Dict[str, int]:
    """Hard-delete one project's data, using the same project-keyed inventory
    as the account-erasure cascade, plus initiatives linked only to the project
    (with their children) and its finished deployment records. Idempotent; the
    projects row goes last so an interrupted purge can be retried. MCP/A2A
    audit trails are kept but detached from the project id, as on account
    erasure.

    A deployment that may still be running is kept, flagged with
    ``purge_blocked_reason`` and audit-logged; the projects row then stays
    (soft-deleted) so a later run finishes the purge once it is torn down.
    ``counts["deployments_blocked"]`` reports how many held it back."""
    pid = project_id
    counts: Dict[str, int] = {}
    counts["project_artifacts"] = await _delete_many(db, _PROJECT_COLLECTIONS, {"project_id": pid})
    counts["decision_log"] = (await db.decision_log.delete_many({"project_id": pid})).deleted_count
    counts["budget_limits"] = (await db.budget_limits.delete_many({"scope_id": pid})).deleted_count
    anon_pid = anonymised_project_id(pid)
    for name in ("mcp_audit_logs", "a2a_audit_logs"):
        await getattr(db, name).update_many({"project_id": pid}, {"$set": {"project_id": anon_pid}})
    counts.update(await _purge_project_initiatives(db, pid))
    counts.update(await _purge_project_deployments(db, pid))
    builds = await db.builds.find({"project_id": pid}, {"_id": 0, "id": 1}).to_list(None)
    build_ids = [b["id"] for b in builds if b.get("id")]
    counts["build_files"] = (await db.build_files.delete_many({"build_id": {"$in": build_ids}})).deleted_count
    counts["messages"] = (await db.messages.delete_many({"project_id": pid})).deleted_count
    counts["builds"] = (await db.builds.delete_many({"project_id": pid})).deleted_count
    if counts["deployments_blocked"]:
        counts["projects"] = 0
    else:
        counts["projects"] = (await db.projects.delete_many({"id": pid})).deleted_count
    return counts


async def delete_user_data_cascade(db, user_id: str, email: str) -> Dict[str, int]:
    """Idempotently erase one user's data without orphaning shared tenants.

    Descendants are removed before their parent IDs disappear. The user row
    is deliberately last so a retry remains authenticated after any transient
    database failure before completion.
    """
    owned_orgs = await db.organizations.find(
        {"owner_id": user_id}, {"_id": 0, "id": 1}
    ).to_list(None)
    owned_org_ids = [org["id"] for org in owned_orgs]
    if owned_org_ids:
        other_member = await db.team_members.find_one(
            {"org_id": {"$in": owned_org_ids}, "user_id": {"$ne": user_id}},
            {"_id": 0, "id": 1},
        )
        if other_member:
            raise HTTPException(
                status_code=409,
                detail="Transfer ownership of shared organizations before deleting your account",
            )

    user_document = await db.users.find_one(
        {"id": user_id}, {"_id": 0, "stripe_customer_id": 1}
    )
    stripe_customer_id = (user_document or {}).get("stripe_customer_id")
    if stripe_customer_id:
        if not settings.stripe_secret_key:
            raise HTTPException(
                status_code=503,
                detail="Billing cleanup is unavailable; account deletion was not started",
            )
        try:
            await asyncio.to_thread(stripe.Customer.delete, stripe_customer_id)
        except stripe.InvalidRequestError as exc:
            if getattr(exc, "code", None) != "resource_missing":
                raise HTTPException(
                    status_code=502,
                    detail="Stripe customer deletion failed; account deletion was not started",
                ) from exc
        except stripe.StripeError as exc:
            raise HTTPException(
                status_code=502,
                detail="Stripe customer deletion failed; account deletion was not started",
            ) from exc

    if settings.billing_provider == "cashfree":
        cashfree_subs = await db.subscriptions.find(
            {"user_id": user_id, "provider": "cashfree", "status": {"$ne": "cancelled"}},
            {"_id": 0, "cashfree_subscription_id": 1},
        ).to_list(None)
        for sub in cashfree_subs:
            sub_id = sub.get("cashfree_subscription_id")
            if not sub_id:
                continue
            try:
                from api.cashfree import _require_cashfree, _CASHFREE_BASE_URL, _CASHFREE_HEADERS
                _require_cashfree()
                async with httpx.AsyncClient(base_url=_CASHFREE_BASE_URL, headers=_CASHFREE_HEADERS, timeout=15.0) as client:
                    response = await client.post(f"/subscriptions/{sub_id}/cancel")
                    response.raise_for_status()
            except Exception as exc:
                raise HTTPException(
                    status_code=502,
                    detail="Cashfree subscription cancellation failed; account deletion was not started",
                ) from exc

    ids = await _user_owned_ids(db, user_id)
    project_ids = ids["project_ids"]
    build_ids = ids["build_ids"]
    initiative_ids = ids["initiative_ids"]
    sprint_ids = ids["sprint_ids"]
    anonymized_id = anonymised_subject_id(user_id)

    counts: Dict[str, int] = {}

    # Project-keyed data goes first: once the projects row is gone a retry
    # could no longer resolve these ids.
    counts["project_artifacts"] = await _delete_many(
        db, _PROJECT_COLLECTIONS, {"project_id": {"$in": project_ids}}
    )
    counts["decision_log"] = (
        await db.decision_log.delete_many(_decision_log_query(ids))
    ).deleted_count
    counts["budget_limits"] = (
        await db.budget_limits.delete_many(_budget_limits_query(user_id, ids))
    ).deleted_count
    counts["llm_org_policy_overrides"] = (
        await db.llm_org_policy_overrides.delete_many({"org_id": {"$in": owned_org_ids}})
    ).deleted_count
    # MCP/A2A audit trails are security records: keep them, but detach them
    # from the erased user and their projects.
    anonymised_project = {
        pid: anonymised_project_id(pid)
        for pid in project_ids
    }
    for pid, anon_pid in anonymised_project.items():
        for name in ("mcp_audit_logs", "a2a_audit_logs"):
            await getattr(db, name).update_many(
                {"project_id": pid}, {"$set": {"project_id": anon_pid}}
            )
    await db.a2a_audit_logs.update_many(
        {"actor": user_id}, {"$set": {"actor": anonymized_id}}
    )

    counts["build_files"] = (
        await db.build_files.delete_many({"build_id": {"$in": build_ids}})
    ).deleted_count
    counts["messages"] = (
        await db.messages.delete_many(
            {"$or": [{"user_id": user_id}, {"project_id": {"$in": project_ids}}]}
        )
    ).deleted_count

    counts["sprint_artifacts"] = await _delete_many(
        db, _SPRINT_COLLECTIONS, {"sprint_id": {"$in": sprint_ids}},
    )
    counts["initiative_artifacts"] = await _delete_many(
        db,
        _INITIATIVE_COLLECTIONS + ("sprints",),
        {"initiative_id": {"$in": initiative_ids}},
    )
    counts["initiatives"] = (
        await db.initiatives.delete_many({"id": {"$in": initiative_ids}})
    ).deleted_count

    counts["builds"] = (
        await db.builds.delete_many(
            {"$or": [{"user_id": user_id}, {"project_id": {"$in": project_ids}}]}
        )
    ).deleted_count
    counts["projects"] = (
        await db.projects.delete_many({"user_id": user_id})
    ).deleted_count
    counts["direct"] = await _delete_many(
        db, _DIRECT_USER_COLLECTIONS + _DELETE_ONLY_USER_COLLECTIONS, {"user_id": user_id}
    )
    counts["marketplace_items"] = (
        await db.marketplace_items.delete_many({"author_id": user_id})
    ).deleted_count
    counts["referrals"] = (
        await db.referrals.delete_many(
            {"$or": [{"referrer_id": user_id}, {"referred_email": email}]}
        )
    ).deleted_count
    counts["waitlist"] = (await db.waitlist.delete_many({"email": email})).deleted_count
    counts["invitations"] = (
        await db.invitations.delete_many(
            {
                "$or": [
                    {"email": email},
                    {"invited_by": user_id},
                    {"org_id": {"$in": owned_org_ids}},
                ]
            }
        )
    ).deleted_count
    counts["team_members"] = (
        await db.team_members.delete_many(
            {"$or": [{"user_id": user_id}, {"org_id": {"$in": owned_org_ids}}]}
        )
    ).deleted_count
    counts["organizations"] = (
        await db.organizations.delete_many({"id": {"$in": owned_org_ids}})
    ).deleted_count

    await db.audit_logs.update_many(
        {"actor_id": user_id},
        {"$set": {"actor_id": anonymized_id, "actor_email": "[deleted]"}},
    )
    await db.audit_logs.update_many(
        {"resource_id": user_id}, {"$set": {"resource_id": anonymized_id}}
    )
    await db.feature_flags.update_many(
        {"updated_by": user_id}, {"$set": {"updated_by": None}}
    )
    counts["users"] = (await db.users.delete_one({"id": user_id})).deleted_count
    return counts


@router.get("/export")
async def export_user_data(current_user: User = Depends(get_current_user)):
    """Export all user-owned data for GDPR right of access / portability.

    Returns a downloadable JSON file containing every category the account
    deletion cascade erases (see the collection inventory above). Password
    hashes, credential hashes, signing secrets, tokens and encrypted secrets
    are stripped. The payload is streamed document by document so large
    accounts don't buffer in memory; each collection is capped at
    EXPORT_MAX_DOCS_PER_COLLECTION (listed under "_truncated" if hit).
    """
    db = await get_db()

    return StreamingResponse(
        _stream_user_data(db, current_user),
        media_type="application/json",
        headers={
            "Content-Disposition": (
                f'attachment; filename="forge-data-export-{current_user.id}.json"'
            )
        },
    )


@router.delete("/delete")
async def delete_user_data(
    confirm: bool,
    request: Request,
    current_user: User = Depends(get_current_user)
):
    """Delete all user data for GDPR compliance."""
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="Must set confirm=true to delete account"
        )

    db = await get_db()
    counts = await delete_user_data_cascade(db, current_user.id, current_user.email)
    await record_audit_log(
        db, request, current_user, "delete_account", "user",
        resource_id=current_user.id,
        changes={"deleted": counts},
    )
    await send_email(
        current_user.email,
        "Your Forge account has been deleted",
        "<p>Your Forge account and all associated data have been scheduled for deletion. "
        "This process completes within 30 days as required by GDPR. "
        "If you have any questions, reply to this email.</p>",
    )
    return {"ok": True, "message": "Account deleted", "deleted": counts}
