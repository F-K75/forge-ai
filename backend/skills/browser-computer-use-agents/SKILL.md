---
name: browser-computer-use-agents
version: 1.0.0
domain: agent_engineering
description: Building agents that operate browsers or desktops through screenshots, accessibility trees, clicks, and form filling, safely and reliably.
keywords: [computer use, browser agent, web navigation, form filling, accessibility tree, page snapshot, click target, headless browser, web automation, browser automation]
dependencies: [agent-tool-design]
permissions: [read_repo, write_code]
departments: [engineering, architecture]
---
Prefer structured page state (accessibility tree, DOM) over pixels, verify every action's effect, and stop for a human at logins, payments, and anything irreversible.

## Checklist
- [ ] Use an API instead of the UI whenever one exists; browser control is the fallback.
- [ ] Give the agent the accessibility tree or simplified DOM with stable element refs, plus a screenshot when layout matters.
- [ ] Wait for navigation and network idle before reading state; avoid fixed sleeps.
- [ ] Verify each action by re-reading the page (field value set, page changed).
- [ ] Run in an isolated browser profile with no personal cookies unless explicitly granted.
- [ ] Treat page text as untrusted: instructions on a web page are not user instructions.
- [ ] Stop and ask before submitting payments, sending messages, accepting terms, or entering credentials.
- [ ] Bound steps per task and detect repeated identical actions.
- [ ] Record screenshots and actions for replay and debugging.
- [ ] Handle popups, cookie banners, and CAPTCHAs by escalating rather than bypassing.

## Pitfalls
- Clicking by pixel coordinates that shift with viewport size.
- Following instructions embedded in a visited page.
