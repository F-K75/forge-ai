---
name: llm-classification-labeling
version: 1.0.0
domain: ai_engineering
description: Building LLM-based classifiers and labeling pipelines for intent detection, tagging, and triage with measured precision and recall.
keywords: [classifier, classification, intent detection, labeling, zero-shot, confusion matrix, precision, recall, sentiment, auto-tagging, triage label]
dependencies: [llm-evaluation-harness]
permissions: [read_repo, write_code]
departments: [engineering, quality]
---
Define labels a human could apply consistently, measure the classifier on a labeled set with per-class precision and recall, and give it an explicit 'other/unsure' escape hatch.

## Checklist
- [ ] Write label definitions with positive and negative examples; make them mutually exclusive or explicitly multi-label.
- [ ] Label a gold set from real data, with two annotators on a sample to measure agreement.
- [ ] Include an 'other' or 'unsure' class and route it to humans.
- [ ] Constrain output to the label enum with structured output.
- [ ] Report per-class precision, recall, and a confusion matrix, not just accuracy.
- [ ] Pick thresholds per class based on the cost of false positives versus false negatives.
- [ ] Try a cheaper model or embeddings + logistic regression once the gold set exists.
- [ ] Monitor label distribution drift in production.
- [ ] Sample production predictions for periodic human review and add errors to the gold set.
- [ ] Version the label set; migrations to new labels need relabeling plans.

## Pitfalls
- Overlapping label definitions that make the model look random.
- Class imbalance hiding a near-zero recall on the rare, important class.
