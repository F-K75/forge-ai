# Forge OS: independent review

**Reviewed:** `ad034eb` ("feat(os): wire capability layer into shell, registry and schema sync") · **Date:** 2026-11-28 ·
**Scope:** `docs/os/*`, `frontend/src/os/**`, `frontend/src/App.tsx`, `backend/api/os.py`, `backend/core/os/**`,
`backend/core/os_capabilities/**`, `backend/core/os_contracts.py`, `shared/os-schemas/**`.
The review was read-only: no source, test or config file was changed. Reproduction scripts were run from a scratch
directory outside the repo.

## Verdict in one paragraph

The contract layer is in good shape. The schemas, TypeScript, Pydantic and the three schema copies agree, the vendored
A2UI v1.0 schemas are byte-identical to the published package, and the messages real producers emit are valid
official v1.0. The kernel (sessions, seq, replay, lease, idempotency, server-side validation) is carefully built, and
every regression suite I ran is green. Four things block an "every capability is reachable and works" claim.
(1) 13 of the 71 capabilities route to a placeholder window with nothing in it, from every entry point.
(2) Rejecting a gate, and every other confirm-required action whose name doesn't look destructive, always fails from a
generated surface.
(3) A live subscriber can permanently miss an event when two writers emit into the same session.
(4) A restored session renders differently from the live one. The demo fake hides (2) and (4), because it uses
different action names and never restores from snapshots. That makes the Playwright suite, which runs against the
fake, weaker evidence than it looks.

## Tests and checks I ran

| Check | Result |
|---|---|
| `npx tsc --noEmit` (frontend) | exit 0 |
| `npx vitest run` (frontend, all) | **92 files, 746 tests passed** |
| `npx vitest run src/os` | 18 files, 285 tests passed |
| `npx eslint src/os src/App.tsx` | 0 errors, 17 warnings (react-refresh only) |
| `npx vite build` | ok. `OsHome` chunk 377.95 kB min / 79.16 kB gzip (under the 500 kB gzip CI budget) |
| `python -m pytest -q -p no:cacheprovider` (backend, all) | exit 0: **2067 passed, 19 skipped** |
| `pytest tests/test_os_*.py` | 635 passed |
| `pytest tests/test_os_contracts.py tests/test_os_a2ui_conformance.py` | 170 passed |
| `python scripts/sync_os_schemas.py --check` | exit 0 (all copies byte-identical) |
| Vendored A2UI schemas vs `@a2ui/web_core@0.16.1` tarball | tarball sha256 matches the README. `agent_to_renderer.json`, `renderer_to_agent.json` and `common_types.json` are **byte-identical** |
| Reviewer spot-check: real producer output vs official v1.0 | `data_analyze.analyze_dataset`, `models_compare.compare_surface`, `result_surface` (table and key/value), `message_surface`, `text_fallback_surface` and `legacy_surface_to_messages(build_a2ui_surfaces_for_run(run))`. After the server sanitizer: **0 errors** |
| Reviewer spot-check: Forge catalog document vs official `catalog_definition.json` | **2 errors**: `$defs.anyComponent` and `$defs.anyFunction` are required and missing (see S-8) |
| Reviewer spot-check: Pydantic field and required-set parity vs JSON Schema (33 models) | 0 mismatches |
| Reviewer repro: two concurrent emitters into one session (B-3) | **fails**: the live subscriber receives `[2]` (plus heartbeats at seq 2). Seq 1 is never delivered |
| Playwright `tests/os-shell.spec.ts` | **not run**: no browser here, and the spec targets demo (fake) mode |

## Findings

Severity: **Blocker** = an acceptance criterion or a stated invariant is broken. **Should-fix** = a real defect or
risk to fix before the default flip. **Nice-to-have** = quality or maintainability.

### Blockers

**B-1. 13 capabilities have no renderable path: prompt, palette and library all end in a placeholder.**
- `capabilities.json` gives 17 capabilities `renderer.kind: "a2ui"`. The planner renders surfaces only for the 5 ids
  in `SURFACE_CAPABILITIES` (`backend/core/os/planner.py:25`). Everything else becomes `open_capability`
  (`planner.py:209-212`), which emits a bare `surface.placed{capability_id}` with a `cap_…` id and no surface
  (`backend/core/os/executors.py:462-466`).
- On the client, `placeSurface` (`frontend/src/os/shell/sessionController.ts:134-141`) opens a `capability` window.
  `resolveCapabilityRenderer` returns `null` for every non-`component` renderer
  (`frontend/src/os/capabilities/renderers.tsx:322-324`), so `WindowContent` shows `CapabilityHint`: "Ask for it in the
  prompt and Forge builds it" (`frontend/src/os/shell/WindowContent.tsx:173-185, 229`). That is the same path that just
  failed, so the user goes round in a circle.
- The palette and library call `openCapability(c.id)` directly (`osPalette.tsx:122`, `CapabilityLibrary.tsx:69`), so
  they hit the same placeholder.
- Confirmed with the rules classifier. These prompts all resolve to `open_capability` on an a2ui capability:
  - "Show the decision log" → `plan.decisions`
  - "What do the agents remember…" → `agents.memory`
  - "Run the benchmark suite" → `agents.benchmarks`
  - "Show the trace for run 7" → `agents.traces`
  - "Who is overloaded?" → `agents.workload`
  - "Show pending execution plans" → `plan.plans`
  - "Invite a teammate" → `account.organization`
  - "Refer a friend" → `account.referrals`
  - "Show funnel and retention" → `admin.analytics`
  - "Search the knowledge base" → `data.retrieval`
  - "Why did we build …" → `agents.product_lead`
  - "Who may use which models?" → `governance.policy`
  - Also affected: `agents.repo_memory`, and `system.notifications`, which the header bell still covers.
- The server side is ready: 170 handlers cover every declared action except `chat.answer.answer` and
  `system.sessions.*`, which use REST. Nothing calls the read actions to build a first surface.
- The test suite pins the gap instead of catching it: `capabilities.test.ts:70` asserts `null` for a2ui capabilities,
  and no test opens one.
- **Fix:** for an a2ui capability, have the planner emit `render_surface` by invoking its read action (`list`, `view`,
  `browse` and so on) through `registry.invoke` and placing the `result_surface` it returns. Make
  `openCapability(...)` from the palette or library post a turn with `source: "explicit"` (or call `/invoke` with
  the session) instead of opening an empty capability window. Add one test per a2ui capability: "opening it yields a
  surface".

**B-2. Confirm-required actions whose names don't look destructive always fail from generated surfaces, including
"Reject gate".**
- The server refuses a `requires_confirmation` action unless the context carries `_confirmed: true`
  (`backend/core/os/capability_registry.py:380-385`). That becomes a `rejected` `action.result`
  (`backend/core/os/actions.py:224-227`).
- The client adds `_confirmed` only after the confirm dialog (`frontend/src/os/shell/OsHome.tsx:390-395`). It shows the
  dialog only when the component passes `destructive`, the risk is high or critical, the name matches
  `DESTRUCTIVE_ACTION` (`frontend/src/os/genui/actions.ts:69`: delete, remove, destroy, drop, purge, revoke, reset,
  wipe, terminate, uninstall), or `isDestructive` says so. `OsHome` never passes `isDestructive` (`OsHome.tsx:229-235`).
- `ApprovalCard` dispatches reject without a hint (`frontend/src/os/genui/registry/status.tsx:163`), and
  `governance.approvals.reject` is `requires_confirmation: true`. **Rejecting a kernel gate from the OS always fails**
  with "This action requires explicit confirmation".
- The same applies to every confirm-required action outside the regex:
  - `build.history.rollback`
  - `agents.org.retire`
  - `agents.kernel_run.cancel` and `reject_gate`
  - `plan.initiative.overview.regenerate` and `cancel`
  - `plan.initiative.integrations.disconnect`
  - `plan.plans.reject`
  - `account.billing.cancel` and `downgrade`
  - `account.security.mfa_disable`
  - `admin.health.rollback_prompt_version`
- The demo fake uses other action names (`gate.approve` and `gate.reject`, `fakePlanner.ts:411-412`) and never checks
  for confirmation, so demo-mode Playwright can't see this.
- **Fix:** have `GenUIProvider` take `isDestructive = (name) => descriptor action requires_confirmation`, built from
  `registry.resolve_action_name` logic over `useCapabilities()`. Mark ApprovalCard reject as destructive. Add a live
  contract test that posts every confirm-required action without `_confirmed` and expects the client to have
  prompted.

**B-3. Concurrent emitters into one session can make a live subscriber skip an event for good.**
- `SessionEvents.emit` allocates `seq` and then appends in two steps (`backend/core/os/events.py:270-272`).
- Suppose writer A allocates 1, and writer B allocates 2 and publishes first. The subscriber sees seq 2 with
  `last = 0` and calls `_catch_up(upto=1)` (`events.py:315-318`). `read_after` returns an **empty** batch, and
  `_catch_up` returns at once (`events.py:339-340`). The "wait once for a hole" logic only runs when the batch is
  non-empty. The subscriber yields 2 and sets `last = 2`, so seq 1 is dropped even after it is persisted
  (`events.py:313-314`).
- The client tracks `lastSeq`, so a reconnect with `Last-Event-ID: 2` doesn't recover it either.
- Concurrent writers exist in normal use:
  - the kernel → `agent.progress` bridge is a background task that keeps emitting after its turn ends
    (`executors.py:518-560`)
  - `/actions` emits while a turn runs
  - a cross-worker cancel emits `turn.completed`
- If the lost event is a `createSurface`, its later updates are ignored (`surfaceStore.ts:248-251`) until a full reload.
- Reproduced with the repo's own `tests/os_fakes.indexed_db`: delivered `[2]`, never `[1, 2]`.
- **Fix:** in `_catch_up` with an `upto`, treat "fewer rows than `upto - after`" as a hole and wait for it, bounded
  (for example 3 × 250 ms), before giving up. Alternatively, serialise `allocate + append` per session (a Mongo
  transaction, or append-with-allocated-seq retried until persisted before publish). Add the repro as a test.

**B-4. A restored session renders differently from the live one, and some restored items never resolve.**
- Live, non-inline placements become window chips (`sessionStore.ts:165-176`). The server saves **every** placed id in
  the assistant message's `surface_ids` (`executors.py:459, 466`). The restore path sets `placements: []`
  (`sessionStore.ts:251`) and `Thread` renders every `surface_ids` entry inline (`Thread.tsx:77-79`).
- After a reload:
  - A data analysis or model comparison that lived in a window now renders full-size inside the conversation.
  - `cap_…` ids from `open_capability` have no snapshot, so they show "Preparing view…" forever
    (`SurfaceView.tsx:94-99`).
  - The "Opened views" chips are gone.
- **Fix:** persist the placement (`presentation`, `capability_id`, `title`) with the message. This is an additive
  contract change, either `SessionMessage.placements?` or the placement in `StoredSurface`. Rebuild chips from it
  on restore, and never put `cap_` ids in `surface_ids`.

### Should-fix

**S-1. Surface ids are globally unique, but run-derived legacy surfaces use deterministic ids.**
- `os_surfaces` has a unique index on `surface_id` alone (`backend/core/os/indexes.py:33`). `apply` refuses a
  `createSurface` whose id already belongs to another session (`backend/core/os/sessions.py:402-404`).
- Legacy run surfaces use `a2ui_summary_{run_id}`, `a2ui_activity_{run_id}` and `a2ui_gate_{gate_id}`
  (`backend/core/protocol_gateway.py:1618, 1681, 1693`), and `legacy_surface_to_messages` keeps that id
  (`backend/core/os/legacy_a2ui.py:88`).
- Monitoring the same run from a second session, or by a second org member, gets the "couldn't display" fallback for
  those panels.
- **Fix:** namespace the id with the session (`f"{session_id}:{legacy_id}"`) or mint a fresh `srf_` id.

**S-2. `sessions/new/turns` idempotency fails under concurrent retries.**
- The duplicate check (`turns.py:50-53`) runs before session creation (`turns.py:64-71`). The unique index is
  `(session_id, client_turn_id)` (`indexes.py:41`).
- Two identical in-flight POSTs each create their own session and turn, and both succeed.
- **Fix:** add a unique partial index on `(user_id, client_turn_id)` where `via_new: true`, and insert the turn
  claim before creating the session (or delete the orphan session on `DuplicateKeyError`).

**S-3. The stream treats 401 as terminal, and nothing re-attaches.**
- `TERMINAL_STATUSES` includes 401 (`frontend/src/os/stream/osStreamClient.ts:72, 229`). The fetch sends neither
  `X-Refresh-Token` nor goes through the axios refresh path (`lib/api.ts:38-50`).
- `attachSession` short-circuits when the same session is "attached" even though its connection is closed
  (`sessionController.ts:172`).
- The server ends each SSE connection after 30 min (`events.py:42`). After token expiry the session's live stream
  stays dead until the user switches sessions or reloads.
- **Fix:** on 401, run one authenticated axios call (which refreshes) and retry once. On status `closed`, clear
  `attached` so the next `openSession` or focus re-attaches. Show the closed status in the UI.

**S-4. The data analysis filters do nothing.**
- `data.analyze` builds a `FilterBar` bound to `/filters/*` (`backend/core/os_capabilities/data_analyze.py:351-366`).
  `FilterBar` writes those values (`frontend/src/os/genui/registry/data.tsx:238-315`).
- `DataTable` reads `/rows` and only sorts and pages (`data.tsx:56-70`). The chart doesn't read filters either.
- `data.analyze.filter` is marked client-side (`handlers.py:738`), but no client code implements it. The owner example
  "window: Chart + DataTable + FilterBar" is cosmetic.
- **Fix:** add an optional `filters: {"@path"}` prop to `DataTable` and `Chart` (an additive catalog change) and
  filter client-side, or give `FilterBar` an `onChange` `Action` that calls the server `filter` handler.

**S-5. Workspace id mismatch on the first sync can make server persistence 404 forever.**
- The local default id is `ws_default` (`windowStore.ts:51`), and the server's is `wsp_…`.
- On first load the local copy wins when `local.updated_at > server.updated_at` and `server.version == 0`. That
  happens with a client clock ahead of the server, or a never-saved server workspace. Then
  `applyServer({...local, version})` keeps `id: "ws_default"` (`workspaceClient.ts:189-197`). Every `PUT
  /workspaces/ws_default` then 404s, which is not a 409, so it just stays dirty (`workspaceClient.ts:143, 157`).
- **Fix:** always adopt `server.id` (`{...local, id: server.id, version: server.version}`). Compare versions, not
  timestamps across machines.

**S-6. A server-authored action context can carry `_confirmed`.**
- Server context wins over client context (`actions.py:193`), and the registry pops `_confirmed` from the merged
  input (`capability_registry.py:380`).
- A stored surface whose `Action.event.context` contains `"_confirmed": true` would skip confirmation on one click.
  That surface could come from a future LLM-authored builder, the legacy adapter, or a WS-D builder.
- **Fix:** strip `_`-prefixed keys from event contexts in `sanitize_a2ui_message`, and read `_confirmed` only from the
  client part of the merge.

**S-7. Assistant Markdown is shown as raw text.**
- `text.completed` declares `format: "markdown"` (`executors.py:188`), but `Thread` renders `whitespace-pre-wrap` plain
  text (`Thread.tsx:72`). Users see raw `**`, `#` and code fences.
- ARCHITECTURE.md §Security 1 calls for the existing safe markdown path.
- **Fix:** render `format === "markdown"` with the existing sanitized markdown component (no raw HTML).

**S-8. The Forge Ember catalog is not a valid official A2UI v1.0 catalog document.**
- Validated against `catalog_definition.json` from the same `@a2ui/web_core@0.16.1` tarball, it fails with
  "`$defs.anyComponent` is a required property" and "`$defs.anyFunction` is a required property".
- The conformance test injects `anyComponent` at test time (`backend/tests/test_os_a2ui_conformance.py:39-40`), which
  hides this.
- Messages are conformant. Only the catalog document isn't, which matters if Forge ever publishes or negotiates the
  catalog.
- **Fix:** add `$defs.anyComponent` (a `oneOf` over the components) and an empty `anyFunction` to the canonical
  catalog. Vendor `catalog_definition.json` and assert the catalog validates.

**S-9. Demo fake and live backend have drifted.** These are the cases where the demo and its Playwright suite say
nothing about live behaviour:
- Action names: the fake uses `gate.approve` and `gate.reject`; live uses `governance.approvals.*`.
- Action results: the fake emits two `action.result`s, live emits one.
- Confirmation: the fake doesn't enforce it.
- Idempotency: the fake doesn't dedupe on `client_turn_id` (`fakeOsBackend.ts:252-267`).
- Chat with no key: the fake answers "Tell me a joke" with canned text, where live returns `turn.failed{llm_unavailable}`.
- Data: the fake shows fabricated revenue figures ("EMEA leads…") with no attachment (`fakePlanner.ts:47-60`), where
  live asks for a file.
- Validation: fake events skip `validateOsEvent` (`adapters/index.ts:45`).

**Fix:** generate the fake's events from the same shared fixtures the backend tests use, and run a small live-mode
Playwright pass (backend in no-key mode), as the Definition of Done requires.

**S-10. Kernel progress bridging is single-worker.**
- `bridge_kernel_run` subscribes to the in-process `AGUIStreamBroker` (`executors.py:524-528`). A run executing on
  another worker, or started before this worker subscribed, streams nothing into the OS log. Only the one-off
  `STATE_SNAPSHOT` arrives (`executors.py:615-619`).
- PHASE2_DECISIONS #8 says kernel events reach every worker through the OS log, but that only holds when the run
  executes on the bridging worker.
- **Fix:** bridge from the persisted kernel run, polling `kernel_runs`, or subscribe to the Redis channel the broker
  already publishes to (`forge:agui:run:{id}`).

**S-11. A plan step is marked decided before authorisation.**
- `approve_plan_step` pushes `approved_steps` (`executors.py:661-665`) before checking `kernel:run` (`executors.py:670-673`).
- A user who was refused, or who gains permission later, can never retry: "This step was already decided".
- **Fix:** check permissions first, then claim.

**S-12. Snapshot and live apply diverge in edge cases.**
- `updateDataModel` without `value`: the server sets `null` (`sessions.py:445`); the client removes the key
  (`surfaceStore.ts:280`).
- `-` in the middle of a pointer: the server accepts it (`sessions.py:339-341`); the client rejects it (`binding.ts:100`).
- Component caps: the server snapshot truncates cumulative components to 200 (`sessions.py:442`); the client allows
  1000 (`surfaceStore.ts:41`).
- Replaying from `last_seq` over a snapshot that already includes the latest message re-applies it (`os.py:331-336`
  reads `seq_counter` before surfaces). Re-applying is idempotent except for a `-` append, which duplicates.
- **Fix:** share one pointer and cap spec (a removal is `value` omitted, mapping to delete on both sides), and put
  the snapshot's `last_seq` on each `StoredSurface`.

### Nice-to-have

- **N-1. A cancel race can drop the terminal event.** `_finish` is not shielded. If `task.cancel()` lands after
  `turns.finish` but during `emit("turn.completed")` (`turns.py:124-132`), the follow-up `_finish("cancelled")` loses
  the atomic transition and emits nothing, so the client shows "running" until reload. Shield the whole `_finish`.
- **N-2. "Build me a site" is only partly done.** The matrix promises `build.new` → preview, code and deploy as a
  window group (fullscreen). The planner emits a single `open_capability` of the Launch page (`planner.py:209-212`).
- **N-3. Two embedding mechanisms for the same pages.**
  - `LegacyRouteWindow` captures navigation per window (`LegacyRouteWindow.tsx:88-127`).
  - Capability `component` renderers use `RouteScoped`, which lets links drive the real router
    (`renderers.tsx:57-71`).
  So "Show my projects" (a component renderer) and `/projects` (a legacy route) behave differently on click: a new
  window versus in-window navigation. Use one mechanism.
- **N-4. Dead code and stale shims.**
  - `executors.py` `DEFAULT_BUILDERS` for `data.analyze`, `models.compare` and `governance.approvals`
    (`executors.py:242-417`) are always overridden by `install.py:130-151` (about 150 lines).
  - `install.py:51-52` says "WS-C's runtime has no call site yet", but `get_capability_registry` calls it.
  - `sessionController.openCapability`'s `legacy_route` branch (`sessionController.ts:63-74`) can't run, because no
    descriptor uses `legacy_route` (54 `component`, 17 `a2ui`).
  - Two model catalogs: `core/os/models_catalog.py` and `core/os_capabilities/models_compare.model_catalog`.
- **N-5. Bundle.** The `OsHome` chunk is 378 kB min / 79 kB gzip. It statically includes `capabilities.json`
  (340 kB raw, `capabilities/catalog.ts:10`) with every input and output schema and API binding the client never
  uses. It also includes the full demo fake and planner even in live builds (`adapters/index.ts:25, 38`). Strip the
  client copy to renderer, entry and title fields, and `import()` the fake only when `!LIVE_MODE`.
- **N-6. Accessibility.**
  - Windows are always `role="dialog"` with `aria-modal={false}`, even maximised or fullscreen.
  - Focus is not restored to the opener on close (`WindowManager.tsx:133-140, 191-192`). ARCHITECTURE.md §Accessibility
    promises both.
  - Session delete uses `window.confirm` (`NavHistoryPanel.tsx:123`), not the Ember `ConfirmDialog`.
  - `vitest-axe` covers registry and composites, but not `OsHome`, `Composer`, `WindowManager` or `NavHistoryPanel`.
- **N-7. Test gaps.**
  - No unit tests for `OsHome` (URL sync), `Composer`, `WindowManager`, `LegacyRouteWindow`, `sessionController`,
    `osPalette` or `CapabilityLibrary`. Only their stores are tested.
  - Backend contract parity is example-based. Add the field and required-set parity check I ran (33 models, 0 drift
    today) as a permanent test.
  - Add the B-3 race as a test.
- **N-8. Small things.**
  - Browser history: state-to-URL always uses `replace` (`OsHome.tsx:103`), so Back leaves the app instead of closing
    or unfocusing windows.
  - A focused global legacy window also pins the URL, so the brand "home" button can't reach `/os` while it is in front
    (`OsHome.tsx:100-111`).
  - Pinned capabilities live in `uiStore` (`NavHistoryPanel.tsx:187`), not `WorkspaceState`, so they don't sync across
    devices.
  - The model tier rides in `ModelSelection.model` under `mode: "auto"` (`sessionController.ts:42-44`), a convention
    outside the contract. Add `tier` with an additive contract change.

## Architecture conformance

| Area | Assessment |
|---|---|
| Layers and seams | Conformant. All shell → engine, backend and capability dependencies go through `frontend/src/os/shell/adapters/index.ts`. The backend uses the `OsRuntime` container (`core/os/runtime.py`). WS-D plugs in through `register_action_handler` and `register_surface_builder` (`core/os_capabilities/install.py`). Ownership boundaries in IMPLEMENTATION_PLAN.md are respected in the tree |
| API surface | Every endpoint in the ARCHITECTURE.md table exists in `backend/api/os.py`, gated by the `os_shell` flag, user-scoped, with 404 on foreign ids |
| Event protocol | Closed envelope, contract-validated before persist (`events.py:265-269`) and re-validated on the client (`osStreamClient.ts:267`). Replay by `Last-Event-ID` / `after_seq`, heartbeats not stored, exactly one terminal event through the atomic `finish` (`sessions.py:277-289`). Exception: the ordering invariant breaks under concurrent writers (B-3) |
| Contracts (TS / Pydantic / JSON Schema) | No drift: sync check clean, drift and parity tests green, 0 field mismatches in my structural check. TS ↔ schema drift is caught only for typed literals in `contracts.test.ts`, which is acceptable |
| A2UI v1.0 | Messages: conformant (examples plus real producers; vendored schemas verified against the tarball). Catalog document: not conformant (S-8). Restricted profile enforced: no functions, `Action.event` only, server-side drop-and-log (`surface_validation.py`) plus client-side per-component validation (`surfaceStore.ts:134-151`) |
| Trust boundaries | No `dangerouslySetInnerHTML`, `eval` or `new Function` in `src/os/**`. Binding refuses `__proto__`, `constructor` and `prototype`. Clicks are authorised against the stored surface's own offered action plus server-authored context (`actions.py:183-193`). MCP Apps go through the sandboxed frame. Hardening gap: S-6 |

## Owner acceptance criteria

| Criterion | Verdict | Evidence |
|---|---|---|
| Prompt-first minimal home | **Pass** | `OsHome.tsx:310-354`: greeting, centred composer and 4 suggestions. Nav and history panel, account menu, bell and ⌘K in the header. No widgets |
| No default dashboard | **Pass** | `RootRoute` and `/demo` → `authenticatedHomePath()` = `/os` (`osRoutes.tsx:33-35`, `App.tsx:221-231, 701-704`). The Command Center appears only as a capability (`fleet.overview`) or deep link |
| Intent-driven UI, plain text when appropriate | **Partial** | All 9 owner examples route correctly (rules planner, no key). Chat stays text-only. But Markdown is shown raw (S-7), "build a site" isn't the promised group (N-2), and 13 intents land on an empty placeholder (B-1) |
| Every capability reachable | **Fail** | Palette, library, deep links and prompt all resolve, and every legacy route is covered (coverage test). But 13 of 71 capabilities have no renderer path (B-1) |
| Real interactions | **Partial** | Approve, forms, workflow save, model compare and legacy pages work. Gate reject and 13 other confirm-required actions always fail (B-2). Analysis filters do nothing (S-4) |
| Persistent multi-session workspaces | **Partial** | Server sessions, events, snapshots and the versioned workspace with a 3-way merge are solid. Restore diverges from live (B-4), the first-sync id can break persistence (S-5), and the stream can go dead after token expiry (S-3) |
| Trusted validation | **Pass** (with S-6 hardening) | Validated twice against shared, byte-identical schemas. Closed catalog, drop-and-log, text fallback |
| Regressions pass | **Pass** | tsc, 746 vitest, 2067 pytest, lint 0 errors and the build are all green. Playwright not run, and it covers demo mode only |
| OS feel | **Pass, rough edges** | Windows, panels, inline surfaces, tiling, minimise and maximise, keyboard map, per-window history, mobile sheets. Gaps: a11y (N-6) and browser Back (N-8) |

## Maintainability notes

- **Hotspots:**
  - `core/os_capabilities/handlers.py` (785 lines, 170 handlers in one module)
  - `core/os/executors.py` (740 lines: five executors, builders, the kernel bridge and built-in actions)
  - `shell/fake/fakePlanner.ts` (443 lines, a second planner)
  - `genui/surfaceStore.ts` (439 lines)

  Split `executors.py` into `executors/` (text, surface, agent, mcp) and drop its shadowed builders. Split
  `handlers.py` by capability group.
- **Duplication to retire:**
  - the demo planner vs the rules planner (S-9)
  - the two model catalogs (N-4)
  - the two page-embedding mechanisms (N-3)
- **Test quality:**
  - Strong at contracts and stores.
  - `capabilities.test.ts:70` asserts the B-1 dead end as expected behaviour.
  - The Playwright suite runs against a fake whose action names don't exist in live.
  - There is no test that a capability opened from the palette shows real content.
