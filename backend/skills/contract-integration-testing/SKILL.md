---
name: contract-integration-testing
version: 1.0.0
domain: quality_engineering
description: Verifying service and API boundaries with consumer-driven contracts, schema-based tests, and real-dependency integration tests.
keywords: [contract test, contract testing, pact, consumer-driven, integration test, api test, schemathesis, response schema, testcontainers, provider verification]
dependencies: [automated-qa-verification]
permissions: [read_repo, run_tests]
departments: [quality, engineering]
---
Prove that services agree on their contracts and that code works against real dependencies, without needing a full end-to-end environment for every check.

## Checklist
- [ ] List service boundaries and which consumers depend on each response field.
- [ ] Write consumer-driven contracts (Pact) or schema assertions for each consumer's needs.
- [ ] Verify provider builds against all published consumer contracts in CI.
- [ ] Run property/schema-based API tests (Schemathesis) against the OpenAPI spec.
- [ ] Use Testcontainers or docker compose for real databases and queues in integration tests.
- [ ] Test error contracts too: status codes, error body shape, pagination edges.
- [ ] Reset dependency state between tests; use unique ids to avoid collisions.
- [ ] Keep integration tests in a separate, parallelizable job from unit tests.
- [ ] Version contracts with the API; block deploys that break a live consumer.
- [ ] Record which contract versions are deployed in each environment.

## Pitfalls
- Mocking the database in 'integration' tests and missing real query bugs.
- Contracts that assert the whole response, failing on harmless additive fields.
