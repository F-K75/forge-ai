# Multi-worker verification (real MongoDB + Redis, two workers)

Until this pass, durable kernel gates, cross-worker AG-UI fan-out, OS stream
fan-out and the idempotency unique indexes had only been tested against
in-memory fakes. This run checked them against a real MongoDB and a real Redis
shared by **two backend worker processes**, with no LLM keys configured.

## Setup

| Piece | What ran |
|---|---|
| MongoDB | 9.0.8 (ubuntu2404 tarball, from the `run-forge-locally` skill), throwaway dbpath in the session scratchpad, port 27027 |
| Redis | system `redis-server` (started by the script on port 6390, `--save ""`, no AOF) |
| Workers | two `uvicorn` processes, A on 8101 and B on 8102, same Mongo and Redis |
| App | `scripts.integration.deterministic_app:app`: `main.app` unchanged except the kernel's task executor is a deterministic stub (sleeps 0.4s, returns a canned artifact). Everything else (gates, leases, AG-UI broker, OS runtime, webhooks, indexes) is production code. OS turns hit the real LLM router and fail with `llm_unavailable`, which still produces a full event sequence. |
| Schema | `run_migrations()` (v1-v8) and `ensure_os_indexes()` before the workers start |

The tool is `backend/scripts/integration/multiworker_check.py`. pytest never
collects it (`scripts/integration/conftest.py` ignores the folder).

## Results

All four checks pass after the fixes below. Final run:

| # | Check | Result |
|---|---|---|
| 1a | Run started on A with a delivery gate. Gate approved on B while A's executor is parked | PASS. B answers `resumption=live_elsewhere`. A picks the decision up from Mongo and the run completes. |
| 1b | A SIGKILLed while the run waits at the gate, A restarted, the 15s lease allowed to lapse, then approved on B | PASS. B answers `resumption=resumed`, rebuilds the run from Mongo and finishes it. Wave 0 is not re-executed (`finished_at` unchanged). |
| 1c | Concurrent approve@A + approve@B, and approve@A + reject@B | PASS. Exactly one non-idempotent winner each time. The loser gets an idempotent 200 (same decision) or a 409 (conflicting decision). The persisted gate and the run's final status match the winner. |
| 1d | Reject on B while the executor is on A | PASS. The run ends `partial_failure`, `t_rel` is `blocked` and the gate is persisted as `rejected`. A later approve gets 409. |
| 2a | AG-UI `/protocols/agui/runs/{id}/stream` on B (and A), run executing on A | PASS. B receives every event published after it subscribed, in A's order, with strictly increasing ids and no duplicates. Event identity is kernel event + origin timestamp + payload. |
| 2b | Redis stopped for 3s mid-run, then restarted | PASS. A's local stream delivers all 146 events with no gaps. B misses the events published while Redis was down (pub/sub is not durable; expected). Its listener reconnects and B receives the rest of the run up to `kernel_run_completed`, with no duplicates and ids in order. |
| 3a | OS session stream open on B, turn posted on A | PASS. `turn.started` .. `turn.failed` arrive live on B in seq order. |
| 3b | Disconnect, run another turn, reconnect on B with `Last-Event-ID` | PASS. Replay starts at exactly `Last-Event-ID + 1`, with no gap and no duplicate. |
| 4a | Cashfree webhooks (signed with a test secret, `CASHFREE_WEBHOOK_SECRET`): 8x activation, 8x first payment, 8x renewal, each set fired concurrently at A and B | PASS. One activation grant, one absorbed first-payment row and one renewal grant. The balance moves by one period's allowance. |
| 4b | 6 concurrent `POST /os/sessions/new/turns` with one `client_turn_id`, split across A and B | PASS. Every response names the same session/turn. There is one `os_turns` document and one visible session. |
| 4c | Several Razorpay/Cashfree-shaped subscriptions and credit purchases (no Stripe id), plus a duplicate Stripe subscription id | PASS. The non-Stripe rows coexist and the Stripe duplicate is rejected. The legacy index has been dropped by migration v8. |

## Bugs found and fixed

1. **Plan-credit renewal never expired an untouched allowance**
   (`core/billing/plan_credits.py`, commit `fix(billing): renewal expiry ...`).
   The expiry is a compare-and-swap on `users.credits`. When the whole previous
   grant was unused, the expiry exactly cancels the new grant, so the update is
   `$inc: 0`. Real MongoDB reports that as `modified_count == 0`. The CAS read
   that as a lost race, retried 10 times, and then granted without expiring,
   which gave the user +100 credits on every untouched renewal (any provider).
   The fix checks `matched_count`.
   - Test: the `tests/test_plan_credit_grants.py` fake now reports
     `modified_count` the way MongoDB does. A new test,
     `test_stripe_renewal_with_whole_grant_unused_expires_it`, covers the case,
     and the existing Razorpay/Cashfree renewal tests now catch it too.
2. **Unique Stripe-id indexes collided on non-Stripe rows**
   (`core/database.py`, `core/migrations.py` v8, commit `fix(db): Stripe-id unique indexes ...`).
   `subscriptions.stripe_subscription_id` and
   `credit_purchases.stripe_payment_intent_id` had plain unique indexes, and
   MongoDB indexes a missing field as `null`. As a result, the second
   Razorpay/Cashfree subscription or credit purchase in the whole database
   failed with E11000. Both indexes are now partial (unique only where the id
   is a string). Migration v8 creates the partial index and drops the legacy
   `<field>_1` index on existing databases.
   - Test: `tests/test_optional_unique_indexes.py` uses a fake that enforces
     unique and partial indexes the way MongoDB does.
   - Deploy note: on an existing database, `_ensure_indexes` briefly creates
     the partial index alongside the legacy one before the migration drops the
     legacy index. That works on MongoDB 9.0, as verified here. MongoDB
     releases that reject two indexes on the same key with different partial
     filters would fail index provisioning until the legacy index is dropped.

The check script also surfaced two client-side details. Neither is a server bug,
but integrators should know about them:

- The server keeps **one CSRF token per session**: fetching a new token
  replaces the old one. Concurrent requests from one session must therefore
  share a token.
- AG-UI pub/sub is **not durable**. A worker that is only listening misses
  events published while Redis is down. It recovers afterwards, but it does not
  backfill those events. The executing worker's own stream is unaffected.

## How to rerun

```bash
# 1. a throwaway mongod (any MongoDB; this run used 9.0.8). Never point it at real data.
mkdir -p "$SCRATCH/mw/mongo-data"
"$SCRATCH/qa-mongo-install/bin/mongod" --dbpath "$SCRATCH/mw/mongo-data" \
  --port 27027 --bind_ip 127.0.0.1 --logpath "$SCRATCH/mw/mongod.log" --fork

# 2. the check (starts/stops its own redis-server on 6390 and both workers)
cd backend
MW_LOG_DIR="$SCRATCH/mw/logs" python scripts/integration/multiworker_check.py   # or --only 1,4

# 3. stop mongod
"$SCRATCH/qa-mongo-install/bin/mongod" --dbpath "$SCRATCH/mw/mongo-data" --shutdown
```

Environment overrides: `MW_MONGODB_URL` (default
`mongodb://127.0.0.1:27027/forge_mw`; the app always uses the `forge`
database), `MW_REDIS_PORT`, `MW_PORT_A`, `MW_PORT_B`, `MW_TASK_DELAY` and
`MW_LOG_DIR`. The script exits non-zero if any check fails. It stops every
process it started, and Redis runs without persistence, so no `dump.rdb` is
written. Check 1 takes about 30s because it waits out the 15s executor lease
after the simulated crash. A full run takes about a minute.

After the fixes, `cd backend && python -m pytest -q -p no:cacheprovider` gives
2195 passed, 19 skipped.
