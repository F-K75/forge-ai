---
name: property-based-fuzz-testing
version: 1.0.0
domain: quality_engineering
description: Finding edge-case bugs with property-based tests and fuzzing that generate inputs automatically and shrink failures.
keywords: [property-based, hypothesis, fast-check, fuzz, fuzzing, invariant, quickcheck, generative test, shrinking, atheris]
dependencies: [unit-test-design]
permissions: [read_repo, run_tests]
departments: [quality, engineering]
---
State invariants that must hold for all inputs and let a generator search for counterexamples; keep every found failure as a permanent regression example.

## Checklist
- [ ] Pick targets with clear invariants: parsers, serializers, math, state machines, validators.
- [ ] Write properties: round-trip (decode(encode(x)) == x), idempotence, ordering, conservation.
- [ ] Use Hypothesis or fast-check strategies that match the real input domain.
- [ ] Compare against a simple reference implementation (oracle) where possible.
- [ ] Let the tool shrink failures; record minimal examples with @example or regression tests.
- [ ] Fuzz parsers and file handlers with coverage-guided fuzzers (Atheris, libFuzzer).
- [ ] Bound example counts in CI and run longer fuzz campaigns nightly.
- [ ] Seed and persist the example database so failures reproduce.
- [ ] Check for crashes, hangs, and excessive memory, not only wrong answers.
- [ ] Triage findings into bugs, spec gaps, or invalid generators.

## Pitfalls
- Properties that restate the implementation and therefore always pass.
- Filtering generators so aggressively that edge cases are never produced.
