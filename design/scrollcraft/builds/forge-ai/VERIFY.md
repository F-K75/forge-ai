# VERIFY: Forge AI landing

Served by `npx vite --port 3801 --strictPort` from `frontend/`, route `/home`, shot with the skill's
`shoot.mjs` (playwright-core in a scratch dir, installed Chrome at `/usr/bin/google-chrome`).
Contact sheets: `lab/sheet-{shots,compact,mobile,reduced}.webp` (`compact` is now the 1280x800
desktop run; it replaced the 360x640 phone sheet).

## Harness runs (final, after the overlap / width / a11y pass)

| Run | Viewport | Length | Dead scroll | Contrast | Console |
|---|---|---|---|---|---|
| desktop | 1440x900 | 11.7vh, 7 acts | none | all cues ≥4.5:1 worst frame | clean |
| compact desktop | 1280x800 | 12.0vh | none | all clear | clean |
| phone | 390x844 | 12.7vh | none | all clear | clean |
| reduced motion | 1440x900 | 11.7vh | none | all clear | clean |

## Overlap and widths (own Playwright probe, assemble act at p 0.3 to 0.85)

1. **Docked composer over the Change window** (1440x900, ~22% page scroll): the Change window flew in
   from below (`--fy: 60vh`) and, while settling, slid under the already-docked "You" line, hiding
   "return order". Every flight path now ends above the composer band (Change enters from the right,
   `--fy` ≤ 0 on phone too). Probe: no window rect intersects the docked composer at any sampled
   p ≥ 0.4 on 1440x900, 1280x800, 1366x768, 768x1024, 390x844 (the only intersections are at p 0.3,
   while the composer itself is still travelling down).
2. **Org / Tasks overflow at 1280x800 and 1366x768**: the windows' contents are real catalog
   components with fixed type, taller than the cells on short viewports (overflow 62 to 128px into
   the fade). `useDockFit` measures the grid at its natural height once per resize (and when the
   stage or the intent changes) and sets CSS `zoom` so it fits; the grid lays out at the zoomed size,
   so the fly-in transforms are untouched and the peak keeps the same travel. Portrait tablets
   (601 to 860px) get a two-column layout: Org across the top in three columns, Run | Tasks, Change.
   Measured zoom and worst overflow past the fade start (negative = clear):

   | Viewport | Zoom | Worst overflow |
   |---|---|---|
   | 1920x1080 | 1 | 0px (Tasks exactly fits) |
   | 1680x1050 | 1 | 0px |
   | 1440x900 | 0.99 | 0px |
   | 1366x768 | 0.78 | 0px |
   | 1280x800 | 0.82 | 0px |
   | 1024x768 | 0.73 | 0px |
   | 768x1024 | 0.86 | 0px |
   | 390x844 | 0.86 (floor) | still fades (phone keeps the stacked tab-like panes; unchanged by design) |

   Engines without `zoom` (Firefox < 126) fall back to the previous fade mask.

## Safari / WebKit

Playwright WebKit is **not available** here: `webkit.launch()` fails (no `/opt/pw-browsers/webkit-2359`)
and `playwright install webkit` cannot download through the proxy. So nothing was run in WebKit.
Instead the page no longer depends on either feature:

- `:has()`: engine tokens were scoped with `:root:has(.fl)`; now `html.fl-root`, a class the page
  sets in a layout effect while mounted and removes on leave (unit-tested).
- `inert`: decorative hero planes keep `inert` + `aria-hidden`, and every focusable descendant also
  gets `tabindex=-1` (MutationObserver keeps it current). Chrome tab walk with every `inert`
  attribute stripped: no focus ever lands inside an aria-hidden subtree (unit-tested on the fallback
  windows, which contain the gate's buttons).
- Not tested in Safari: `zoom` (supported in Safari), `color-mix` (needs Safari 16.2+),
  `overflow: clip` (16+), `svh` (15.4+), touch scroll feel, iOS focus scrolling.

## Accessibility (axe-core 4.13 injected into Chrome via Playwright)

| Run | Before | After |
|---|---|---|
| desktop 1440x900, top / mid / bottom | 22 / 22 / 0 nodes | 0 / 0 / 0 |
| phone 390x844, top / mid / bottom | 14 / 14 / 0 | 0 / 0 / 0 |
| reduced motion, top / mid / bottom | 0 / 0 / 0 | 0 / 0 / 0 |
| after keyboard interaction (approve, radio, FAQ) | n/a | 0 (desktop and reduced phone) |

All 72 were `color-contrast`: skill cards dimmed to 0.55 opacity before the rail reached them (4.01
and 2.94:1) and unlit gateway entries at 3.55:1. Cards now settle by position; unlit entries use the
soft ink and the request lights them with an accent tick.

Keyboard walk (Tab x31, desktop): skip link, brand, 5 tabs, Sign in, Start building, composer,
Assemble, 3 sample-prompt chips (aria-pressed), the Change code block (scrollable region), Approve,
Reject, docs link, billing radio group (one stop, arrows), 6 FAQ buttons, closing composer, Start
building, Sign in, Docs, Privacy, Terms. Every stop has a visible ring and is scrolled into view by
the engine. Fixes: skip link now moves focus to `<main>`; Assemble moves focus to the workspace
heading; the composer textarea had no ring (now outlined); deciding the gate removed the focused
button and dropped focus to `<body>` (focus now goes to the gate window, and a `role=status` line
announces "Approved. Written to the sample audit log at …"); the scroll-driven "n of 4" counter was
an `aria-live` region and would chatter on scroll (removed). Semantics: banner, Primary nav, main,
one h1, h2 per act with h3 below, Legal nav; decorative planes and the route line aria-hidden.
Not done: a real screen reader pass (VoiceOver / NVDA).

Act shape: flow > pin > flow > pan > pin > flow > pin. Assemble stage and gateway stage publish
`data-sc-verify-state` (rounded dock / pane values, route hop); reduced motion declares the
assembled hold with `data-sc-verify-hold`.

## Live-capture pass (2026-12-08): confirm step in Govern

Two moments were captured against the real stack (see `frontend/public/brand/capture/README.md`,
"Live captures"). Decisions:

- **High-risk confirm: integrated, in-page, with the product's own component.** The real kernel rates a
  pre-delivery gate high risk, so the sample gate ("Release to production") now carries `riskLevel:
  "high"` (it said medium, which understated the product), and Approve / Reject go through the shell's
  real `ConfirmDialogHost` / `requestConfirm` using the shell's rule (high or critical risk, or a
  destructive action). It strengthens the act's feeling (control: you are asked twice) without adding
  scroll, a device or video; nothing appears until the visitor presses a button. The hero's near plane
  now uses the live `approval-card-high-risk-dark` capture so the hero and the act agree.
- **Filters re-charting: not integrated; stays in the capture library.** No beat needs it (the journey is
  build, govern, range, openness, terms), its value is the re-aggregation itself, which a still cannot
  show and a scrubbed clip is banned by the live-surface grammar, and a live FilterBar in the peak would
  add a second interaction competing with the assembly.

Re-run at the same three settings (vite on :3951, `/home`):

| Run | Length | Dead scroll | Contrast | Console |
|---|---|---|---|---|
| desktop 1440x900 | 11.7vh, 7 acts (flow > pin > flow > pan > pin > flow > pin) | none | all cues clear 4.5:1 | clean |
| phone 390x844 | 12.7vh | none | all clear | clean |
| reduced motion 1440x900 | 11.7vh | none | all clear | clean |

axe-core (desktop, phone, reduced; top / mid / bottom, plus with the dialog open and after confirming):
0 violations everywhere. Keyboard, all three runs: Enter on Approve opens the dialog with focus on
Cancel; Tab cycles Cancel, confirm, Cancel (trapped); Escape closes it with nothing decided and focus
back on Approve; confirming writes the sample audit entry, the status line announces it, and focus lands
on the gate group. Contact sheets `lab/sheet-{shots,mobile,reduced}.webp` replaced; `sheet-compact`
(1280x800) is from the previous pass.

## Superseded findings

1. Run 1 (placeholders): CONTRAST FAIL 2.31:1 on the assemble status line ("Windows assembled
   around your prompt") as panes flew under it. Fixed by giving the status line its own canvas
   plate (a sibling plate under the line, not a full-frame scrim). Run 2: all clear.
2. Run 1: two console 404s (capture manifest not yet merged). Gone after merging the capture
   commit 6e22dbf; every capture key resolves to a file the shipped manifest lists (unit test).
3. Run 1 phone: hero task window sat behind the h1. Recomposed the phone hero (smaller planes,
   masked tall plane, copy anchored low). Reshot.
4. Skills rail: first cards entered at the 0.55 opacity floor and read as failing to load;
   settle formula now starts card one at full opacity. Rail overflow measured by eye on the
   sheet: it travels the full lead + 9 domains + end note at 1440 (≈3,500px rail vs 1,440 viewport).

## Feel check (cold, then diffed against BRIEF.md)

| Act | Intended | Felt (cold, one word) | Change |
|---|---|---|---|
| Intent | curiosity, then hush | curiosity | Hush reads at assemble p≈0 to 0.2 (composer alone) rather than in the hero tail; accepted, it is the same authored silence |
| Assemble (peak) | awe | satisfaction / "click" | Largest visual change on the sheet and the largest span (3.2). Kept |
| Govern | control | control | none |
| Skills | breadth | breadth | first-card opacity fix (above) |
| Gateway | confidence | flat | route trace was a thin line at 5rem; enlarged to 9rem and 3px stroke so the request visibly travels. Still the quietest act; demoted, not cut |
| Plans | reassurance | reassurance | none |
| Close | readiness | ready / settled | none; the close holds with content (composer, Sign in, legal footer) |

Peak check: the assemble act is the biggest change on the desktop and phone sheets and holds the
most scroll room. The act before it (hero exit) is quieter. The end resolves on the composer.

## Not verified

- A real phone or any WebKit build (see Safari / WebKit above: the page no longer needs `:has()`
  or `inert`, but it has not been rendered in Safari).
- Keyboard was walked in Chrome (above); no screen reader was run.
- The production deployment root; only `vite build` succeeded locally.
- The intent the visitor types is not passed to /signup (nothing on the signup side reads it).
