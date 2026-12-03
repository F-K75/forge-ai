---
name: llm-observability-tracing
version: 1.0.0
domain: ai_engineering
description: Tracing LLM calls and chains with prompts, token usage, latency, and outcomes so quality and cost regressions are debuggable.
keywords: [llm tracing, llm trace, llm observability, langfuse, langsmith, prompt log, token usage, trace span, prompt version, generation log]
dependencies: [observability-monitoring]
permissions: [read_repo, write_code]
departments: [engineering]
---
Every model call should be a trace span carrying prompt version, model, tokens, latency, and outcome, linked to the user request and to later feedback.

## Checklist
- [ ] Wrap every provider call in one client so tracing cannot be bypassed.
- [ ] Record model id, prompt template name and version, parameters, input/output token counts, latency, and stop reason.
- [ ] Link spans for multi-step chains and tool calls under one trace id tied to the request.
- [ ] Store prompts and completions with redaction and a retention limit; sample if volume is high.
- [ ] Attach user feedback, eval scores, and downstream success signals to the trace.
- [ ] Build dashboards for cost per feature, p95 latency, error and refusal rates by model.
- [ ] Alert on token-usage spikes, error bursts, and truncation (max_tokens stop reasons).
- [ ] Make it possible to replay a traced call against a new prompt or model.
- [ ] Tag traces by tenant and feature for cost attribution.
- [ ] Keep tracing failures non-fatal to the user request.

## Pitfalls
- Logging full prompts with customer secrets into a third-party tool without review.
- No prompt version on traces, so regressions cannot be tied to a change.
