---
name: agent-approval-gates
version: 1.0.0
domain: agent_engineering
description: Designing human approval gates and autonomy levels for agents so risky, costly, or irreversible actions wait for sign-off.
keywords: [approval gate, human approval, sign-off, approval queue, approval workflow, autonomy level, pause for approval, dry-run, permission prompt, irreversible action]
dependencies: [agent-tool-design]
permissions: [read_repo]
departments: [engineering, architecture]
---
Classify every agent action by blast radius, let low-risk actions run, and pause high-risk ones with a clear dry-run preview a human can approve or reject.

## Checklist
- [ ] Inventory agent actions and rate each by reversibility, cost, data exposure, and external visibility.
- [ ] Define autonomy levels (suggest only, act with approval, act and report) and assign actions to them.
- [ ] Gate deletes, payments, external messages, deploys, and permission changes by default.
- [ ] Show approvers a dry-run preview: exact action, target, diff, and estimated cost.
- [ ] Persist pending approvals so the run can resume after hours or a restart.
- [ ] Expire stale approvals and re-validate state before executing an approved action.
- [ ] Record who approved what and when in an audit log.
- [ ] Let approvers edit parameters or reject with a reason the agent can act on.
- [ ] Batch low-risk approvals to avoid approval fatigue.
- [ ] Test that gated actions cannot be reached through an ungated tool path.

## Pitfalls
- Approval prompts so frequent and vague that humans click approve without reading.
- Executing an approved action against state that changed since the preview.
