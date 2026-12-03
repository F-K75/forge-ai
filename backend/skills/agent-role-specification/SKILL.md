---
name: agent-role-specification
version: 1.0.0
domain: agent_engineering
description: Writing role specifications for agents, covering mission, scope of authority, inputs, outputs, tools, and escalation rules.
keywords: [agent role, role prompt, persona, role card, scope of authority, responsibilities, operating manual, agent spec, role definition, agent charter]
dependencies: [prompt-engineering]
permissions: [read_repo]
departments: [engineering, architecture, leadership]
---
Specify each agent like a job description: one mission, explicit authority and limits, the artifacts it consumes and produces, and when it must hand off or ask.

## Checklist
- [ ] State the mission in one sentence and the success criteria the agent is judged on.
- [ ] List what the agent may decide alone and what needs approval or another role.
- [ ] Define inputs (artifacts, context) and required outputs with formats.
- [ ] Grant only the tools the role needs; note forbidden actions explicitly.
- [ ] Write escalation rules: conditions under which it stops and asks a human or another agent.
- [ ] Add quality bars and a self-check the agent runs before returning work.
- [ ] Include 1-2 short examples of good output for the role.
- [ ] Avoid overlapping responsibilities between roles; resolve ties by naming an owner.
- [ ] Keep the spec versioned and test changes against the agent eval suite.
- [ ] Review roles periodically against real traces for drift and unused authority.

## Pitfalls
- Personality-heavy personas with no concrete authority or outputs.
- Two roles that both think they own code review or release decisions.
