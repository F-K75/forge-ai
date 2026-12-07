# Product decisions

Decisions the owner delegated, recorded with what changed and how to reverse them.

## D1. Credit expiry: keep current behaviour

- **Date:** 2026-12-07
- **Decision:** Keep the current rule. Unused monthly plan credits expire at renewal
  (`TERMS_OF_SERVICE.md` section 6.2). Credit packs, the signup grant and annual plans never
  expire; annual plans get 12 months of credits up front.
- **Rationale:** This matches the legal Terms. Changing it would require a Terms change.
- **What changed:** No billing logic change (`backend/core/billing/plan_credits.py` already
  implements the rule). Copy made consistent with the Terms:
  - `frontend/src/components/landing/landingContent.ts`: the "How do credits work?" FAQ now
    says unused plan credits expire at renewal, credit packs never expire, and yearly billing
    grants twelve months up front.
  - `frontend/src/pages/BillingPage.tsx`: the credit top-up modal said credits "roll over
    indefinitely across active cycles"; it now says pack credits never expire and unused
    monthly plan credits expire at each renewal.
  - `docs/marketing/LANDING_CLAIMS_VERIFICATION.md`: new FAQ row with the evidence.
  - The Terms and Privacy text were not edited.
- **How to reverse:** Letting plan credits roll over needs a Terms 6.2 change first, then set
  `expire_cap` to 0 in `grant_plan_credits` (`backend/core/billing/plan_credits.py`), update
  `tests/test_plan_credit_grants.py`, and revert the two copy changes above.

## D2. Unverified admins: revoke

- **Date:** 2026-12-07
- **Decision:** Revoke `is_admin` from accounts that hold it because their email is on the
  `ADMIN_EMAILS` allowlist but have never verified that email.
- **Rationale:** Before the grant moved to verification time, registering an allowlisted
  address made the account admin at signup, before the owner proved they control the
  address. Anyone who registered such an address first could hold admin.
- **What changed:**
  - `backend/core/migrations.py`: migration v9 `revoke_unverified_allowlisted_admins`. It
    selects users with `is_admin: true` and `email_verified` not true whose email (trimmed,
    case-insensitive) is on `ADMIN_EMAILS`, sets `is_admin: false` (guarded on the same
    condition), writes one `audit_logs` entry per user through `core.audit.record_audit_log`
    (action `revoke_unverified_admin`, actor `system:migration-v9`) and logs the count.
    Admins whose email is not on the allowlist (granted by hand) are never touched. With an
    empty `ADMIN_EMAILS` it does nothing. Idempotent: a rerun finds nothing to revoke.
  - Revoked users regain admin automatically when they verify: `POST /auth/verify-email`
    calls `_grant_allowlisted_admin` (`backend/api/auth.py`), as do Google sign-in and login
    of a verified account. Covered by a test.
  - `docs/CONFIGURATION.md`: `ADMIN_EMAILS` row now states the grant timing.
  - Tests: `backend/tests/test_migration_v9_unverified_admins.py`.
- **How to reverse:** `run_downgrades(db, target_version=8)` runs the v9 downgrade, which
  sets `is_admin: true` again for exactly the users in v9's audit entries and audits each
  restore. Granting admin at signup would also need `_grant_allowlisted_admin` changed, which
  is not recommended.
