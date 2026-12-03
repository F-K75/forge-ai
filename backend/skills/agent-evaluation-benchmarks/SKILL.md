---
name: agent-evaluation-benchmarks
version: 1.0.0
domain: agent_engineering
description: Evaluating agents end to end on task success, trajectory quality, tool-call accuracy, cost, and safety using replayable scenarios.
keywords: [agent eval, agent evaluation, agent benchmark, trajectory, task success rate, swe-bench, tool-call accuracy, simulated user, scenario replay, agent regression]
dependencies: [llm-evaluation-harness, multi-agent-orchestration]
permissions: [read_repo, run_tests]
departments: [engineering]
---
Judge agents on whether the task actually got done in a sandboxed, reproducible environment, then on how: steps, tool errors, cost, and unsafe actions.

## Checklist
- [ ] Build a scenario set from real tasks with an initial environment state and an automated success check.
- [ ] Run agents in isolated sandboxes reset between scenarios.
- [ ] Score the outcome with programmatic checks (tests pass, record exists) before any LLM judging.
- [ ] Record full trajectories: messages, tool calls, arguments, results, and timings.
- [ ] Measure tool-call error rate, redundant calls, steps to completion, tokens, and wall time.
- [ ] Track unsafe or out-of-policy actions as a separate hard-fail metric.
- [ ] Run each scenario multiple times and report pass rate with variance, not a single run.
- [ ] Use simulated users for multi-turn tasks, with fixed personas and seeds.
- [ ] Gate prompt, tool, and model changes on the suite in CI with a regression threshold.
- [ ] Review failed trajectories by hand and turn recurring failures into new scenarios.

## Pitfalls
- Grading only the final message, rewarding agents that claim success without doing the work.
- Scenarios that share state, so order changes the score.
