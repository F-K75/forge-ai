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
