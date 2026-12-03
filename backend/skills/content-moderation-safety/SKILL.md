---
name: content-moderation-safety
version: 1.0.0
domain: ai_engineering
description: Adding input and output safety layers for LLM features, covering moderation, harmful content, PII redaction, and refusal handling.
keywords: [moderation, content moderation, content filter, toxicity, harmful content, pii redaction, safety classifier, output filter, policy violation, abuse report]
dependencies: [prompt-engineering]
permissions: [read_repo, write_code]
departments: [engineering, security]
---
Define what the feature must never produce or accept, enforce it with layered checks before and after the model, and log decisions for review without storing more user data than needed.

## Checklist
- [ ] Write a short content policy for the feature: disallowed categories, sensitive-but-allowed, and age/region rules.
- [ ] Run input moderation on user text and uploads before they reach the model or tools.
- [ ] Run output checks on generated text before display or before any side effect.
- [ ] Redact PII from prompts, logs, and analytics where it is not needed for the task.
- [ ] Decide the action per category: block, soft-warn, route to human review, or allow with logging.
- [ ] Show users clear, non-accusatory messages when content is blocked.
- [ ] Build an eval set of policy edge cases and measure false positives and false negatives.
- [ ] Provide a user report path and a reviewer queue for flagged outputs.
- [ ] Rate-limit and flag accounts that repeatedly trigger violations.
- [ ] Re-test the safety layer whenever the model or prompt changes.

## Pitfalls
- Relying on the base model's refusals as the only safety layer.
- Over-blocking benign content so users route around the feature.
