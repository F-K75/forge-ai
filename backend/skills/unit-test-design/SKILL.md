---
name: unit-test-design
version: 1.0.0
domain: quality_engineering
description: Writing fast, isolated, readable unit tests with the right use of fixtures, mocks, and parametrization.
keywords: [unit test, unit tests, mocking, mock object, test double, stub, parametriz, arrange-act-assert, test isolation, pytest fixture, monkeypatch]
dependencies: [automated-qa-verification]
permissions: [read_repo, run_tests]
departments: [quality, engineering]
---
Test behavior through public interfaces, mock only at process boundaries, and make each test fail for exactly one reason with a name that says what broke.

## Checklist
- [ ] Name tests after behavior (test_rejects_expired_token) rather than method names.
- [ ] Structure each test as arrange-act-assert with one logical assertion focus.
- [ ] Test through public functions; avoid asserting on private internals.
- [ ] Mock only external boundaries (network, clock, filesystem, randomness), not your own collaborators.
- [ ] Use parametrization for input tables instead of copy-pasted tests.
- [ ] Cover edge cases: empty, null, max size, unicode, negative numbers, duplicates.
- [ ] Keep fixtures small and local; avoid deep shared fixture chains.
- [ ] Inject time and randomness so tests are deterministic.
- [ ] Keep the unit suite under a few seconds per module so it runs on every save.
- [ ] Check the test fails when the production line it guards is broken.

## Pitfalls
- Mocks that mirror implementation details so every refactor breaks tests.
- Tests with no assertions that pass as long as nothing throws.
