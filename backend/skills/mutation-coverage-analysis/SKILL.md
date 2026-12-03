---
name: mutation-coverage-analysis
version: 1.0.0
domain: quality_engineering
description: Measuring test effectiveness with diff coverage, branch coverage, and mutation testing to find code that tests do not really check.
keywords: [mutation testing, mutation test, mutmut, stryker, diff coverage, branch coverage, coverage gap, coverage report, untested code, test effectiveness]
dependencies: [automated-qa-verification]
permissions: [read_repo, run_tests]
departments: [quality, engineering]
---
Coverage tells you what ran, mutation testing tells you what was checked; gate on diff coverage for new code and use mutation scores to find weak tests in critical modules.

## Checklist
- [ ] Enable branch coverage, not just line coverage.
- [ ] Gate PRs on diff coverage for changed lines (e.g. 80%) rather than a global number.
- [ ] Exclude generated code and trivial boilerplate explicitly in config.
- [ ] List critical modules (auth, billing, permissions) and target them for mutation testing.
- [ ] Run mutation tools (mutmut, Stryker, PIT) on those modules nightly, not on every PR.
- [ ] Review surviving mutants and add assertions that kill them.
- [ ] Mark equivalent mutants as ignored with a reason.
- [ ] Track coverage and mutation score trends per module.
- [ ] Use coverage gaps to prioritize tests, not to write assertion-free tests for numbers.
- [ ] Report results in the PR so reviewers see untested branches.

## Pitfalls
- Chasing 100% line coverage with tests that assert nothing.
- Running full mutation testing on every PR and making CI unusably slow.
