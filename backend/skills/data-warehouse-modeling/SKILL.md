---
name: data-warehouse-modeling
version: 1.0.0
domain: data_engineering
description: Modeling analytics warehouses with star schemas, fact and dimension tables, slowly changing dimensions, and clear grain.
keywords: [data warehouse, dimensional model, star schema, fact table, dimension table, slowly changing, scd, data mart, kimball, bigquery, snowflake, grain]
dependencies: [database-schema-modeling]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Declare the grain of every fact table first, conform shared dimensions, and model history explicitly so analytics answers stay stable as source systems change.

## Checklist
- [ ] Start from business questions and the processes that generate the facts.
- [ ] Declare the grain of each fact table in one sentence (one row per ...).
- [ ] Separate facts (measures, foreign keys) from dimensions (descriptive attributes).
- [ ] Conform shared dimensions (customer, date, product) across marts.
- [ ] Choose SCD type per attribute: overwrite (1) or versioned history (2).
- [ ] Use surrogate keys for dimensions; keep natural keys for lineage.
- [ ] Layer the warehouse: staging -> intermediate -> marts, with naming conventions.
- [ ] Partition and cluster large facts by date and common filters.
- [ ] Document every model and column; expose docs to analysts.
- [ ] Test uniqueness of keys and referential integrity in the build.

## Pitfalls
- Mixed-grain fact tables that double-count when joined.
- Overwriting dimension attributes and silently rewriting historical reports.
