---
name: unit-economics-business-case
version: 1.0.0
domain: product_business
description: Building business cases and unit economics models covering CAC, LTV, gross margin, payback, and cost to serve.
keywords: [unit economics, business case, cac, ltv, payback period, gross margin, cost to serve, financial model, roi, burn rate, break-even]
dependencies: [prd-product-strategy]
permissions: [read_repo]
departments: [business, leadership]
---
Model how each customer makes or loses money (acquisition cost, revenue, cost to serve, retention) with explicit assumptions and sensitivity ranges, then decide.

## Checklist
- [ ] Define the unit (customer, seat, workspace, transaction) and the time horizon.
- [ ] Estimate CAC by channel, including sales and marketing salaries where relevant.
- [ ] Compute gross margin per unit including infrastructure, LLM/API costs, and support.
- [ ] Estimate retention or churn curves by cohort; derive LTV from them, not from a single churn guess.
- [ ] Calculate CAC payback period and LTV:CAC.
- [ ] List every assumption with a source and a confidence level.
- [ ] Run sensitivity analysis on the three most uncertain inputs.
- [ ] Compare scenarios (base, conservative, aggressive) and the decision each implies.
- [ ] State the decision and the metrics that would change it.
- [ ] Revisit the model with actuals after launch.

## Pitfalls
- Ignoring variable AI/compute costs that grow with usage and erase margin.
- LTV built on a churn rate from the first two happy months.
