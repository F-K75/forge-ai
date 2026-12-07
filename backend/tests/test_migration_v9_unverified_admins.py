"""Migration v9: revoke is_admin from ADMIN_EMAILS accounts that never verified
their email (docs/DECISIONS.md D2)."""
from __future__ import annotations

import pytest

from core import migrations as migrations_module
from tests.test_os_capability_fakes import FakeMongo


def _v9():
    return next(fn for v, _n, _d, fn in migrations_module._MIGRATIONS if v == 9)


def _v9_down():
    return next(fn for v, _n, _d, fn in migrations_module._DOWNGRADES if v == 9)


@pytest.fixture(autouse=True)
def _allowlist(monkeypatch):
    monkeypatch.setattr(migrations_module.settings, "admin_emails", " Boss@Example.com , ops@example.com")


def _db() -> FakeMongo:
    return FakeMongo(
        users=[
            # allowlisted (case/whitespace differ), never verified -> revoked
            {"id": "u-unverified", "email": "boss@example.COM", "is_admin": True, "email_verified": False},
            # allowlisted, verified flag missing entirely -> revoked
            {"id": "u-missing-flag", "email": "ops@example.com", "is_admin": True},
            # allowlisted and verified -> kept
            {"id": "u-verified", "email": "Ops@Example.com", "is_admin": True, "email_verified": True},
            # manually granted (not on the allowlist), unverified -> kept
            {"id": "u-manual", "email": "manual@example.com", "is_admin": True, "email_verified": False},
            # allowlisted but not admin -> untouched
            {"id": "u-plain", "email": "boss@example.com", "is_admin": False, "email_verified": False},
        ],
        audit_logs=[],
    )


def _admin(db, uid):
    return next(u for u in db.users.docs if u["id"] == uid)["is_admin"]


async def test_revokes_only_unverified_allowlisted_admins() -> None:
    db = _db()
    await _v9()(db)
    assert _admin(db, "u-unverified") is False
    assert _admin(db, "u-missing-flag") is False
    assert _admin(db, "u-verified") is True
    assert _admin(db, "u-manual") is True
    assert _admin(db, "u-plain") is False


async def test_writes_one_audit_entry_per_revoked_user() -> None:
    db = _db()
    await _v9()(db)
    entries = db.audit_logs.docs
    assert sorted(e["resource_id"] for e in entries) == ["u-missing-flag", "u-unverified"]
    for e in entries:
        assert e["action"] == "revoke_unverified_admin"
        assert e["resource_type"] == "user"
        assert e["actor_id"] == "system:migration-v9"
        assert e["changes"]["is_admin"] == {"from": True, "to": False}


async def test_is_idempotent() -> None:
    db = _db()
    await _v9()(db)
    snapshot = [dict(u) for u in db.users.docs]
    await _v9()(db)
    assert db.users.docs == snapshot
    assert len(db.audit_logs.docs) == 2


async def test_empty_allowlist_is_a_noop(monkeypatch) -> None:
    monkeypatch.setattr(migrations_module.settings, "admin_emails", "")
    db = _db()
    await _v9()(db)
    assert _admin(db, "u-unverified") is True
    assert db.audit_logs.docs == []


async def test_revoked_user_regains_admin_on_verification(monkeypatch) -> None:
    from api import auth

    monkeypatch.setattr(auth.settings, "admin_emails", migrations_module.settings.admin_emails)
    db = _db()
    await _v9()(db)
    assert _admin(db, "u-unverified") is False
    # Still unverified: the grant helper refuses.
    assert await auth._grant_allowlisted_admin(db, "u-unverified", "boss@example.COM", False) is False
    assert _admin(db, "u-unverified") is False
    # The verify-email path calls the helper with email_verified=True.
    assert await auth._grant_allowlisted_admin(db, "u-unverified", "boss@example.COM", True) is True
    assert _admin(db, "u-unverified") is True


async def test_downgrade_restores_exactly_the_revoked_users() -> None:
    db = _db()
    await _v9()(db)
    await _v9_down()(db)
    assert _admin(db, "u-unverified") is True
    assert _admin(db, "u-missing-flag") is True
    assert _admin(db, "u-plain") is False
    assert sum(e["action"] == "restore_unverified_admin" for e in db.audit_logs.docs) == 2
