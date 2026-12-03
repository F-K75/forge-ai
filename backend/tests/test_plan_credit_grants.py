"""Paid plans receive their credit allowance on activation and each renewal.

Before this fix no webhook handler (Stripe, Razorpay, Cashfree) added plan
credits: checkout only set ``plan`` and logged a ``credits_granted`` number
it never applied (docs/marketing/LANDING_CLAIMS_VERIFICATION.md, pricing row).
Grants are keyed per provider billing event in ``plan_credit_grants``
(unique ``grant_id``) so webhook retries never double-grant.
"""

import os

os.environ.setdefault("TESTING", "true")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-that-is-at-least-32-characters")
os.environ.setdefault("FIELD_ENCRYPTION_KEY", "01" * 32)

import pytest
from pymongo.errors import DuplicateKeyError

import api.billing as billing_module
from api.billing import (
    handle_checkout_completed,
    handle_invoice_payment_failed,
    handle_invoice_payment_succeeded,
)

STANDARD = billing_module.settings.standard_credits
PRO = billing_module.settings.pro_credits
STD_PRICE = billing_module.settings.stripe_price_standard_monthly
PRO_PRICE = billing_module.settings.stripe_price_pro_monthly


# --- a small in-memory Mongo stand-in ------------------------------------


def _matches(doc, query):
    for k, v in query.items():
        if isinstance(v, dict):
            for op, val in v.items():
                if op == "$ne" and doc.get(k) == val:
                    return False
                if op == "$gt" and not (doc.get(k) is not None and doc.get(k) > val):
                    return False
        elif doc.get(k) != v:
            return False
    return True


class _Res:
    def __init__(self, n, modified=None):
        self.matched_count = n
        self.modified_count = n if modified is None else modified


class FakeCollection:
    def __init__(self, docs=None, unique=None):
        self.docs = list(docs or [])
        self.unique = unique

    async def find_one(self, query, projection=None, sort=None):
        hits = [d for d in self.docs if _matches(d, query)]
        if sort:
            key, direction = sort[0]
            hits.sort(key=lambda d: d.get(key), reverse=direction < 0)
        return dict(hits[0]) if hits else None

    async def insert_one(self, doc):
        if self.unique and any(d.get(self.unique) == doc.get(self.unique) for d in self.docs):
            raise DuplicateKeyError("duplicate key")
        self.docs.append(dict(doc))

    async def update_one(self, query, update, upsert=False):
        for d in self.docs:
            if _matches(d, query):
                before = dict(d)
                d.update(update.get("$set", {}))
                for k, inc in update.get("$inc", {}).items():
                    d[k] = d.get(k, 0) + inc
                # Like MongoDB: a matched update that changes nothing (``$inc`` by 0,
                # ``$set`` to the current value) reports modified_count == 0.
                return _Res(1, modified=int(d != before))
        if upsert:
            self.docs.append({**query, **update.get("$set", {})})
        return _Res(0)

    async def replace_one(self, query, doc, upsert=False):
        for i, d in enumerate(self.docs):
            if _matches(d, query):
                self.docs[i] = dict(doc)
                return _Res(1)
        if upsert:
            self.docs.append(dict(doc))
        return _Res(0)

    async def delete_one(self, query):
        for i, d in enumerate(self.docs):
            if _matches(d, query):
                del self.docs[i]
                return _Res(1)
        return _Res(0)


class FakeDB:
    def __init__(self, credits=10, subscriptions=None):
        self.users = FakeCollection([{"id": "user-1", "plan": "free", "credits": credits}])
        self.subscriptions = FakeCollection(subscriptions or [])
        self.invoices = FakeCollection()
        self.audit_logs = FakeCollection()
        self.credit_purchases = FakeCollection()
        self.credit_alerts = FakeCollection()
        self.plan_credit_grants = FakeCollection(unique="grant_id")

    def __getattr__(self, name):  # any other collection a handler touches
        col = FakeCollection()
        setattr(self, name, col)
        return col

    @property
    def balance(self):
        return self.users.docs[0]["credits"]

    def grants(self, applied_only=True):
        return [g for g in self.plan_credit_grants.docs if g["credits"] > 0 or not applied_only]


@pytest.fixture(autouse=True)
def _no_alert_side_effects(monkeypatch):
    async def _noop(db, user_id):
        return None

    monkeypatch.setattr(billing_module, "reset_credit_alerts", _noop)


# --- Stripe ---------------------------------------------------------------


def _stripe_sub(price=STD_PRICE, status="active", latest_invoice="in_1", period_start=1700000000):
    return {
        "id": "sub_1",
        "status": status,
        "latest_invoice": latest_invoice,
        "items": {"data": [{"price": {"id": price}}]},
        "current_period_start": period_start,
        "current_period_end": period_start + 2592000,
    }


def _invoice(inv_id, lines, reason="subscription_cycle"):
    return {
        "id": inv_id,
        "subscription": "sub_1",
        "customer": "cus_1",
        "billing_reason": reason,
        "lines": {
            "data": [
                {"amount": amount, "price": {"id": price}, "period": {"start": start}}
                for price, amount, start in lines
            ]
        },
    }


async def _stripe_activate(db, monkeypatch, **kw):
    monkeypatch.setattr(billing_module.stripe.Subscription, "retrieve", lambda sid: _stripe_sub(**kw))
    await handle_checkout_completed(
        db, {"metadata": {"user_id": "user-1"}, "customer": "cus_1", "subscription": "sub_1"}
    )


@pytest.mark.asyncio
async def test_stripe_activation_grants_once_and_writes_ledger(monkeypatch):
    db = FakeDB(credits=10)
    await _stripe_activate(db, monkeypatch)
    assert db.balance == 10 + STANDARD

    # The first invoice's payment_succeeded (same invoice) must not grant again.
    await handle_invoice_payment_succeeded(db, _invoice("in_1", [(STD_PRICE, 2000, 1700000000)], "subscription_create"))
    assert db.balance == 10 + STANDARD

    [grant] = db.grants()
    assert grant["grant_id"] == "stripe:invoice:in_1"
    assert grant["status"] == "applied"
    assert (grant["user_id"], grant["plan"], grant["credits"]) == ("user-1", "standard", STANDARD)
    log = next(l for l in db.audit_logs.docs if l["action"] == "stripe_checkout_completed")
    assert log["changes"]["credits_granted"] == STANDARD


@pytest.mark.asyncio
async def test_stripe_duplicate_invoice_webhook_does_not_double_grant(monkeypatch):
    db = FakeDB(credits=0)
    await _stripe_activate(db, monkeypatch)
    renewal = _invoice("in_2", [(STD_PRICE, 2000, 1702592000)])
    await handle_invoice_payment_succeeded(db, renewal)
    await handle_invoice_payment_succeeded(db, renewal)
    assert len(db.grants()) == 2


@pytest.mark.asyncio
async def test_stripe_renewal_grants_new_period_and_expires_unused(monkeypatch):
    db = FakeDB(credits=10)
    await _stripe_activate(db, monkeypatch)
    db.users.docs[0]["credits"] = 50  # spent 60 of the 110

    await handle_invoice_payment_succeeded(db, _invoice("in_2", [(STD_PRICE, 2000, 1702592000)]))

    # ToS 6.2: unused plan credits expire at cycle end (plan credits spent first).
    assert db.balance == STANDARD
    renewal = db.grants()[-1]
    assert renewal["grant_id"] == "stripe:invoice:in_2"
    assert renewal["expired_credits"] == 50


@pytest.mark.asyncio
async def test_stripe_renewal_with_whole_grant_unused_expires_it(monkeypatch):
    # Nothing spent: the expiry exactly cancels the new grant, so the balance
    # update is ``$inc: 0`` -- which MongoDB reports as modified_count == 0.
    # Found against real MongoDB (scripts/integration/multiworker_check.py):
    # the compare-and-swap read that as a lost race and granted without expiring.
    db = FakeDB(credits=10)
    await _stripe_activate(db, monkeypatch)
    assert db.balance == 10 + STANDARD

    await handle_invoice_payment_succeeded(db, _invoice("in_2", [(STD_PRICE, 2000, 1702592000)]))

    assert db.balance == 10 + STANDARD
    assert db.grants()[-1]["expired_credits"] == STANDARD


@pytest.mark.asyncio
async def test_stripe_failed_payment_grants_nothing(monkeypatch):
    db = FakeDB(credits=10, subscriptions=[{"stripe_subscription_id": "sub_1", "user_id": "user-1"}])
    await handle_invoice_payment_failed(db, _invoice("in_9", [(STD_PRICE, 2000, 1702592000)]))
    assert db.balance == 10
    assert db.grants(applied_only=False) == []


@pytest.mark.asyncio
async def test_stripe_upgrade_grants_new_plan_and_downgrade_grants_nothing(monkeypatch):
    db = FakeDB(credits=0)
    await _stripe_activate(db, monkeypatch)
    upgrade = _invoice("in_up", [(STD_PRICE, -1000, 1701000000), (PRO_PRICE, 2500, 1701000000)], "subscription_update")
    await handle_invoice_payment_succeeded(db, upgrade)
    assert db.balance == STANDARD + PRO
    assert db.grants()[-1]["plan"] == "pro"

    downgrade = _invoice("in_down", [(PRO_PRICE, -2000, 1701500000), (STD_PRICE, 800, 1701500000)], "subscription_update")
    await handle_invoice_payment_succeeded(db, downgrade)
    assert db.balance == STANDARD + PRO


@pytest.mark.asyncio
async def test_stripe_incomplete_checkout_grants_nothing(monkeypatch):
    db = FakeDB(credits=10)
    await _stripe_activate(db, monkeypatch, status="incomplete")
    assert db.balance == 10


# --- Razorpay / Cashfree: real webhook route, real signature check --------

import hashlib
import hmac
import json

from fastapi import FastAPI
from fastapi.testclient import TestClient

import api.cashfree as cashfree_module
import api.razorpay as razorpay_module

WEBHOOK_SECRET = "whsec_plan_credit_test"


@pytest.fixture
def provider_env(monkeypatch):
    """Settings with provider plan ids + webhook secrets, and a FakeDB behind both webhooks."""
    patched = billing_module.get_settings().model_copy(update={
        "razorpay_webhook_secret": WEBHOOK_SECRET,
        "razorpay_standard_monthly_plan_id": "plan_rzp_std",
        "razorpay_pro_monthly_plan_id": "plan_rzp_pro",
        "razorpay_pro_annual_plan_id": "plan_rzp_pro_yr",
        "cashfree_webhook_secret": WEBHOOK_SECRET,
        "cashfree_standard_monthly_plan_id": "plan_cf_std",
        "cashfree_pro_monthly_plan_id": "plan_cf_pro",
    })
    for mod in (billing_module, razorpay_module, cashfree_module):
        monkeypatch.setattr(mod, "get_settings", lambda: patched)
    monkeypatch.setattr(razorpay_module, "_razorpay_client", object())

    db = FakeDB(credits=0)

    async def _get_db():
        return db

    monkeypatch.setattr(razorpay_module, "get_db", _get_db)
    monkeypatch.setattr(cashfree_module, "get_db", _get_db)
    app = FastAPI()
    app.include_router(razorpay_module.router)
    app.include_router(cashfree_module.router)
    return db, TestClient(app)


def _post(client, path, header, body, secret=WEBHOOK_SECRET):
    raw = json.dumps(body)
    sig = hmac.new(secret.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return client.post(path, content=raw, headers={header: sig, "Content-Type": "application/json"})


def _rzp(client, event, plan_id="plan_rzp_std", current_start=1700000000, payment_id="pay_1", secret=WEBHOOK_SECRET):
    body = {
        "event": event,
        "payload": {
            "subscription": {"entity": {
                "id": "sub_rzp", "plan_id": plan_id, "status": "active",
                "current_start": current_start, "notes": {"user_id": "user-1"},
            }},
            "payment": {"entity": {"id": payment_id, "status": "captured"}},
        },
    }
    return _post(client, "/razorpay/webhook", "X-Razorpay-Signature", body, secret)


def test_razorpay_activation_and_first_charge_grant_once(provider_env):
    db, client = provider_env
    assert _rzp(client, "subscription.activated").status_code == 200
    assert _rzp(client, "subscription.charged").status_code == 200
    assert _rzp(client, "subscription.charged").status_code == 200  # redelivery
    assert db.balance == STANDARD
    [grant] = db.grants()
    assert grant["grant_id"] == "razorpay:sub_rzp:1700000000:plan_rzp_std"
    assert (grant["provider"], grant["plan"], grant["status"]) == ("razorpay", "standard", "applied")


def test_razorpay_renewal_grants_again(provider_env):
    db, client = provider_env
    _rzp(client, "subscription.charged")
    _rzp(client, "subscription.charged", current_start=1702592000, payment_id="pay_2")
    assert len(db.grants()) == 2
    assert db.balance == STANDARD  # previous period's unused credits expired, new allowance granted


def test_razorpay_failed_payment_and_halt_grant_nothing(provider_env):
    db, client = provider_env
    _rzp(client, "payment.failed")
    _rzp(client, "subscription.halted")
    assert db.balance == 0 and db.grants(applied_only=False) == []


def test_razorpay_upgrade_grants_new_plan_downgrade_nothing(provider_env):
    db, client = provider_env
    _rzp(client, "subscription.charged")
    _rzp(client, "subscription.charged", plan_id="plan_rzp_pro", payment_id="pay_up")
    assert db.balance == STANDARD + PRO
    _rzp(client, "subscription.charged", plan_id="plan_rzp_std", payment_id="pay_down")
    assert db.balance == STANDARD + PRO


def test_razorpay_annual_plan_grants_twelve_months(provider_env):
    db, client = provider_env
    _rzp(client, "subscription.charged", plan_id="plan_rzp_pro_yr")
    assert db.balance == PRO * 12


def test_razorpay_bad_signature_rejected_and_grants_nothing(provider_env):
    db, client = provider_env
    assert _rzp(client, "subscription.charged", secret="wrong").status_code == 400
    assert db.balance == 0


def _cf_link_sub(db, plan_id="plan_cf_std"):
    db.subscriptions.docs.append(
        {"cashfree_subscription_id": "sub_cf", "user_id": "user-1", "cashfree_plan_id": plan_id, "provider": "cashfree"}
    )


def _cf_activate(client, plan_id="plan_cf_std"):
    body = {"type": "SUBSCRIPTION.ACTIVATED", "data": {"subscription": {"subscription_id": "sub_cf", "plan_id": plan_id}}}
    return _post(client, "/cashfree/webhook", "X-Cashfree-Signature", body)


def _cf_pay(client, payment_id, plan_id="plan_cf_std", status="SUCCESS", event="SUBSCRIPTION_PAYMENT_SUCCESS", secret=WEBHOOK_SECRET):
    body = {"type": event, "data": {"payment": {
        "cf_payment_id": payment_id, "subscription_id": "sub_cf", "plan_id": plan_id, "payment_status": status,
    }}}
    return _post(client, "/cashfree/webhook", "X-Cashfree-Signature", body, secret)


def test_cashfree_activation_and_first_payment_grant_once(provider_env):
    db, client = provider_env
    _cf_link_sub(db)
    assert _cf_activate(client).status_code == 200
    assert _cf_activate(client).status_code == 200  # redelivery
    assert _cf_pay(client, "cfp_1").status_code == 200  # first charge: covered by activation
    assert _cf_pay(client, "cfp_1").status_code == 200  # redelivery
    assert db.balance == STANDARD
    [grant] = db.grants()
    assert (grant["grant_id"], grant["plan"], grant["status"]) == ("cashfree:sub_cf:activation", "standard", "applied")


def test_cashfree_renewal_grants_again_and_duplicate_does_not(provider_env):
    db, client = provider_env
    _cf_link_sub(db)
    _cf_activate(client)
    _cf_pay(client, "cfp_1")
    _cf_pay(client, "cfp_2")
    _cf_pay(client, "cfp_2")
    assert [g["grant_id"] for g in db.grants()] == ["cashfree:sub_cf:activation", "cashfree:sub_cf:payment:cfp_2"]
    assert db.balance == STANDARD  # unused previous-period credits expired


def test_cashfree_payment_before_activation_grants_once(provider_env):
    db, client = provider_env
    _cf_link_sub(db)
    _cf_pay(client, "cfp_1")
    _cf_activate(client)
    assert db.balance == STANDARD


def test_cashfree_failed_payment_grants_nothing(provider_env):
    db, client = provider_env
    _cf_link_sub(db)
    _cf_pay(client, "cfp_x", status="FAILED")
    _cf_pay(client, "cfp_y", event="SUBSCRIPTION_PAYMENT_FAILED")
    assert db.balance == 0 and db.grants() == []


def test_cashfree_upgrade_grants_new_plan_amount(provider_env):
    db, client = provider_env
    _cf_link_sub(db)
    _cf_activate(client)
    _cf_pay(client, "cfp_1")
    _cf_pay(client, "cfp_up", plan_id="plan_cf_pro")
    assert db.balance == STANDARD + PRO
    assert db.grants()[-1]["plan"] == "pro"


def test_cashfree_bad_signature_rejected_and_grants_nothing(provider_env):
    db, client = provider_env
    _cf_link_sub(db)
    assert _cf_pay(client, "cfp_1", secret="wrong").status_code == 400
    assert db.balance == 0
