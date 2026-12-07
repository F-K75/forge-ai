# Accessibility audit: WCAG 2.2 AA (December 2026)

Scope: everything in `frontend/` except the landing page (`LandingPage.tsx`,
`components/landing/scroll/**`) and `src/vendor/**`.

## Method

**Automated (axe-core 4.13 in a real browser).** `frontend/tests/a11y.spec.ts`
injects axe-core with `page.addScriptTag` (resolved through `require.resolve`;
in an isolated install it is found through `vitest-axe`, which depends on it)
and runs the `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` and
`best-practice` rules on 24 screens, each in dark, light and high-contrast, at
1440x900 and 390x844 (side panel and minimised shelf are desktop-only): 138 scans.
Scans run against the Vite dev server in demo mode
(`npx vite --port 3802 --strictPort`) with `prefers-reduced-motion: reduce`, so
colours are measured after entrance animations. The test fails on any
`serious` or `critical` violation. `A11Y_REPORT=<file>` writes every
violation of any impact as JSON lines (used for the tables below).

Screens:

| Area | Screens |
| --- | --- |
| OS shell | home; session with two windows; approval card + run status; side panel; minimised shelf; ⌘K palette; capability library (side panel on desktop, bottom sheet on phones); composer with an attachment and the model menu open |
| Generated surfaces | every core A2UI sample (all 53, including the 22 added ones: Accordion, Stepper, KeyValueGrid, StatCard, ProgressRing, Gauge, Heatmap, Treemap, Funnel, DiffView, Tree, Calendar, DatePicker, Slider, RadioGroup, MultiSelect, TagInput, FileDropzone, Rating, AvatarGroup, EmptyState, Kanban) via the test-only gallery `frontend/tests/a11y/gallery.html`, rendered with the real registry and theme CSS |
| Confirm dialog | the shell's `ConfirmDialogHost`, opened from the gallery (`?confirm=1`) |
| Legacy pages in windows | `/projects`, `/approvals`, `/billing`, `/settings`, `/skills`, `/protocols` |
| Auth | `/login`, `/signup`, `/forgot-password`, `/reset-password?token=…` |
| Public | `/docs`, `/docs/architecture`, `/privacy`, `/terms` |

**Keyboard-only walkthroughs** (scripted with Playwright, the durable ones kept
in `a11y.spec.ts` under "accessibility: keyboard"): Tab order through the home
screen; focus visibility on every stop (computed ring/outline); opening,
traversing and leaving the palette, account menu, model menu, phone navigation
drawer and confirm dialog (trap, Escape, focus restoration); window move
(Alt+arrows), resize (Alt+Shift+arrows), tile (Alt+T), close, minimise and
restore; roving focus in Settings tabs, panel-dock tabs, A2UI Tabs, Calendar
and RadioGroup.

**Screen-reader semantics** were checked from the DOM and accessibility tree:
landmarks, heading outline, accessible names, live regions (`Thread`'s polite
region, `role=status`/`role=alert` in surfaces), `aria-busy` while a turn or an
action is pending, and reduced motion (global `prefers-reduced-motion` rule in
`index.css`, `motion-reduce:` utilities, smooth scrolling).

**Component tests.** vitest-axe plus behaviour tests for every changed
component: `src/os/shell/keyboard.a11y.test.tsx` (ConfirmDialog, useFocusTrap,
CommandPalette, AccountMenu, OSWindow, SafeMarkdown, BrandLogo),
`src/pages/SettingsPage.test.tsx` (tablist), and
`src/os/genui/registry/extended.test.tsx` (Calendar roving focus).
`registry.test.tsx` already runs axe on every A2UI sample in jsdom.

## Results

axe, 138 scans (rule x screen x theme x viewport instances, nodes in brackets):

| Impact | Before | After |
| --- | --- | --- |
| Critical | 12 (66 nodes) | 0 |
| Serious | 51 (134 nodes) | 0 |
| Moderate | 39 (69 nodes) | 0 |
| Minor | 12 (12 nodes) | 0 |

Keyboard: 9 issues found, 9 fixed (see below).

## Findings

Severity: Critical = blocks a task for some users; Serious = major barrier;
Moderate = friction or confusing; Minor = polish. "All" = every theme and
viewport scanned.

| # | Screen | Issue | WCAG | Severity | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Settings (window) | Tab buttons carried `aria-selected` without `role="tab"`; the `tablist` (a `<nav>`) had non-tab children (empty-state text). All. | 4.1.2 Name, Role, Value; 1.3.1 | Critical | Fixed: real `tablist`/`tab`, roving tabindex, arrows/Home/End select, empty state moved out as `role=status`, search input labelled (`SettingsPage.tsx`) |
| 2 | Every OS window (shell + legacy pages) | Close / minimise / maximise controls were 12x12 px with 16 px spacing. All. | 2.5.8 Target Size (Minimum) | Serious | Fixed: 24x24 hit area around the 12 px dot (`OSWindow.tsx`) |
| 3 | A2UI Treemap | Ink text on saturated tiles: 3.75–4.18:1 (dark/HC), 3.4:1 (light). All. | 1.4.3 Contrast (Minimum) | Serious | Fixed: tinted tiles, full-ink text (`viz.tsx`) |
| 4 | A2UI Heatmap | Hottest cells (fill opacity up to 0.9) put ink text on near-solid accent (about 2.7:1). axe marks these "incomplete" because of the overlaid fill; found by hand. | 1.4.3 | Serious | Fixed: fill opacity capped at 0.55 |
| 5 | /docs/:slug (phone) | Wide code blocks and tables scroll horizontally but cannot be reached by keyboard. | 2.1.1 Keyboard | Serious | Fixed: `<pre>` and table wrappers focusable, tables are named regions (`SafeMarkdown.tsx`) |
| 6 | A2UI Kanban, Heatmap | Same pattern: horizontal scrollers with no focusable content. | 2.1.1 | Serious | Fixed: focusable named regions |
| 7 | /forgot-password, /reset-password | No `main` landmark; content outside landmarks. All. | 1.3.1 Info and Relationships | Moderate | Fixed: card wrapper is `<main>` |
| 8 | OS session (composer docked) | The only h1 (greeting) disappears once a session starts. Desktop. | 1.3.1, 2.4.6 | Moderate | Fixed: sr-only h1 with the session title |
| 9 | Capability library (side panel / sheet) | Section h3 with no h2 above it. | 1.3.1 | Moderate | Fixed: panel dock gives each panel an sr-only h2 |
| 10 | /docs/:slug | Two unnamed `<aside>` landmarks. | 1.3.1 (best practice) | Moderate | Fixed: "Docs" / "On this page" (also /docs, legal pages) |
| 11 | /login, /signup, auth recovery | Logo alt "Forge AI" repeated next to visible "Forge AI" text. | 1.1.1 (best practice) | Minor | Fixed: `BrandLogo decorative` |
| 12 | Confirm dialog | Tab left the `alertdialog` and reached the page behind. | 2.1.2 / 2.4.3 Focus Order | Serious | Fixed: `useFocusTrap`; focus returns to the opener |
| 13 | ⌘K palette | Every option was a tab stop and Tab from the last one left the modal; Escape closed it without restoring focus (focus fell to `body`). | 2.4.3, 2.1.2 | Serious | Fixed: combobox + `aria-activedescendant`, options and listbox out of the tab order, Tab trapped, Escape restores focus |
| 14 | Phone navigation drawer | Opening did not move focus in; Tab walked the page behind; Escape did nothing. | 2.1.2, 2.4.3, 2.4.11 Focus Not Obscured | Serious | Fixed: labelled modal dialog, focus moves in, trapped, Escape closes and restores |
| 15 | Account menu, model menu | Opening left focus on the trigger; no arrow-key movement; model menu Escape and selection did not return focus to the trigger. | 2.1.1, 4.1.2 (ARIA menu pattern) | Moderate | Fixed: `useMenuKeyboard` (focus in, arrows/Home/End, Tab/Escape close, focus back to trigger) |
| 16 | OS windows | Minimising left focus on the hidden window's button; closing the last window dropped focus to `body`; Escape inside a window did nothing. | 2.4.3 | Moderate | Fixed: minimise focuses the shelf pill ("Restore …"), close falls back to the next window or the prompt, Escape returns to the prompt (window stays open) |
| 17 | Panel dock tabs | Every tab was a tab stop with no arrow keys. | 2.1.1 (ARIA tabs pattern) | Minor | Fixed: roving tabindex + arrows |
| 18 | A2UI Calendar | 28–31 tab stops per month; day buttons named "2026-03-10". | 2.4.3, 2.4.6 | Minor | Fixed: one tab stop, arrows move by day/week, Home/End by week, names like "Tuesday, March 10, 2026, 1 event" |
| 19 | Thread (screen readers) | Replies that only open a window/panel (no text), errors and stops were not announced; the conversation list was never `aria-busy`; auto-scroll was always smooth. | 4.1.3 Status Messages, 2.3.3 | Moderate | Fixed: completion announcement covers text, opened views, errors and stops; `aria-busy` while a turn runs; scroll honours reduced motion |
| 20 | Thread "Opened views" | `aria-label` on a role-less `div` (ignored by AT). | 4.1.2 | Minor | Fixed: `role="group"` |

Checked and fine as found: skip link to the prompt; visible focus ring on every
shell stop; window move/resize/tile shortcuts (Alt+arrows, Alt+Shift+arrows,
Alt+T); A2UI Tabs and RadioGroup/Rating roving (native radios); Accordion and
Tree disclosure buttons with `aria-expanded`; Slider/DatePicker/MultiSelect/
TagInput/FileDropzone use labelled native controls; action errors are
`role="alert"` and pending action buttons `aria-busy`; reduced motion is
honoured globally.

## Not covered

- **Real screen readers.** VoiceOver, NVDA, JAWS and TalkBack cannot be run in
  this environment, so announcements (live-region timing, verbosity of the
  combobox/menu patterns, reading order inside windows) were verified from the
  DOM and accessibility tree only, not by listening. A manual pass with
  VoiceOver (Safari) and NVDA (Firefox/Chrome) is still needed.
- **Colour contrast axe could not decide.** Text over gradients,
  `backdrop-blur` glass and absolutely positioned fills is reported by axe as
  "incomplete", not as a violation. Only the Heatmap case was checked by hand.
- **Zoom/reflow and text spacing** (1.4.4, 1.4.10, 1.4.12) beyond the 390 px
  viewport, Windows High Contrast / forced-colors mode, and speech input.
- **Pointer-only paths:** dragging windows by the title bar and resizing by the
  edges have keyboard equivalents (above) but no on-screen alternative for
  switch users other than maximise/tile (2.5.7 Dragging Movements is met by the
  maximise/tile buttons and the keyboard shortcuts, not by a dedicated control).
- **Live backend states:** scans use demo mode. Pages whose content depends on
  real data (long tables, error states, initiatives, admin) and the other
  legacy pages (Command Center, Flow, Marketplace, LLM management, admin
  console, PM pages) were not scanned.
- **States behind interactions on legacy pages** (their own modals and menus)
  were not opened; only their initial render inside a window was scanned.
- The landing page and `src/vendor/**` are out of scope (owned elsewhere).

## Running it

```bash
cd frontend
npx vite --port 3802 --strictPort &
FORGE_BASE_URL=http://localhost:3802 npm run test:e2e -- tests/a11y.spec.ts --reporter=list
# all violations as JSON lines:
A11Y_REPORT=/tmp/a11y.jsonl FORGE_BASE_URL=http://localhost:3802 npm run test:e2e -- tests/a11y.spec.ts --reporter=list
```
