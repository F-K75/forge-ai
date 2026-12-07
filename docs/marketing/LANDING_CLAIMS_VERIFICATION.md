# Landing page claims: verification

Checked 2026-11-27 against the code on `claude/nice-thompson-2qjp9a`. Copy lives in
`frontend/src/components/landing/landingContent.ts` (stats, steps, plans, FAQ) plus the
feature cards in `FeatureCarousel.tsx`, the lifecycle band in `ProofSection.tsx`, the hero in
`LandingHero.tsx` and the pricing footnote in `PricingSection.tsx`. Paths below are relative
to `backend/` unless they start with `frontend/` or `docs/`.

Verdicts: **True** = kept. **Partial** = reworded to what the code does. **False** = removed
or replaced.

## Product facts (STATS, hero, feature cards)

| Claim | Verdict | Evidence | Action |
|---|---|---|---|
| 104 skills in the engine | True | 104 `skills/*/SKILL.md` directories | Updated from 40 |
| 9 skill domains | True | `core/skill_engine.py:27` (`SkillDomain`, 9 members) | Kept |
| Skills routed by task, permissions checked | True | `core/skill_engine.py:634` (`route_for_task`), `:47` (`SkillPermissionError`) | Kept |
| 9 cloud model providers | False (8) | `core/llm/router.py:1320-1402` registers Anthropic, OpenAI, OpenRouter, Gemini, Groq, Together, Mistral, Azure OpenAI. The audit's "9" counts Ollama, which is self-hosted | Stat now 8, note "Plus Ollama, vLLM and LiteLLM"; FAQ and feature card say eight |
| Self-hosted models via Ollama, vLLM, LiteLLM | True | `core/llm/router.py:1376-1386`, `providers/openai_compatible.py:1-10`, `core/config.py:40-54` | Kept |
| Budgets, rate limits, circuit breakers | True | `core/llm/router.py:17-20`, `core/llm/budget_manager.py`, `rate_limiter.py`, `circuit_breaker.py` | Kept |
| 5 protocols live / 13 planned | Partial (stale) | `api/protocols.py`: MCP `:291`, MCP Apps `:252`, AG-UI `:161`, A2UI `:314`, A2A `:426`, and AI SDK UI stream `:196` (6 with adapters). 13 is the full scope in `docs/VISION_IMPLEMENTATION_AUDIT.md:35-44`, not "planned" on top of the live ones. MCP Apps and A2UI are partial implementations | Stat now `6/13` "Protocols with adapters / in scope"; AI SDK UI added to hero list and feature card |
| Agents: Product Lead, Architect, Designer, engineers, DevOps, Security, QA, Release | True | `core/agent_kernel.py:128-356` (`ORG_BLUEPRINT`) | Kept |
| Governance: "approval gates, a full audit trail and sandboxed worktrees" | Partial | Gate is opt-in: `require_delivery_approval: bool = False` (`core/agent_kernel.py:566`; UI default `frontend/src/components/MultiAgentKernelPanel.tsx:366`). Audit log covers recorded actions (`core/audit.py`), not every step. Git worktrees are off: `WorktreeManager(enable_git_worktrees=False)` (`core/execution_sandbox.py:493`), so tasks get isolated directories | "Optional approval gates, an audit log and isolated workspaces per task" |
| Memory: "company memory, every run starts where the last left off" | Partial | Knowledge fabric is project-scoped (`core/knowledge_fabric.py:7`, `:323`), fed into runs (`core/agent_kernel.py:1133`, `:1521`), persisted and hydrated at startup (`api/enterprise.py:38-48`, `main.py:172-174`). Not organisation-wide | "persist as project memory" |
| Hero: "stops for your approval where it matters" | Partial | Gate is opt-in (above) | "can stop for your approval" |

## Lifecycle steps (STEPS, ProofSection)

| Claim | Verdict | Evidence | Action |
|---|---|---|---|
| Plan: you review the plan before any code is written | Partial | Plan approval exists (`api/initiatives.py:597`, PRD approvals `:664-690`) but builds are not blocked on it | "You can review and approve the plan before any code is written" |
| Build: each engineer works in its own sandboxed git worktree | Partial | Per-task lease (`core/execution_sandbox.py:104-160`) but in `isolated_dir` mode by default (`:493`) | "its own isolated workspace" |
| Verify: "Nothing merges unverified"; type checks, tests and reviews on every change | Partial | Allowlisted profiles only: `python_syntax`, `security_hygiene`, `python_unittest`, `containerized_python_syntax` (`core/execution_sandbox.py:362`), run when a task returns a profile and files (`core/agent_kernel.py:2130-2146`). No type checker. Repair loop: `max_repair_rounds: int = 2` (`:565`). Forge has no merge step | Title "Every change gets checked."; body names syntax, tests and a security scan, plus a repair round |
| Ship: waits at the gate; decision goes to audit log and company memory | Partial | Gate opt-in (`core/agent_kernel.py:566`, `:1204-1219`); gate decisions are audit-logged (`api/kernel.py:327-370`); the run outcome, not the gate decision, goes to the decision log (`core/agent_kernel.py:2291`) | Title "Ship behind an optional approval gate."; body says what is recorded where |
| ProofSection Ship: "Verified changes wait at an approval gate ... full audit trail" | Partial | As above | "Checked changes can wait at an approval gate, and every decision is written to the audit log." |

## Pricing (PLANS, PricingSection)

| Claim | Verdict | Evidence | Action |
|---|---|---|---|
| No credit card required to start | True | Register takes email, name, password only and grants `free_credits` (`api/auth.py:371-390`); Google sign-up the same (`api/auth.py:1220`); first build unmetered (`api/builds.py:133-155`); no Stripe/Razorpay/Cashfree call before a paid upgrade (`api/billing.py:285-300` is checkout only). `trial_ends_at` is never set at signup (`core/models.py:130`), so the trial check (`api/builds.py:92`) does not fire. Building does require a verified email (`api/builds.py:100-105`) | Kept |
| Free: 10 credits at signup, first build free, 1 project | True | `core/config.py:167`, `api/billing.py:80-96`, `api/builds.py:133-155`, project limit enforced `api/projects.py:114-117` | Kept |
| Standard $20/mo, $200/yr, 100 credits/mo; Pro $50/mo, $500/yr, 750 credits/mo | True (fixed) | Prices `core/config.py:163-169`, `api/billing.py:97-129`, yearly = 10x monthly (`:103`, `:119`). Plan credits are now granted on activation and on every paid renewal: Stripe `checkout.session.completed` + `invoice.payment_succeeded` (`api/billing.py` `_grant_credits_for_stripe_invoice`), Razorpay `subscription.activated`/`subscription.charged` (`api/razorpay.py` `_grant_razorpay_plan_credits`), Cashfree `SUBSCRIPTION.ACTIVATED`/`SUBSCRIPTION_PAYMENT_SUCCESS` (`api/cashfree.py`). Each grant is one `plan_credit_grants` ledger row with a unique `grant_id` per provider invoice/period/payment (`core/billing/plan_credits.py`), so retried webhooks never double-grant. Annual plans grant 12 months up front. Per Terms 6.2, unused plan credits expire at each monthly renewal (annual plans and credit packs never expire). Tests: `tests/test_plan_credit_grants.py` | Kept |
| BYOK on Pro | True | Enforced for Pro and Enterprise, Anthropic or OpenAI-compatible only (`api/auth.py:930-955`) | FAQ now says "Pro and Enterprise" and which providers |
| Credit packs available any time | True | `api/billing.py:153-158`, `:597` | Kept |
| Enterprise custom credit volume | True | `api/billing.py:130-150` (`custom_pricing`) | Kept |
| Unlimited projects / All agents / support tiers | True / not code-checkable | `max_projects: -1` (`api/billing.py:111`, `:128`); support levels are an operational promise | Kept |

## FAQ

| Claim | Verdict | Evidence | Action |
|---|---|---|---|
| Agents plan as a task graph, build in parallel, verify, prepare releases; visible live | True | Kernel waves/DAG (`core/agent_kernel.py`), AG-UI stream (`api/protocols.py:161`) | Kept |
| Approval gates in front of merging or deploying; sandboxed git worktrees; nothing touches main until approved | Partial | Gate opt-in and before delivery only (above). Agents never push: the only push is the user-triggered `POST /deployments/github/push` (`api/deployments.py:450`), which defaults to `main` (`:106`). No git worktrees by default | Rewritten: agents never push on their own, opt-in delivery gate, gate decisions audit-logged, isolated workspace per task |
| Nine cloud providers incl. 8 named | False (8) | See providers row | "eight cloud providers (...)" |
| Pro plans can bring their own API keys | Partial | Pro and Enterprise; Anthropic or OpenAI-compatible only (`api/auth.py:930-955`) | Reworded |
| Secrets are encrypted at rest | Partial | `core/encryption.py` (Fernet, dedicated `FIELD_ENCRYPTION_KEY`, rotation in `docs/FIELD_ENCRYPTION_KEY_ROTATION.md`) is used for GitHub token (`api/auth.py:397`, `:928`), BYOK LLM key (`:955`), TOTP secret (`:624`) and initiative prompt/goals/risks and PRD fields (`api/initiatives.py:33-75`). Forge API keys are SHA-256 hashed (`api/api_keys.py:41`). Outgoing webhook signing secrets are Fernet-encrypted at rest too (`api/webhooks.py:73`), decrypted only by the delivery worker when signing (`services/webhook.py:52`); existing plaintext rows are encrypted in place by migration v7 (`core/migrations.py:200`). The secret is shown once at creation and never listed | **Used** (re-verified 2026-12-07, `docs/DECISIONS.md` D3): "Your GitHub token, your own LLM API key, your 2FA secret and webhook signing secrets are encrypted at rest; Forge API keys are stored only as hashes." Re-check: every write of `github_token` (`api/auth.py` register and profile update), `llm_api_key` and `totp_secret` goes through `encrypt_field`; webhook secrets are written encrypted (`api/webhooks.py`) and decrypted only in `services/webhook.py` `signing_secret`; API keys keep only `key_hash` (`api/api_keys.py`) |
| Export or delete project data at any time | Partial (account-level) | `GET /gdpr/export` (`api/gdpr.py:553`) streams every user- and project-owned collection, including kernel runs/traces, knowledge and repository-memory nodes, semantic chunks, project-keyed decision log entries, plans, A2A tasks, MCP/A2A audit logs and the Forge OS sessions, messages, turns, surfaces, workspaces, events and attachment metadata; credential hashes, signing secrets and tokens are scrubbed. `DELETE /gdpr/delete` (`delete_user_data_cascade`, `:373`) erases the same set; security audit logs (`audit_logs`, `mcp_audit_logs`, `a2a_audit_logs`) are kept but anonymised. `tests/test_gdpr_coverage.py` fails if any collection in the backend is neither covered nor listed in `GDPR_EXEMPT_COLLECTIONS` (`:153`) with a reason. Deleting a single project is still a soft delete (`api/projects.py:220`) | **Used** (re-verified 2026-12-07, `docs/DECISIONS.md` D3): "Export everything in your account, or delete your account and all of its projects, builds, agent runs and history, at any time." Re-check: `delete_user_data_cascade` (`api/gdpr.py`) deletes projects, builds, build files, messages, kernel runs/traces, `agent_executions`, decision log, initiatives and their children; security audit logs are kept but anonymised, which "history" does not contradict |
| Company memory scoped to your organisation | False (project) | `core/knowledge_fabric.py:7`, `:323` | "scoped to each project" |
| Self-host with Docker Compose and Kubernetes (API, workers, MongoDB, Redis) | True | `docker-compose.yml`, `docker-compose.prod.yml`, `k8s/*.yaml`; MIT `LICENSE` | Kept |
| Credits: every plan includes a monthly allowance | False for Free | Free is a one-time grant (`core/config.py:167`); paid plans' monthly allowance is granted on activation and renewal (pricing row) | "Free accounts get 10 credits at signup and their first build free; paid plans include a monthly allowance" |
| Yearly = ten months; Enterprise custom volume; credit packs | True | `api/billing.py:103`, `:119`, `:130-158` | Kept |
| Unused plan credits expire at renewal; credit packs never expire; yearly grants twelve months up front | True | `core/billing/plan_credits.py` (expiry cap = previous monthly grant, skipped for annual grants and plan changes), matching `TERMS_OF_SERVICE.md` 6.2. Owner decision 2026-12-07 to keep this behaviour (`docs/DECISIONS.md` D1). The Billing page top-up modal said pack credits "roll over indefinitely across active cycles"; reworded so it cannot be read as plan credits rolling over | Added to the credits FAQ: "unused plan credits expire when the plan renews. You can buy credit packs at any time, and they never expire" |

## Open issues found (not marketing copy)

1. ~~**Monthly plan credits are never granted** (pricing row).~~ Fixed: granted on activation and each paid renewal for Stripe, Razorpay and Cashfree, idempotent per billing event.
2. ~~GDPR export/delete misses kernel runs, memory nodes, project-keyed decision log entries, semantic chunks and MCP audit logs.~~ Fixed: see the export/delete row.
3. ~~Outgoing webhook signing secrets are stored unencrypted.~~ Fixed: encrypted at rest, migration v7 encrypts existing rows.
4. `docs/VISION_IMPLEMENTATION_AUDIT.md` is stale: it says vLLM/LiteLLM and the AI SDK UI stream do not exist, but both do now.
