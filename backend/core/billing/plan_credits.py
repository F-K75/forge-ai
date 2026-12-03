"""Grant a paid plan's credit allowance when a subscription period is paid.

Stripe, Razorpay and Cashfree webhook handlers call ``grant_plan_credits``
on subscription activation and on every successful renewal payment.

Idempotency: every grant writes one ``plan_credit_grants`` document keyed by
``grant_id`` (unique index, see core/database.py). The id names the provider
billing object that paid for the period -- ``stripe:invoice:<id>``,
``razorpay:<sub>:<current_start>:<plan_id>``, ``cashfree:<sub>:payment:<id>``
-- so a retried or duplicated webhook hits DuplicateKeyError and grants
nothing. The document is inserted (claimed) *before* the balance changes, so
two concurrent deliveries cannot both credit; if the balance update then
fails the claim is deleted and the provider's retry can grant it.

The same document is the ledger entry for the grant, as ``credit_purchases``
is for credit packs: who, how many credits, which plan/period/billing
object, and how many unused credits from the previous period expired.

Rollover (TERMS_OF_SERVICE.md section 6.2): "Unused credits expire at the
end of each billing cycle (except for annual plans)". On a monthly renewal
the unused part of the previous period's plan grant expires. There is one
``users.credits`` balance shared with credit packs and the signup grant, so
plan credits count as spent first: what expires is
``min(current balance, previous period's grant)``. Credit packs and annual
plan grants never expire. Upgrades mid-cycle expire nothing.

Plan changes inside a period (``plan_change=True``, or a second grant for a
period that already has one): only an upgrade grants -- the new plan's full
allowance; a downgrade or same-plan change grants nothing.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, Optional

from pymongo.errors import DuplicateKeyError

from core.models import utcnow

logger = logging.getLogger(__name__)

GRANTS_COLLECTION = "plan_credit_grants"


async def _apply_credit_delta(db: Any, user_id: str, credits: int, expire_cap: int) -> int:
    """Add ``credits`` and expire up to ``expire_cap`` of the balance.

    Returns the number of credits expired. Without expiry this is a single
    atomic ``$inc``; with expiry it is a compare-and-swap on the balance so
    a concurrent debit cannot be lost.
    """
    if expire_cap <= 0:
        await db.users.update_one({"id": user_id}, {"$inc": {"credits": credits}})
        return 0
    for _ in range(10):
        user = await db.users.find_one({"id": user_id}, {"_id": 0, "credits": 1})
        if user is None:
            return 0
        balance = user.get("credits", 0) or 0
        expired = max(0, min(balance, expire_cap))
        res = await db.users.update_one(
            {"id": user_id, "credits": balance},
            {"$inc": {"credits": credits - expired}},
        )
        # matched, not modified: when the expiry exactly cancels the grant the
        # update is ``$inc: 0``, which MongoDB matches but reports unmodified.
        if getattr(res, "matched_count", 0) > 0:
            return expired
    # Balance kept changing under us: grant without expiring (customer-favourable).
    await db.users.update_one({"id": user_id}, {"$inc": {"credits": credits}})
    return 0


async def grant_plan_credits(
    db: Any,
    *,
    provider: str,
    grant_id: str,
    user_id: Optional[str],
    subscription_id: str,
    plan: str,
    credits: int,
    period_id: str,
    annual: bool = False,
    plan_change: bool = False,
    awaiting_payment: bool = False,
    details: Optional[Dict[str, Any]] = None,
) -> int:
    """Grant ``credits`` for one paid period. Returns the credits granted (0 if skipped)."""
    if not user_id or not subscription_id or credits <= 0:
        return 0
    grants = getattr(db, GRANTS_COLLECTION)
    plan = getattr(plan, "value", plan)

    previous = await grants.find_one(
        {"provider": provider, "subscription_id": subscription_id, "credits": {"$gt": 0}},
        {"_id": 0},
        sort=[("created_at", -1)],
    )
    if not plan_change and await grants.find_one(
        {"provider": provider, "subscription_id": subscription_id, "period_id": period_id, "grant_id": {"$ne": grant_id}},
        {"_id": 0},
    ):
        plan_change = True
    if plan_change and previous and previous.get("credits", 0) >= credits:
        return 0  # downgrade / same plan inside a paid period: nothing further

    expire_cap = 0
    if previous and not plan_change and previous.get("period_id") != period_id and not previous.get("annual"):
        expire_cap = previous.get("credits", 0)

    record = {
        "id": str(uuid.uuid4()),
        "grant_id": grant_id,
        "provider": provider,
        "user_id": user_id,
        "subscription_id": subscription_id,
        "plan": plan,
        "credits": credits,
        "period_id": period_id,
        "annual": annual,
        "plan_change": plan_change,
        "awaiting_payment": awaiting_payment,
        "status": "pending",
        "expired_credits": 0,
        "details": details or {},
        "created_at": utcnow(),
    }
    try:
        await grants.insert_one(record)
    except DuplicateKeyError:
        return 0

    try:
        expired = await _apply_credit_delta(db, user_id, credits, expire_cap)
    except Exception:
        await grants.delete_one({"grant_id": grant_id})
        raise
    await grants.update_one(
        {"grant_id": grant_id},
        {"$set": {"status": "applied", "expired_credits": expired}},
    )
    logger.info(
        "Granted %s plan credits to %s (%s %s, grant %s, expired %s)",
        credits, user_id, provider, plan, grant_id, expired,
    )
    return credits


async def record_payment_against_activation(
    db: Any, *, provider: str, grant_id: str, user_id: Optional[str], subscription_id: str, period_id: str,
) -> Optional[bool]:
    """For providers whose activation event and first payment event are separate
    (Cashfree): claim ``grant_id`` for this payment, then consume an activation
    grant still awaiting its payment.

    Returns None if this payment was already recorded (duplicate delivery),
    True if it was absorbed by the activation grant (nothing more to grant),
    False if the caller should grant for it. The caller passes the same
    ``grant_id`` to ``grant_plan_credits`` after deleting the zero claim, which
    this function does itself when returning False.
    """
    grants = getattr(db, GRANTS_COLLECTION)
    claim = {
        "id": str(uuid.uuid4()),
        "grant_id": grant_id,
        "provider": provider,
        "user_id": user_id,
        "subscription_id": subscription_id,
        "plan": None,
        "credits": 0,
        "period_id": period_id,
        "status": "absorbed",
        "created_at": utcnow(),
    }
    try:
        await grants.insert_one(claim)
    except DuplicateKeyError:
        return None
    res = await grants.update_one(
        {"provider": provider, "subscription_id": subscription_id, "awaiting_payment": True},
        {"$set": {"awaiting_payment": False, "paid_by": grant_id}},
    )
    if getattr(res, "modified_count", 0) > 0:
        return True
    await grants.delete_one({"grant_id": grant_id})
    return False
