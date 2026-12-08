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

## Second pass (December 2026): legacy pages and their dialogs

Scope: the pages the first pass did not scan, inside OS windows, plus every
dialog, drawer and confirmation they open. Same method and harness
(`frontend/tests/a11y.spec.ts`, axe-core injected from `require.resolve`,
dark / light / high-contrast at 1440x900 and 390x844, demo mode,
reduced motion, fail on serious/critical).

| Area | Screens (axe) |
| --- | --- |
| Command Center | `/command` |
| Flow / Agents | `/agents`; `/p/:id/agents` with the orchestration kernel and inspector; views Visual Graph, Execution Timeline, Agent Roster, Deliverables; inspector tabs Repair Loops, Skills, Protocols, Worktrees, Memory, Traces, Delegations (desktop) |
| Marketplace | `/marketplace` |
| Admin Ops | `/admin` tabs overview, LLM (catalog, routing, providers, cost, table view), prompts, optimization, health |
| Planning | `/p/:id/initiatives`; initiative overview, board, sprints, agent runs, roadmap, graph, releases, activity, integrations, analytics |
| Other pages | Reviews list + detail, History, Files, Launch, Onboarding |
| Dialogs / drawers | Flow agent inspector drawer, artifact preview; marketplace starter details, publish; LLM prompt playground, assign model; initiative requirements survey (from the initiative and from the list), copilot, media drawer; board task detail, create task, dependencies; new sprint, add sprint task; roadmap epic; agent payload; graph diagnostics; release changelog, release manage; activity event drawer, export; analytics export; integration configure drawer, webhooks; reviews quick backlog; history inspect run, trigger run; files new file, delete confirmation |

390 new scans (528 in total with the first pass) and 7 new keyboard tests.

### Results (second-pass screens only)

axe instances (rule x screen x theme x viewport, nodes in brackets). "Before"
is each screen's first scan: page scans ran on the unchanged code; most
dialog scans were first run after the shared dialog fixes had started, so
their "before" undercounts.

| Impact | Before | After |
| --- | --- | --- |
| Critical | 111 (123 nodes) | 0 |
| Serious | 155 (404 nodes) | 0 |
| Moderate | 309 (333 nodes) | 0 |
| Minor | 30 (30 nodes) | 0 |

The full run (`os-shell.spec.ts` + `a11y.spec.ts`) reports no violation of
any impact on any of the 528 scans.

### Findings

| # | Screen | Issue | WCAG | Severity | Status |
| --- | --- | --- | --- | --- | --- |
| 21 | Admin LLM, activity, integrations, analytics, marketplace, reviews filters | `<select>` without a name. All. | 4.1.2, 1.3.1 | Critical | Fixed: `aria-label`s |
| 22 | Admin LLM view switcher | `tablist` contained non-tab buttons (grid/table toggles). | 4.1.2 | Critical | Fixed: tablist wraps only the tabs; toggles are named `aria-pressed` buttons |
| 23 | Roadmap export, ~40 dialog close / clear-search / toolbar icon buttons (planning, survey, copilot, releases, integrations, activity, analytics, reviews, marketplace bookmarks) | Icon-only buttons without a name. | 4.1.2 | Critical | Fixed: named from the existing `title` or as Close / Clear search / Dismiss |
| 24 | Integrations webhooks | Read-only URL field without a label. | 1.3.1 | Critical | Fixed |
| 25 | Marketplace, initiatives list, reviews list, kanban cards | Whole card was `role="button"` containing buttons (nested interactive; screen readers flatten the card). | 4.1.2 | Serious | Fixed: card stays a pointer target; the title (or its Open/Inspect button) is the keyboard entry point; kanban uses only the drag *listeners*, not dnd-kit's `role=button` attributes |
| 26 | Admin optimization, timeline chips, starter header, survey, dependency/roadmap/review chips, copilot and payload meta text, code blocks | Text contrast 1.1-4.4:1: hue-coloured text, `opacity-*` dimmed text, `text-muted` on `bg-ink` code blocks (light-on-light in dark theme), status colours on their own tints. | 1.4.3 | Serious | Fixed: tokens (light accent `#923808`, success `#03664a`, warning `#874104`, info `#035889`, error `#961616`, agent-integration deepened; dark error `#f88a84`, dark faint `#a39b90`), code blocks `bg-panel-alt text-ink`, no opacity on text |
| 27 | Command Center | "approvals" link identified by colour only (2.2:1 against body text). | 1.4.1 | Serious | Fixed: underlined |
| 28 | Launch | `aria-label` on a role-less `div` (3D canvas host). | 4.1.2 | Serious | Fixed: `role="img"` |
| 29 | Kernel inspector panels, deliverables, LLM tables/telemetry, payload, changelog, release notes, activity log, analytics export, history log, epic details, review backlog | Scrollable regions unreachable by keyboard. | 2.1.1 | Serious | Fixed: focusable named regions with a focus ring |
| 30 | Agents, files, launch, initiative layout, sprints, roadmap, analytics, admin | Page `<main>` nested in the OS window (duplicate / non-top-level main; `tabpanel` on `<main>`). | 1.3.1 | Moderate | Fixed: plain containers; admin panel is a `div role=tabpanel` |
| 31 | Initiative tabs, LLM, history, marketplace, kanban, graph, reviews, overview, dialogs | Skipped heading levels (each tab had its own h1 or started at h3/h4). | 1.3.1 | Moderate | Fixed: sr-only h2 per initiative view, tab headers h2, dialog titles h2, sections h3 |
| 32 | Onboarding | No `main` landmark; content outside landmarks. | 1.3.1 | Moderate | Fixed: `<main>`, h1 is the page title |
| 33 | Admin overview..health | `role=tabpanel` not allowed on `<main>`. | 4.1.2 | Minor | Fixed (#30) |

Keyboard (found by the scripted walkthroughs; all fixed):

| # | Where | Issue | WCAG | Fix |
| --- | --- | --- | --- | --- |
| K1 | Every page dialog and drawer (34 of them) and `ui/Dialog`, `ui/Drawer` | Focus stayed behind the dialog, Tab walked the page, Escape did nothing in most, focus was not restored on close; several had no `aria-modal` / name; some had no dialog role at all (survey and its sub-dialogs, blueprint modal, starter dialogs, review backlog). | 2.1.2, 2.4.3, 4.1.2 | `useModalDialog` (focus in, Tab trap, Escape for the topmost dialog only, restore) and `ModalFocus` (drop-in for existing dialog markup); every dialog labelled and `aria-modal` |
| K2 | Kanban board | Drag and drop was the only way to move a card. | 2.1.1, 2.5.7 | Alt+Left/Right on a card title moves it one column (announced politely, focus follows the card); the task dialog's Status field is the single-pointer alternative. Roadmap has no drag and drop (epics open from buttons). |
| K3 | Agents view tabs, kernel inspector tabs, admin sections, LLM views, initiative views (`ui/Tabs`) | Every tab a tab stop, no arrow keys. | 2.1.1 (ARIA tabs) | Roving tabindex, arrows/Home/End select; focus stays on the selected tab when selecting navigates |
| K4 | Activity feed | Events opened only on a click on the article. | 2.1.1 | Event title is a button |
| K5 | Files list | Download/Delete row actions were `display:none` until hover. | 2.1.1 | Always in the tab order, shown on hover or focus |
| K6 | Agent roster | Eight identical "INSPECT" buttons. | 2.4.6 | "Inspect <agent>" |

Component tests: `src/pages/pages.a11y.test.tsx` (ModalFocus trap/Escape/
restore and stacking, `ui/Tabs` roving, Admin Ops tabs, CreateSprintModal,
AgentPayloadModal, Kanban Alt+Arrow move without nested interactive; all with
vitest-axe) and `src/components/ui/uiPrimitives.test.tsx` (stacked
Dialog/Drawer Escape).

What remains for these pages: see "Not covered" (real screen readers, axe
"incomplete" contrast over blur/gradients, live-data states, unopened states).
The decorative card-level click handlers remain pointer conveniences
(eslint `jsx-a11y/click-events-have-key-events` warnings) with a keyboard
equivalent inside each card.

## Third pass (December 2026): measured contrast, unopened states, live backend, reflow

Closes the gaps the second pass listed. Same harness and conventions
(`frontend/tests/a11y.spec.ts`, dark / light / high-contrast, 1440x900 and
390x844, reduced motion, fail on serious/critical), plus:

**Measured contrast for axe "incomplete" (`frontend/tests/a11y/contrast.ts`).**
Every axe scan now also collects the `color-contrast` nodes axe could not
decide (text over gradients, `backdrop-filter` glass, images, overlapping
fills, translucent text, SVG chart text). For each one the helper scrolls the
node into view, screenshots the boxes its text occupies twice (text on, then
all text made transparent with transitions frozen), keeps only the pixels the
glyphs cover (grown by 1 px) and only where the node is the topmost hit
(a sticky header or scrim over part of the text is not "background"),
composites the text colour (with its opacity) over each of those background
pixels and takes the 2nd-percentile ratio: the brightest background pixel for
light text, the darkest for dark text. Thresholds are WCAG 1.4.3 (4.5:1,
3:1 for large text). Nodes covered by another layer (behind a modal, under a
phone window) and disabled/inert controls are skipped. A fixture test proves
it fails white text on a dark-to-light gradient and grey text on frosted
glass, and passes the scrimmed twin. It runs on every screen of the axe suite
(all themes and viewports) and on the new third-pass scans.

**New scans and walkthroughs.**

| Area | What runs |
| --- | --- |
| Toasts | `react-hot-toast` stack on a real failure (billing plan change), all themes and viewports; keyboard: focus stays on the trigger, Dismiss reachable and works with Enter/Escape. Component test `src/components/ui/AppToaster.test.tsx` (status vs alert, focus, Dismiss, loading toast) |
| 3D studio (`/studio-3d`, `ForgeScene3D`, also used by Flow's 3D view and Launch) | axe + measured contrast, all themes/viewports; keyboard: accessible name and description, arrow-key orbit changes the frame, `H` only inside the scene, motion paused under reduced motion, node list selects and announces agents |
| Requirements survey | every wizard step (the questions come from an LLM endpoint the demo server lacks, so tests serve six), the validation summary and the all-questions view, all themes/viewports |
| Live backend (`FORGE_LIVE_API`, optional `FORGE_LIVE_MONGO`) | real signed-in user on a no-key stack: no-key reply (error state), CSV `data.analyze` surface with its filter applied, a real kernel run's status (failed, as runs do without a key), billing with real plans, settings API keys (seeded key) and integrations/webhooks (empty), projects error state (500), and a seeded high-risk gate: approval card, confirm dialog, focus trap, Escape restores focus. All three themes |
| Reflow / text spacing | OS home, a window, settings and billing windows, the palette, a page dialog, login, signup, docs hub, a doc page, privacy, terms: at 320x640, then with the text-spacing bookmarklet styles at 320 and 1280 px. Fails on sideways page scroll, text off the right edge outside a scroller, or text clipped by its own box |

### Results (third pass)

Measured contrast, first full run (528 axe scans): 1,558 nodes measured,
233 failures on 25 screens; after the fixes and the helper refinements below,
0. Most "failures" of the first helper version were its own artefacts
(borders in the line box, smooth-scroll timing); the glyph mask and the
visibility mask removed those, and what remained were real defects, listed
here. New scans: toasts 6, survey 6 walks (6 steps + summary + all
questions each), 3D 6, live 3 runs of 8 screens + the approval walk,
reflow 12. All pass.

| # | Where | Issue | WCAG | Severity | Before → after |
| --- | --- | --- | --- | --- | --- |
| 34 | Reviews mode switch, initiative copilot / survey "Play Audio Briefing", survey voice input, survey footer buttons, settings "Copy", Flow KPI "Active" | Fixed-height pills (`h-7`/`h-8`/`h-10`) with text that wraps on narrow screens: the second line spilled outside the pill onto the page (dark text on the dark page, 1.0-2.1:1). Found only by measuring pixels. | 1.4.3, 1.4.12 | Serious | `min-h-*` + padding, `whitespace-nowrap` on tab pills, KPI row wraps |
| 35 | A2UI charts (light theme) | Axis tick labels in the fixed dark-theme faint hex (3.4:1 on white); legend labels in series colours (2.5:1). | 1.4.3 | Serious | Ticks and legend labels in themed ink (`ChartCanvas.tsx`) |
| 36 | Survey neural graph | Node labels overlapping the node fills, info-blue / amber text on light (1.1-2.2:1), 5 px text on phones; nodes clickable with the mouse only. | 1.4.3, 2.1.1, 4.1.2 | Serious | Labels below the nodes in themed ink, graph scrolls sideways at a readable size, nodes are named `aria-pressed` buttons with Enter/Space and a focus ring |
| 37 | Survey (phone) | The survey overlay rendered inside the OS window's stacking context, under the shell header: its toolbar (view modes, close) could not be clicked or seen. | 2.4.11, 2.1.1 | Critical | Portalled to `<body>` |
| 38 | Survey options | Selected option: solid amber card with ink/muted text (1.4-3.2:1); option cards were click-only `div`s. | 1.4.3, 2.1.1 | Serious | Tinted selection with a ring; the option title is an `aria-pressed` button |
| 39 | Survey summary / all questions | Answers on `bg-ink/40` (mid-grey, 1.9-3.0:1); `opacity-70` 9 px hints; "Reset to Recommended" 23 px target. | 1.4.3, 2.5.8 | Serious | `bg-panel-alt`, no opacity on text, 24 px target |
| 40 | Survey wizard | Step changes were silent; tiles did not mark the current step; Summary tab had no pressed state. | 4.1.3, 4.1.2 | Moderate | "Question N of M" is `role=status`, tiles `aria-current="step"`, Summary `aria-pressed` |
| 41 | High-contrast theme glass (`bg-glass` pills, e.g. "Demo workspace") | HC inherited the light theme's white glass under white text (2.75:1). | 1.4.3 | Serious | Near-opaque dark glass in HC (`index.css`) |
| 42 | Command Center run swatches | Project initial on the atmospheric gradient (2.8-3.5:1, light). | 1.4.3 | Serious | Scrim behind the initial |
| 43 | Onboarding stepper | Pending step numbers in faint on border fill (1.2-4.4:1). | 1.4.3 | Serious | Muted on panel with a border |
| 44 | Flow header | Separator dot in border colour (1.3:1). | 1.4.3 | Minor | Faint, `aria-hidden` |
| 45 | Toasts | Errors announced politely like successes; no way to dismiss from the keyboard; 2 s success toasts. | 4.1.3, 2.1.1, 2.2.1 | Serious | `AppToaster`: errors `role=alert`, Dismiss button (Enter/Escape), timers pause on hover and while focus is inside, 5 s / 8 s |
| 46 | 3D studio / `ForgeScene3D` | Canvas had a name but no text alternative and was not focusable; orbit by drag only; page-wide single-key `H` shortcut fired while typing; "Motion Paused" still rotated and wobbled; reduced motion ignored; node list hidden on phones (only the 3D view); no selected state; "Workspace" button text on its own colour (1.1:1). | 1.1.1, 2.1.1, 2.1.4, 2.2.2, 2.3.3, 4.1.2, 1.4.3 | Serious | Focusable viewport with a description listing every node and the keys; arrows orbit, +/- zoom, Home resets; `H` only inside the scene; paused means still; paused by default and instant preset moves under reduced motion; node list shown on phones below the scene with `aria-pressed`, selection announced; details card is a named region; contrast fixed |
| 47 | OS side panel (live run status) | Scrollable panel with no focusable content. | 2.1.1 | Serious | Panel tabpanels `tabIndex=0` (ARIA tabs pattern) |
| 48 | Settings integrations (live) | "Auto-create Pull Requests" checkbox without a name. | 4.1.2 | Critical | Labelled |
| 49 | Settings window (narrow window / 320 px) | Header badge and description and the profile badge clipped by the window; footer text overlapping its bar. | 1.4.10, 1.4.12 | Serious | Wrapping header, profile card and footer (`SettingsPage.tsx`, `ProfileTab.tsx`) |
| 50 | Command palette (320 px, text spacing) | Option labels truncated with an ellipsis (content lost). | 1.4.10, 1.4.12 | Moderate | Labels wrap |
| 51 | Signup (320 px + text spacing) | "Auto-fill test account" pushed off the card. | 1.4.10, 1.4.12 | Moderate | Header wraps |
| 52 | Docs pages (320 px) | Long inline code and tokens ran off the right edge. | 1.4.10 | Moderate | Markdown wraps anywhere |
| 53 | Files header | "TypeScript" stat truncated at 320 px. | 1.4.10 | Minor | Wraps |
| 54 | Kanban (demo mode) | A keyboard (or drag) move called the absent API, then reverted the card with an error toast and lost focus; the second pass passed only while a stray backend answered on :8000. | 2.4.3, 3.2.2 | Moderate | Demo moves stay local, like the board's other demo edits |
| 55 | Kanban cards | Assignee filter buttons under 24 px tall next to other targets. | 2.5.8 | Serious | 24 px tall |

Moderate axe findings still reported on the live screens (not blocking):
inline surfaces in the thread put an `h4` right after the page `h1`
(`heading-order`), and a surface shown inline and in the side panel has two
landmarks with the same name (`landmark-unique`).

### Running the third-pass parts

```bash
cd frontend
npx vite --port 3802 --strictPort &
FORGE_BASE_URL=http://localhost:3802 npm run test:e2e -- tests/a11y.spec.ts --workers=4 --reporter=list
# live section (stack per .claude/skills/run-forge-locally; ALLOWED_ORIGINS must list the Vite origin):
FORGE_BASE_URL=http://localhost:5199 FORGE_LIVE_API=http://localhost:8100 \
  FORGE_LIVE_MONGO=mongodb://localhost:27117/forge \
  npm run test:e2e -- tests/a11y.spec.ts -g "live backend" --reporter=list
```

`FORGE_LIVE_MONGO` is the database the backend uses (its name, not the one in
`MONGODB_URL`'s path, if they differ: the app reads `forge`).

## Not covered

- **Real screen readers.** VoiceOver, NVDA, JAWS and TalkBack cannot be run in
  this environment, so announcements (live-region timing, verbosity of the
  combobox/menu patterns, reading order inside windows) were verified from the
  DOM and accessibility tree only, not by listening. A manual pass with
  VoiceOver (Safari) and NVDA (Firefox/Chrome) is still needed.
- **Contrast the pixel check cannot judge:** gradient-filled text
  (`background-clip: text`, skipped and listed), text inside iframes or shadow
  roots, text that only appears on hover, and colour over moving content (the
  3D scene is measured on one frame, with motion paused). Non-text contrast
  (1.4.11: icons, focus rings, chart marks) is still checked by hand only.
- **Zoom:** 1.4.4 browser text-only zoom to 200 %, 320 px at heights below
  640 px (1280x1024 at 400 % is 320x256: the OS shell keeps the composer and
  header, leaving little room for a window), Windows High Contrast /
  forced-colors mode, and speech input. Reflow and text spacing are covered for
  the screens listed in the third pass, not for every legacy page.
- **Pointer-only paths:** dragging windows by the title bar and resizing by the
  edges have keyboard equivalents (above) but no on-screen alternative for
  switch users other than maximise/tile (2.5.7 Dragging Movements is met by the
  maximise/tile buttons and the keyboard shortcuts, not by a dedicated control).
- **Live backend states not reached without an LLM key:** a kernel run that is
  actually streaming progress (runs fail at once with no key, so the failed
  status was scanned; the high-risk gate is seeded in Mongo), real review
  runs, `ProjectHistory` with long histories, the admin MFA gate, and a
  webhook list with entries (the backend refuses hostnames it cannot resolve,
  and this sandbox resolves none).
- **States still unopened:** hover cards; the survey's branch diagram and
  saved-drafts dialogs (no opener in the UI); survey conditional follow-up
  questions (none triggered by the served questions).
- **Moderate findings left:** inline thread surfaces skip from `h1` to `h4`;
  a surface shown inline and in the side panel repeats its landmark name.
- The landing page and `src/vendor/**` are out of scope (owned elsewhere).

## Running it

```bash
cd frontend
npx vite --port 3802 --strictPort &
FORGE_BASE_URL=http://localhost:3802 npm run test:e2e -- tests/a11y.spec.ts --workers=4 --reporter=list
# all violations as JSON lines:
A11Y_REPORT=/tmp/a11y.jsonl FORGE_BASE_URL=http://localhost:3802 npm run test:e2e -- tests/a11y.spec.ts --reporter=list
```
