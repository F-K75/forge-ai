---
name: zero-downtime-migrations
version: 1.0.0
domain: data_engineering
description: Changing production database schemas and large tables without downtime using expand-contract, online migrations, and safe backfills.
keywords: [zero-downtime, zero downtime, online migration, expand and contract, expand-contract, alembic, lock timeout, table rewrite, rename column, dual write, schema change]
dependencies: [database-schema-modeling]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Split every risky schema change into backward-compatible steps (expand, migrate, contract) deployed separately, so old and new code both work at every moment.

## Checklist
- [ ] Classify the change: additive, rename, type change, constraint, or drop.
- [ ] Expand first: add new columns/tables nullable or with defaults that do not rewrite the table.
- [ ] Deploy code that writes to both old and new shapes (dual write) and reads the old.
- [ ] Backfill in small batches with throttling, progress tracking, and resumability.
- [ ] Switch reads to the new shape behind a flag; verify with comparisons.
- [ ] Contract last: drop old columns only after no deployed code uses them.
- [ ] Set lock and statement timeouts on migration sessions.
- [ ] Create indexes concurrently/online where the database supports it.
- [ ] Test migrations against a production-sized copy to measure duration and locks.
- [ ] Write down rollback for each step before running it.

## Pitfalls
- A single migration that renames a column while old pods are still serving traffic.
- Adding a NOT NULL column with a default that rewrites a huge table under lock.
