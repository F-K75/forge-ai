---
name: ml-feature-pipelines
version: 1.0.0
domain: data_engineering
description: Building training datasets and feature pipelines for ML with point-in-time correctness, no leakage, and online/offline consistency.
keywords: [feature store, feature pipeline, feature engineering, training dataset, point-in-time, label leakage, data leakage, feast, training-serving skew, model features]
dependencies: [etl-pipeline-design]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Compute features once with the same code for training and serving, join them point-in-time so no future data leaks into training, and version every dataset.

## Checklist
- [ ] Define the prediction time and label for each example precisely.
- [ ] Join features as of the prediction time (point-in-time joins) to prevent leakage.
- [ ] Exclude features derived from the label or from post-outcome events.
- [ ] Share feature computation code between batch training and online serving.
- [ ] Version training datasets with the code and source snapshots that produced them.
- [ ] Split train/validation/test by time for temporal problems.
- [ ] Monitor feature distributions in serving versus training for skew.
- [ ] Document each feature: definition, owner, freshness, and null handling.
- [ ] Backfill historical feature values reproducibly.
- [ ] Validate feature freshness before scoring.

## Pitfalls
- Random splits on time-series data that leak the future into training.
- Reimplementing features in the serving path and getting different values.
