---
name: code-review-practices
version: 1.0.0
domain: software_engineering
description: Reviewing pull requests for correctness, risk, and maintainability with actionable, prioritized comments.
keywords: [code review, pull request review, pr review, review comments, reviewer, diff review, nitpick, request changes, review checklist]
dependencies: []
permissions: [read_repo]
departments: [engineering, architecture, quality]
---
Review a change for what can break first (correctness, data, security, compatibility), then clarity; label every comment by severity so authors know what blocks merge.

## Checklist
- [ ] Read the PR description and linked issue; restate the intended behavior before reading code.
- [ ] Check the diff size; ask to split PRs over ~400 changed lines or mixing refactors with behavior changes.
- [ ] Trace each changed code path for unhandled errors, null/empty inputs, and off-by-one boundaries.
- [ ] Verify new or changed behavior has tests that fail without the change.
- [ ] Look for data risk: migrations, deletes, writes without ownership checks, unbounded queries.
- [ ] Check public contracts (API shapes, events, config keys) for backward compatibility.
- [ ] Flag secrets, debug logging of user data, and disabled security checks.
- [ ] Prefix comments with severity (blocking / should / nit) and suggest concrete code.
- [ ] Ask questions instead of asserting when intent is unclear.
- [ ] Approve only once blocking comments are resolved and CI is green.

## Pitfalls
- Spending the review on style the linter should enforce while missing a logic bug.
- Rubber-stamping large diffs because they are too big to read.
