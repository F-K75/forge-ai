---
name: accessibility-testing
version: 1.0.0
domain: quality_engineering
description: Automating and manually verifying accessibility with axe, keyboard-only passes, and screen reader checks in the QA process.
keywords: [accessibility test, accessibility audit, screen reader, axe, axe-core, a11y, keyboard navigation, keyboard-only, focus order, lighthouse accessibility, wcag audit, voiceover, nvda]
dependencies: [e2e-browser-testing]
permissions: [read_repo, run_tests]
departments: [quality, engineering]
---
Automated scans catch about a third of accessibility issues; pair axe checks in CI with scripted keyboard and screen reader passes on key journeys.

## Checklist
- [ ] Add axe-core checks to component and e2e tests for every key page and state (modals, errors).
- [ ] Fail CI on serious and critical axe violations; track the rest.
- [ ] Do a keyboard-only pass: tab order, visible focus, no traps, Escape closes dialogs.
- [ ] Verify every interactive element has an accessible name and role.
- [ ] Test form errors are announced and linked to fields (aria-describedby).
- [ ] Check color contrast in both light and dark themes.
- [ ] Run a screen reader smoke test (VoiceOver or NVDA) on top journeys each release.
- [ ] Test at 200% zoom and with reduced motion enabled.
- [ ] Log issues with the WCAG criterion, severity, and steps to reproduce.
- [ ] Re-test fixed issues manually, not only with the scanner.

## Pitfalls
- Treating a clean Lighthouse score as proof the app is accessible.
- Testing only the happy path, missing inaccessible error and loading states.
