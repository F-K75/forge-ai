---
name: onboarding-activation-flows
version: 1.0.0
domain: product_business
description: Designing onboarding that gets new users to their first value moment quickly, measured with activation metrics.
keywords: [onboarding, first-run, aha moment, time to value, setup wizard, activation checklist, product tour, first session, signup flow, new user experience]
dependencies: [product-analytics-experiments]
permissions: [read_repo]
departments: [business, leadership]
---
Define the action that predicts retention, remove every step that does not lead to it, and measure time-to-value and drop-off per onboarding step.

## Checklist
- [ ] Identify the activation event that correlates with retention (from cohort data).
- [ ] Map the current path from signup to activation and count steps and fields.
- [ ] Remove or defer non-essential steps (profile details, invites, settings).
- [ ] Provide templates, sample data, or defaults so users see value before configuring.
- [ ] Use a short checklist or contextual prompts instead of long modal tours.
- [ ] Personalize the path by role or use case only if it shortens it.
- [ ] Instrument each step; track drop-off and median time to activation.
- [ ] Design empty states that explain the next action.
- [ ] Follow up on stalled users with targeted, helpful messages.
- [ ] A/B test changes against activation, not clicks on the tour.

## Pitfalls
- Ten-step product tours users skip immediately.
- Optimizing signup conversion while activation falls.
