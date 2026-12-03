"""Unique Stripe ids must be unique only where set.

Found against real MongoDB (scripts/integration/multiworker_check.py, check 4):
``subscriptions.stripe_subscription_id`` and
``credit_purchases.stripe_payment_intent_id`` had plain unique indexes, which
index a missing field as null -- so the second Razorpay/Cashfree subscription
(or credit purchase) in the whole database failed with E11000. The fake below
enforces unique indexes the way MongoDB does (missing == null, partial filters
honoured) so the collision reproduces without a server.
"""

import os

os.environ.setdefault("JWT_SECRET", "test-jwt-secret-that-is-at-least-32-characters")

import pytest
from pymongo.errors import DuplicateKeyError

from core import migrations as migrations_module
from core.database import OPTIONAL_UNIQUE_INDEXES, _ensure_indexes


def _in_partial(doc, partial):
    if not partial:
        return True
    for field, cond in partial.items():
        if cond == {"$type": "string"} and not isinstance(doc.get(field), str):
            return False
    return True


class MongoLikeCollection:
    def __init__(self):
        self.docs = []
        self.indexes = {}

    async def create_index(self, keys, unique=False, name=None, partialFilterExpression=None, **_):
        field = keys if isinstance(keys, str) else keys[0][0]
        name = name or f"{field}_1"
        self.indexes[name] = {"key": [(field, 1)], "unique": unique}
        if partialFilterExpression:
            self.indexes[name]["partialFilterExpression"] = partialFilterExpression
        return name

    async def index_information(self):
        return {k: dict(v) for k, v in self.indexes.items()}

    async def drop_index(self, name):
        del self.indexes[name]

    async def insert_one(self, doc):
        for spec in self.indexes.values():
            if not spec.get("unique"):
                continue
            field = spec["key"][0][0]
            partial = spec.get("partialFilterExpression")
            if not _in_partial(doc, partial):
                continue
            for other in self.docs:
                if _in_partial(other, partial) and other.get(field) == doc.get(field):
                    raise DuplicateKeyError(f"E11000 duplicate key: {field}")
        self.docs.append(dict(doc))


class MongoLikeDB:
    def __getattr__(self, name):
        coll = MongoLikeCollection()
        setattr(self, name, coll)
        return coll

    def __getitem__(self, name):
        return getattr(self, name)


async def _insert_non_stripe_rows(db):
    await db.subscriptions.insert_one({"user_id": "u1", "provider": "razorpay", "razorpay_subscription_id": "sub_r1"})
    await db.subscriptions.insert_one({"user_id": "u2", "provider": "cashfree", "cashfree_subscription_id": "sub_c1",
                                       "stripe_subscription_id": None})
    await db.credit_purchases.insert_one({"user_id": "u1", "cashfree_order_id": "o1"})
    await db.credit_purchases.insert_one({"user_id": "u2", "razorpay_order_id": "o2", "stripe_payment_intent_id": None})


@pytest.mark.asyncio
async def test_fresh_database_accepts_many_non_stripe_rows_and_still_rejects_stripe_duplicates():
    db = MongoLikeDB()
    await _ensure_indexes(db)

    await _insert_non_stripe_rows(db)

    await db.subscriptions.insert_one({"user_id": "u3", "stripe_subscription_id": "sub_s1"})
    with pytest.raises(DuplicateKeyError):
        await db.subscriptions.insert_one({"user_id": "u4", "stripe_subscription_id": "sub_s1"})
    await db.credit_purchases.insert_one({"user_id": "u3", "stripe_payment_intent_id": "pi_1"})
    with pytest.raises(DuplicateKeyError):
        await db.credit_purchases.insert_one({"user_id": "u4", "stripe_payment_intent_id": "pi_1"})


@pytest.mark.asyncio
async def test_migration_replaces_the_legacy_null_colliding_index():
    db = MongoLikeDB()
    # An existing deployment: the old plain unique indexes.
    for collection, field, _name in OPTIONAL_UNIQUE_INDEXES:
        await db[collection].create_index(field, unique=True)

    migration = next(fn for v, _n, _d, fn in migrations_module._MIGRATIONS if v == 8)
    await migration(db)
    await migration(db)  # idempotent

    for collection, field, name in OPTIONAL_UNIQUE_INDEXES:
        info = await db[collection].index_information()
        assert f"{field}_1" not in info
        assert info[name]["partialFilterExpression"] == {field: {"$type": "string"}}
    await _insert_non_stripe_rows(db)
