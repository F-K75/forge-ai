---
name: long-running-agent-workflows
version: 1.0.0
domain: agent_engineering
description: Running long-lived or scheduled agent workflows durably, with resumable steps, heartbeats, and crash recovery.
keywords: [long-running, durable execution, temporal, resumable, background agent, scheduled agent, heartbeat, workflow engine, crash recovery, step checkpoint]
dependencies: [agent-memory-state]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Model long agent runs as a durable workflow of idempotent steps whose state is persisted after each step, so a crash or deploy resumes rather than restarts.

## Checklist
- [ ] Split the run into named steps with explicit inputs and persisted outputs.
- [ ] Make each step idempotent and keyed so replays do not duplicate side effects.
- [ ] Checkpoint workflow state after every step to durable storage.
- [ ] Use a workflow engine (Temporal, durable queues) or a state machine table rather than in-memory loops.
- [ ] Emit heartbeats; detect and reclaim runs whose worker died.
- [ ] Set per-step and total-run timeouts and budget limits (tokens, cost, wall time).
- [ ] Support pause, resume, and cancel from outside the run.
- [ ] Version workflow definitions so in-flight runs finish on the version they started.
- [ ] Surface progress (current step, ETA, last error) to users.
- [ ] Test by killing workers mid-step and confirming correct resume.

## Pitfalls
- Keeping run state only in process memory, losing hours of work on deploy.
- Non-idempotent steps that send duplicate emails after a resume.
