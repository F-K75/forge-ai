# Forge OS backend security review

Scope: `backend/api/os.py`, `backend/core/os/**`, `backend/core/os_capabilities/**` and the validators in
`backend/core/os_contracts.py`, reviewed against the security model in [ARCHITECTURE.md](ARCHITECTURE.md) and
[PHASE2_DECISIONS.md](PHASE2_DECISIONS.md). The review started from `ad034eb`. It also covers the backend items
the [independent review](INDEPENDENT_REVIEW.md) assigned here: B-1, B-3, S-1, S-2, S-6 and S-11.

Every fixed finding has a regression test that failed before its fix. Most are in
`backend/tests/test_os_security_review.py`; B-3 is in `backend/tests/test_os_events_seq_race.py`. Each fix is a
separate commit. Line numbers refer to the code after the fix.

## Findings

| ID | Severity | Description | Location | Status | Test |
|---|---|---|---|---|---|
| OS-SEC-1 | High | **JSON dataset DoS.** Column discovery used list membership, which is O(keys²). It ran on the event loop, so a single 5 MB upload with about 350k distinct keys pinned a worker for minutes. `data.analyze` also built a rows × keys grid before cutting it to 30 columns (gigabytes of memory). | `core/os/attachments.py:186-198`, `core/os_capabilities/data_analyze.py:141-157` | Fixed | `test_sec1_attachment_dataset_with_many_keys_is_rejected_fast`, `test_sec1_data_analyze_with_many_keys_is_bounded` |
| OS-SEC-2 | Low | **Deep JSON nesting crashes the upload.** Deeply nested JSON raises `RecursionError`, not `ValueError`, so `POST /v1/os/attachments` returned an unhandled 500. | `core/os/attachments.py:182`, `core/os_capabilities/data_analyze.py:133` | Fixed | `test_sec2_deeply_nested_json_dataset_is_a_validation_error` |
| OS-SEC-3 | Medium | **Query and Path limits skipped in-process.** When a handler called a route in-process, `call_endpoint` checked scalar inputs by type only. The limits declared with `Query(le=…)` / `Path(max_length=…, pattern=…)` were ignored, so a caller could send `per_page=10⁷` or `limit=10⁷` (unbounded DB reads) or an id that breaks the declared pattern. | `core/os_capabilities/invoke.py:164-176` | Fixed | `test_sec3_query_and_path_constraints_are_enforced_in_process` |
| OS-SEC-4 | Medium | **Project id smuggling.** The registry authorised `CapabilityInvocation.project_id`, but handlers pass `input.project_id` on to the route. A caller could pass the descriptor's role check (`kernel:run`, `deploy`, `project:write`) on a project they own, then act on a team project where they are only a viewer. Example: starting kernel runs. The registry now refuses a mismatched `input.project_id` (422). With no top-level project, the project named in the input is the one authorised. | `core/os/capability_registry.py:385-390`, `core/os/actions.py:151-159` | Fixed | `test_sec4_input_project_id_cannot_differ_from_the_authorised_project` |
| OS-SEC-5 | Medium | **No limit on SSE streams.** SSE had no per-user connection cap and no limit on connects. Each stream holds a queue of up to 1000 events and polls Mongo every heartbeat for up to 30 minutes. Now: 8 concurrent streams per user per worker (429 beyond that) and 60 connects per minute (Redis-backed). **Follow-up (slot leak):** a closed tab kept its slot for up to 30 minutes, so after repeated use new streams got 429 until a restart. Behind the app's `@app.middleware("http")` layers, `request.is_disconnected()` never reports a disconnect, and uvicorn (ASGI 2.4) silently drops writes to a closed socket, so the stream ran until `STREAM_MAX_SECONDS`. Streams now wait on `receive()` for `http.disconnect` in a watcher task and end at once (`core/sse.py:until_disconnected`, also used by the AG-UI and AI SDK run streams, which have no cap but held a broker subscriber). The slot is released in the response's `finally` (`GuardedStreamingResponse`), however it ends: disconnect, cancellation, error, or a body that never started. The counter is in-process per worker, so a crashed worker takes its counts with it; the Redis connect counter is a fixed window with expiry. The cap still counts live streams and the connect rate limit is unchanged. | `api/os.py:273-345`, `core/sse.py`, `api/protocols.py:163-235`, `core/os/limits.py:23` | Fixed | `test_sec5_stream_connections_are_capped_per_user`, `test_sec5_stream_connects_are_rate_limited`, `test_sec5_dropped_stream_releases_its_slot_within_a_heartbeat`, `test_sec5_cap_still_applies_to_live_concurrent_streams`, `tests/test_sse_disconnect.py` |
| OS-SEC-6 | Medium | **Audit log lost the caller's IP and user agent.** In-process route calls received a synthetic `Request`, so every `record_audit_log` entry written through the OS logged IP and user agent `forge-os`. That covered project delete, API-key revoke, and admin credit and flag changes. The OS routes now pass a copy of the request that carries the client address and the user-agent and forwarding headers, but no cookies and no `Authorization`. | `core/os_capabilities/invoke.py:98-123`, `core/os/actions.py:139-145`, `api/os.py` | Fixed | `test_sec6_audit_context_carries_the_callers_ip_and_user_agent` |
| OS-SEC-7 (= review S-6) | Low | **A surface could pre-confirm a destructive action.** Server-authored `event.context` overrides client context, so a stored surface whose context carried `_confirmed: true` would run a `requires_confirmation` action on one click. The reserved key is now removed from server context, so confirmation can only come from the client request. | `core/os/actions.py:207-213` | Fixed | `test_sec7_surfaces_cannot_pre_confirm_destructive_actions` |
| OS-SEC-8 | Low | **Prompt fence breakout.** Prompt text could close the `<user_request>` fence in the intent classifier, and attachment text could close the `<attachment>` fence in text answers, so the rest would read as instructions. Fence tags in untrusted text are now escaped. Privilege is unaffected: the planner re-checks every capability server-side (see below). | `core/os/common.py:66-75`, `core/os/intent.py`, `core/os/executors.py:118-124` | Fixed | `test_sec8_prompt_cannot_close_the_user_request_fence`, `test_sec8_attachment_text_cannot_close_the_attachment_fence` |
| OS-SEC-9 | Low | **Library search ignored MFA.** `system.capability_library.search` listed admin-only capabilities to users who had the admin flag but no MFA. Everywhere else, admin means the flag and MFA. | `core/os_capabilities/handlers.py:238-241` | Fixed | `test_sec9_library_search_hides_admin_capabilities_without_mfa` |
| OS-SEC-10 | Low | **Pub/sub events not validated.** Events received over Redis pub/sub went to SSE queues without validation. Anything that could publish on `os:session:*` reached the client, and a malformed event broke the stream when it was framed. These events are now contract-validated, like `emit`. | `core/os/events.py:153-180` | Fixed | `test_sec10_pubsub_events_are_contract_validated` |
| OS-SEC-11 | Medium | **Dataset parsing blocked the event loop.** Parsing a 5 MB / 50k-row dataset takes about 2.5 s of CPU. It ran on the event loop in the upload, the turn builder and the `data.analyze` handler, stalling every request and stream on that worker. It now runs in `asyncio.to_thread`. | `core/os/attachments.py:293, 341`, `core/os_capabilities/install.py:57`, `core/os_capabilities/handlers.py:489` | Fixed | `test_sec11_dataset_parsing_runs_off_the_event_loop` |
| B-3 (review) | High | **A live subscriber could permanently miss an event.** `emit` allocates the seq and appends the event in two separate steps. When a later seq was published first, the gap catch-up read an empty batch, returned at once, and the missing seq was skipped for good. With an upper bound, an empty or short batch now counts as a hole, and holes are waited for up to 2 s (`HOLE_WAIT_SECONDS`). | `core/os/events.py:332-372` | Fixed | `test_b3_concurrent_emitters_do_not_lose_an_event_for_a_live_subscriber` |
| B-1 (review) | High (functional) | **13 a2ui capabilities had no surface.** Surfaces were only built for 5 template ids. The other a2ui capabilities fell through to `open_capability` (an empty placeholder). They now plan as `render_surface`. A generic builder runs one read-only action per capability from an explicit allow-list: never destructive, never one that needs confirmation, never one that spends budget (benchmarks use `view`, not `run`). The action goes through `CapabilityRegistry.invoke`, so authorisation is unchanged, and the result is the handler's own surface. A refusal, or a capability that needs a project, gets an explanatory notice instead. | `core/os/planner.py:27-51, 210`, `core/os/executors.py:418-476` (+ `render_surface`) | Fixed | `test_b1_a2ui_capabilities_render_a_surface_from_their_read_action` (13 cases), `test_b1_project_scoped_capability_without_project_explains_instead_of_dead_end`, `test_b1_read_surface_still_goes_through_authorisation` |
| S-1 (review) | Medium (functional) | **Legacy run surfaces had fixed ids.** They kept deterministic ids (`a2ui_gate_{gate_id}` …), but `os_surfaces` ids must be globally unique. A second session, or another org member, monitoring the same run got the "couldn't display" fallback. A fresh id is now minted for each emission. | `core/os/legacy_a2ui.py:83-92`, `core/os/executors.py:658-659` | Fixed | `test_s1_two_sessions_monitoring_one_run_both_get_its_panels` |
| S-2 (review) | Medium | **Duplicate sessions from concurrent retries.** Two concurrent identical `sessions/new/turns` retries each created a session and a turn. A unique partial index on `(user_id, client_turn_id)` for `via_new` turns now stops this. The losing request returns the winner's `TurnAccepted` and soft-deletes its own empty session. | `core/os/indexes.py:44-49`, `core/os/sessions.py:254-272`, `core/os/turns.py:93-99` | Fixed | `test_s2_concurrent_new_session_retries_create_one_session` |
| S-11 (review) | Low | **A refused approval used up the plan step.** `os.plan.approve` marked the step decided before checking `kernel:run`, so a user who was refused could never retry once they had permission. It now checks permission first, then claims the step. | `core/os/executors.py:722-740` | Fixed | `test_s11_refused_plan_approval_does_not_consume_the_step` |
| OS-SEC-12 | Medium | **Viewers can start runs over REST.** Outside this scope, `api/kernel.py` `start_kernel_run` (and `create_kernel_plan`) only call `_assert_project_access`, which is read access. So an org **viewer** can start kernel runs over REST and spend the project's budget. The OS layer now blocks this path (OS-SEC-4 plus the `kernel:run` write-role check), but the REST route does not. **Suggested fix:** require a write role, or `can_decide_project_gates`, in `start_kernel_run`. `api/deployments.py` and `api/builds.py` already scope to the owner. | `api/kernel.py:41-45, 167` | Fixed: `start_kernel_run` and `cancel_kernel_run` now require a write role (owner/admin/member) via `has_project_write_access`; `create_kernel_plan` stays read-only because planning has no side effects | `test_kernel_gate_decisions.py::test_viewer_cannot_start_or_cancel_kernel_runs` |
| OS-SEC-13 | Info | **`billing:manage` is not checked by the registry.** The registry's `check_permissions` did not recognise `billing:manage`, so it passed. It now has a real check: personal billing is limited to the caller's own billing account (a named account must be theirs), and org-scoped billing (an `org_id` in the invocation, or a live subscription attributed to an org) needs the org owner or admin role. | `core/os/capability_registry.py:check_permissions` | Fixed | `test_billing_manage_*` (`tests/test_os_capability_registry.py`) |

## Verified (no change needed)

- **Tenant isolation.** Every session, message, turn, surface, workspace and attachment read filters on
  `user_id`, and a foreign id returns 404. Stream replay (`after_seq` / `Last-Event-ID`) reads the log filtered on
  `session_id` and `user_id`. Actions require a stored surface, owned by the caller in that session, that offers
  that action on that component.
- **Route dependencies.** The only dependencies used by the 170 handler targets are `get_current_user`, which
  resolves to the already-authenticated user, and `admin_required`, which runs as written, flag plus MFA (checked
  by walking every target's signature). Admin-only capabilities also re-apply `admin_required`. `user_id`,
  `org_id` and `role` fields in input reach routes exactly as they would over HTTP, and the routes check them.
  Rate limits inside routes are keyed by user id, so they still apply.
- **CSRF.** OS POST routes go through the global middleware. In-process calls do not cross HTTP, so they do not
  need it.
- **LLM steering.** The intent output is checked against the schema, and its capability ids against the registry.
  The planner then re-checks visibility (admin flag plus MFA, plan) and permissions server-side. The LLM never sees
  admin capabilities unless the caller is an admin with MFA. Starting a kernel run from a prompt always needs an
  `os.plan.approve` click, which is re-authorised.
- **Generated surfaces.** Every message is capped at 512 KB, components at 200, and each component is checked
  against the closed catalog (unknown components and props are dropped). Data models are capped at 2 MB. Placements
  may only reference the caller's own surfaces.
- **Attachments.** Content-Length is required and capped, the size is enforced while streaming, the extension and
  declared MIME type come from an allow-list, binary images and PDFs are checked by magic number, filenames are
  stripped of paths and control characters, and archives are never accepted, so zip bombs are not a concern.
- **Models catalog.** Returns provider and model names, tier and public prices only (test
  `test_models_catalog_is_secret_free`). Generic result surfaces strip secret-looking keys.
- **Feature flag.** `require_os_shell` gates the whole router (404 when off), and a flag-lookup failure means off.

## Residual risks

- **Client-side confirmation.** `_confirmed` is still set by the client. It is a UX safeguard against misclicks
  and LLM-built flows, not an authorisation boundary. The user is already authorised for the action.
- **Per-worker stream cap.** The stream cap counts per worker. With N workers a user can hold 8 × N streams. The
  connect rate limit is shared across workers.
- **Old events after a hole.** B-3 waits up to 2 s per hole. An append delayed longer than that, such as a stalled
  Mongo write, is still skipped for that subscriber. Fully serialising allocate and append per session would need a
  transaction.
- **Forged events from Redis.** Anyone who can publish to Redis can still inject well-formed events or reorder
  live events. Redis is a trusted component: keep AUTH and TLS on, and treat the log as the source of truth on
  reload.
- **Streams outlive revoked access.** A stream is authorised once on connect and keeps running for up to
  30 minutes after the session is deleted or access is revoked.
- **No `/builds` rate-limit zone in the OS.** OS actions get the OS action limit (60/min), not the stricter legacy
  `/builds` zone (5/min). `/v1/builds` also falls in the general zone.
- **Large datasets still cost CPU.** A 5 MB / 50k × 100-cell CSV still costs about 200 MB of RAM and 2.5 s of CPU
  in a thread. Uploads are limited to 20 per minute per user.
- **Index needs re-running where v6 already ran.** The S-2 index (`os_turns_user_client_new`) is added through
  `ensure_os_indexes`. Any database where migration v6 already ran needs `ensure_os_indexes` run again.
