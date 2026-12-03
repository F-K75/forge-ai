---
name: api-versioning-compatibility
version: 1.0.0
domain: software_engineering
description: Evolving public APIs and schemas without breaking existing clients, using versioning, deprecation, and contract checks.
keywords: [api versioning, versioning, breaking change, backward compatib, deprecat, sunset header, v2 endpoint, schema evolution, openapi diff, client compatibility]
dependencies: [api-hardening]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Treat every published field, route, and status code as a contract; add instead of change, deprecate with a date, and detect breaking diffs in CI.

## Checklist
- [ ] List consumers of the API (frontend, mobile, partners, other services) and their upgrade cadence.
- [ ] Classify the change: additive (safe), behavioral (risky), or breaking (rename, removal, type change, new required field).
- [ ] Prefer additive changes: new optional fields, new endpoints, tolerant readers.
- [ ] For unavoidable breaks, introduce a new version (path or header) and keep the old one working.
- [ ] Mark deprecated routes with Deprecation and Sunset headers and document the removal date.
- [ ] Diff the OpenAPI spec in CI and fail on breaking changes unless explicitly approved.
- [ ] Keep enum handling tolerant: clients must accept unknown values.
- [ ] Measure traffic on deprecated versions before removing them.
- [ ] Version event and message schemas too, not just HTTP routes.
- [ ] Write a migration note with before/after examples for each breaking change.

## Pitfalls
- Renaming a JSON field because it reads better, breaking every cached mobile client.
- Removing a deprecated version on schedule while a major customer still calls it.
