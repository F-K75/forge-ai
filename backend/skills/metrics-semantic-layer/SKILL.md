---
name: metrics-semantic-layer
version: 1.0.0
domain: data_engineering
description: Defining business metrics once in a semantic or metrics layer so dashboards, notebooks, and APIs report the same numbers.
keywords: [semantic layer, metrics layer, metric definition, metric definitions, single source of truth, dbt metrics, cube.dev, metricflow, window function, conflicting numbers]
dependencies: [data-warehouse-modeling]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Every important metric gets one owned, versioned definition in code (filters, time grain, joins) that all consumers query, so 'why do these dashboards disagree' stops being a weekly question.

## Checklist
- [ ] Inventory key metrics and find where definitions already conflict.
- [ ] Write each definition in code: measure, filters, time grain, entity, and owner.
- [ ] Encode exclusions explicitly (test accounts, refunds, internal users).
- [ ] Implement in a semantic layer (dbt metrics/MetricFlow, Cube, LookML) or a governed SQL view.
- [ ] Point dashboards and APIs at the layer instead of raw tables.
- [ ] Version definitions and announce changes with before/after numbers.
- [ ] Add tests comparing metric outputs to known reference values.
- [ ] Use window functions carefully for running totals and retention; document partitions.
- [ ] Certify metrics and mark uncertified ones visibly.
- [ ] Review metric catalog quarterly and deprecate unused ones.

## Pitfalls
- Copy-pasted SQL in every dashboard with slightly different filters.
- Changing a definition silently and breaking historical comparisons.
