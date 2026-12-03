---
name: motion-interaction-design
version: 1.0.0
domain: design_tools
description: Using animation and micro-interactions purposefully, with consistent timing, easing, and reduced-motion support.
keywords: [animation, motion design, micro-interaction, transition timing, easing, framer motion, prefers-reduced-motion, hover state, spring animation, page transition]
dependencies: [accessible-design-systems]
permissions: [read_repo]
departments: [design, engineering]
---
Animate only to explain change (where something came from, what happened, what is loading), keep durations short and consistent, and honor reduced-motion preferences.

## Checklist
- [ ] State the purpose of each animation: feedback, orientation, continuity, or attention.
- [ ] Define motion tokens: durations (100-300 ms for UI) and a small set of easing curves.
- [ ] Animate transform and opacity, not layout properties, to stay at 60fps.
- [ ] Give immediate feedback (<100 ms) on press, hover, and toggle.
- [ ] Use enter/exit transitions that match spatial origin (menus from triggers).
- [ ] Respect prefers-reduced-motion by removing non-essential movement.
- [ ] Avoid blocking input while animations run.
- [ ] Keep looping animations subtle and stoppable.
- [ ] Test on low-end devices and with CPU throttling.
- [ ] Document motion patterns alongside components.

## Pitfalls
- Slow, decorative transitions that make every action feel laggy.
- Parallax and large motion that cause vestibular discomfort.
