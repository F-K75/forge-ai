---
name: agent-planning-decomposition
version: 1.0.0
domain: agent_engineering
description: Turning an agent goal into an explicit, checkable plan of subtasks with dependencies, re-planning when observations contradict it.
keywords: [planner, planning agent, task decomposition, decompose, subtask, plan-and-execute, replan, re-plan, goal decomposition, step plan]
dependencies: [multi-agent-orchestration]
permissions: [read_repo]
departments: [engineering, architecture]
---
Have the agent write a short plan of verifiable steps before acting, execute one step at a time against observations, and re-plan explicitly instead of drifting.

## Checklist
- [ ] Restate the goal and the definition of done as checkable criteria.
- [ ] Decompose into 3-10 subtasks, each with an input, an output artifact, and a verification step.
- [ ] Mark dependencies between subtasks; run independent ones in parallel only if tools allow.
- [ ] Keep the plan in structured state (not only in chat history) so it survives context compaction.
- [ ] After each step, compare the observation with the expected outcome before continuing.
- [ ] Trigger re-planning on failed verification, new information, or a blocked dependency, and record why.
- [ ] Cap plan depth and total steps; stop and ask when the budget is exhausted.
- [ ] Prefer reversible steps first and isolate irreversible ones behind approval.
- [ ] Log the final plan versus executed steps for evaluation.
- [ ] Evaluate planner quality on tasks with known optimal step counts.

## Pitfalls
- Giant upfront plans that are never revisited when reality diverges.
- Subtasks with no verification, so the agent declares success on unchecked work.
