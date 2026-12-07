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

## D3. Landing copy: use the stronger, now-true wording

- **Date:** 2026-12-07
- **Decision:** Use the stronger data and secrets wording on the landing page.
- **Rationale:** Both claims are now true in code (webhook secrets encrypted by migration v7
  and at write time; export and erasure cover every user- and project-owned collection), so
  the weaker wording undersold what the product does.
- **What changed:**
  - Re-verified against code: `core/encryption.py` `encrypt_field` is used for the GitHub
    token, BYOK LLM key and TOTP secret (`api/auth.py`) and webhook signing secrets
    (`api/webhooks.py`, decrypted only in `services/webhook.py`); Forge API keys keep only a
    SHA-256 hash (`api/api_keys.py`); `api/gdpr.py` export and `delete_user_data_cascade`
    cover projects, builds, agent runs and history (audit logs anonymised, not deleted).
  - `frontend/src/components/landing/landingContent.ts`, FAQ "What happens to my code and
    data?": now reads "Your GitHub token, your own LLM API key, your 2FA secret and webhook
    signing secrets are encrypted at rest; Forge API keys are stored only as hashes. Export
    everything in your account, or delete your account and all of its projects, builds, agent
    runs and history, at any time." No em dashes; no layout or CSS change.
  - `docs/marketing/LANDING_CLAIMS_VERIFICATION.md`: both rows marked **Used**.
  - `frontend/src/pages/LandingPage.test.tsx`: new test pins both sentences and checks the
    FAQ has no em dashes.
- **How to reverse:** Restore the previous FAQ answer from git history (commit before this
  one) and set the two claims rows back to the "Suggested stronger copy" note. Reverse it if
  any secret starts being stored in plaintext or the erasure cascade stops covering a
  collection (`tests/test_gdpr_coverage.py` guards the latter).

## D4. Purge scope: include initiatives and deployments

- **Date:** 2026-12-07
- **Decision:** When a soft-deleted project is purged after the retention window, also remove
  the initiatives linked to it (with their initiative-keyed children) and its deployment
  records. Deployments that may still be running are not deleted: their records are kept and
  flagged, and the project row stays soft-deleted until they are torn down, so a later run
  finishes the purge.
- **Rationale:** Initiatives and deployment records belong to the project and outlived it.
  Deleting the record of a deployment that is still running would lose the only pointer to
  infrastructure someone has to tear down.
- **What changed:**
  - `backend/api/gdpr.py` `purge_project_data`:
    - Initiatives whose `project_ids` contains only this project are deleted, with their
      sprints, sprint children (`_SPRINT_COLLECTIONS`), initiative children
      (`_INITIATIVE_COLLECTIONS`: PRDs, epics, stories, tasks, releases, PRD and initiative
      comments and approvals, agent executions, ...) and initiative-keyed decision log
      entries: the same inventory the account-erasure cascade uses. An initiative that also
      links other projects is kept and only unlinked from this one.
    - Deployments with status `failed` or `cancelled` are deleted. Any other status
      (`pending`, `building`, `deploying`, `live`, or unknown) is treated as possibly live:
      the record is kept, `purge_blocked_reason: "live deployment"` and `purge_blocked_at`
      are set, a warning is logged on every run, and one `audit_logs` entry
      (`project_purge_blocked`, actor `system:project-purge`) is written the first time.
    - If any deployment blocks, the project's other data is still purged but the projects
      row is kept (still soft-deleted); `counts["deployments_blocked"]` reports it.
  - `backend/services/project_purge.py`: returns a new `blocked` list next to `purged` and
    logs a warning naming the blocked projects. The next daily run retries them; once the
    deployment is cancelled (`DELETE /deployments/{id}`), the purge completes.
  - Tests in `backend/tests/test_project_purge.py`: initiatives and children purged (shared
    initiative only unlinked); finished deployments purged; live deployment kept, flagged,
    audited once and project row retained; later run after teardown completes the purge.
- **How to reverse:** Remove the `_purge_project_initiatives` and `_purge_project_deployments`
  calls from `purge_project_data` and the `deployments_blocked` check before the projects row
  delete, drop the `blocked` handling in `services/project_purge.py`, and revert the tests.
  Flagged deployment records can be found with `{"purge_blocked_reason": "live deployment"}`.
