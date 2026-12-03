---
name: data-governance-lineage
version: 1.0.0
domain: data_engineering
description: Establishing data ownership, cataloging, lineage, classification, and access policies across datasets and pipelines.
keywords: [data governance, lineage, data lineage, data catalog, data ownership, data steward, data classification, column-level, openlineage, access policy, dataset owner]
dependencies: [data-quality-contracts]
permissions: [read_repo]
departments: [engineering, quality]
---
Every dataset needs an owner, a classification, documented lineage, and an access policy, all maintained as code alongside the pipelines that produce it.

## Checklist
- [ ] Assign an owner and steward to each important dataset.
- [ ] Classify datasets and columns by sensitivity (public, internal, confidential, PII).
- [ ] Register datasets in a catalog with descriptions, freshness, and owners.
- [ ] Capture lineage automatically from orchestration and SQL (OpenLineage, dbt).
- [ ] Apply access policies by classification: row/column masking for sensitive fields.
- [ ] Grant access via groups and roles; review grants periodically.
- [ ] Use lineage for impact analysis before changing or deprecating a table.
- [ ] Define retention per classification and enforce deletion.
- [ ] Log access to sensitive datasets for audit.
- [ ] Track governance coverage (owned, classified, documented) as a metric.

## Pitfalls
- A catalog filled once and never updated, so nobody trusts it.
- Sensitive columns copied into derived tables without inheriting their classification.
