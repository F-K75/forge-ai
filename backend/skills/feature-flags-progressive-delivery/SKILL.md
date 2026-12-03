---
name: feature-flags-progressive-delivery
version: 1.0.0
domain: devops
description: Shipping safely with feature flags, canary releases, blue-green deploys, and percentage rollouts tied to health metrics.
keywords: [feature flag, feature toggle, canary, blue-green, progressive delivery, percentage rollout, dark launch, kill switch, launchdarkly, unleash, gradual rollout]
dependencies: [observability-monitoring]
permissions: [read_repo]
departments: [infrastructure, delivery, engineering]
---
Decouple deploy from release: ship code dark behind a flag, expose it to a growing percentage while watching guardrail metrics, and keep a kill switch until it is fully on.

## Checklist
- [ ] Give each flag an owner, a purpose (release, experiment, ops kill switch, permission), and an expiry date.
- [ ] Default new flags to off and evaluate them server-side for anything security-relevant.
- [ ] Define guardrail metrics (error rate, latency, conversion) and thresholds before rollout.
- [ ] Roll out in steps (internal, 1%, 10%, 50%, 100%) with a bake time per step.
- [ ] Use sticky bucketing by user or tenant so users do not flip between variants.
- [ ] Automate rollback or halt when guardrails breach during a canary.
- [ ] Test both flag states in CI for critical paths.
- [ ] Log flag evaluations with request traces for debugging.
- [ ] Remove release flags and dead code within a sprint of reaching 100%.
- [ ] Audit flag changes: who changed what, when, in which environment.

## Pitfalls
- Hundreds of stale flags whose combinations nobody has tested.
- Client-side flags hiding features that the API still serves to everyone.
