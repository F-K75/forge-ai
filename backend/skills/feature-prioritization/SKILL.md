---
name: feature-prioritization
version: 1.0.0
domain: product_business
description: Prioritizing features and bets with explicit scoring (RICE, cost of delay, impact vs effort) and transparent trade-offs.
keywords: [prioritiz, rice score, ice score, moscow, impact vs effort, cost of delay, trade-off, now next later, opportunity sizing, what to build next]
dependencies: [prd-product-strategy]
permissions: [read_repo]
departments: [business, leadership]
---
Score candidate work against the current goal with a simple, consistent model, make the assumptions visible, and say clearly what will not be done.

## Checklist
- [ ] Anchor prioritization to one current objective or metric.
- [ ] Collect candidates with a problem statement and evidence, not just feature names.
- [ ] Score with one model consistently (RICE or impact/confidence/effort); write assumptions per score.
- [ ] Get effort estimates from engineering as ranges, not single numbers.
- [ ] Account for cost of delay, dependencies, and risk reduction value.
- [ ] Reserve explicit capacity for tech debt, bugs, and reliability.
- [ ] Publish the ranked list with a cut line and the reasons items fell below it.
- [ ] Review with stakeholders; change scores only with new evidence.
- [ ] Re-prioritize at a fixed cadence, not on every escalation.
- [ ] Track outcomes of shipped bets to calibrate future scores.

## Pitfalls
- Scores tuned backward to justify a decision already made.
- Treating the loudest customer request as the highest priority.
