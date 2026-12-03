---
name: bug-reproduction-reporting
version: 1.0.0
domain: quality_engineering
description: Turning vague bug reports into minimal, reliable reproductions with clear expected versus actual behavior and regression tests.
keywords: [bug report, repro steps, reproduce, minimal reproduction, git bisect, bisect, expected vs actual, regression window, steps to reproduce, severity]
dependencies: []
permissions: [read_repo, run_tests]
departments: [quality, engineering]
---
A bug is not understood until it reproduces on demand; shrink it to the minimal case, find when it started, and capture it as a failing test before fixing.

## Checklist
- [ ] Collect environment details: version/commit, browser/OS, account, feature flags, time.
- [ ] Write numbered steps, expected result, and actual result with logs or screenshots.
- [ ] Reproduce locally or in staging; if not reproducible, capture traces from production.
- [ ] Shrink the case: remove steps and data until the bug disappears, then restore the last one.
- [ ] Find the regression window with git bisect against a scripted check.
- [ ] Assess severity (data loss, security, blocked workflow, cosmetic) and affected users.
- [ ] Write the failing automated test first, then fix.
- [ ] Link the report, test, and fix commit together.
- [ ] Check for the same pattern elsewhere in the codebase.
- [ ] Verify the fix in the environment where it was reported.

## Pitfalls
- Fixing what you think the bug is without ever reproducing it.
- Closing as 'cannot reproduce' without gathering environment details.
