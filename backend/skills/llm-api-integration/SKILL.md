---
name: llm-api-integration
version: 1.0.0
domain: ai_engineering
description: Integrating LLM provider SDKs robustly, handling rate limits, overloads, streaming, stop reasons, and provider fallback.
keywords: [llm sdk, anthropic sdk, openai sdk, llm client, model provider, provider fallback, rate limited, overloaded, stop reason, max_tokens, multi-provider]
dependencies: [error-handling-resilience]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Put every provider behind one thin client that owns timeouts, retries, streaming, stop-reason handling, and fallback, so feature code never talks to an SDK directly.

## Checklist
- [ ] Centralize SDK usage in one module; read keys from the secret store, never from code.
- [ ] Pin model ids in config and log the exact model used per call.
- [ ] Set connect and read timeouts; stream long generations to avoid idle-connection drops.
- [ ] Retry 429 and overloaded/5xx responses with backoff and jitter, honoring retry-after.
- [ ] Do not retry 4xx validation errors; surface them with the request id.
- [ ] Check the stop reason on every response and handle truncation, refusals, and tool-use turns.
- [ ] Cap concurrency per provider to stay under rate limits.
- [ ] Define fallback models or providers and test the fallback path regularly.
- [ ] Validate structured outputs and retry once with the validation error on failure.
- [ ] Mock the client in unit tests; keep a small live smoke test behind a flag.

## Pitfalls
- Treating a max_tokens cut-off as a complete answer.
- Hard-coding a model id that is later retired, breaking production silently.
