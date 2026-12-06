# VERIFY: Forge AI landing

Served by `npx vite --port 3602 --strictPort` from `frontend/`, route `/home`, shot with the skill's
`shoot.mjs` (playwright-core in a scratch dir, installed Chrome at `/usr/bin/google-chrome`).
Contact sheets: `lab/sheet-{shots,mobile,reduced,compact}.webp`.

## Harness runs (final, after the capture merge)

| Run | Viewport | Length | Dead scroll | Contrast | Console |
|---|---|---|---|---|---|
| desktop | 1440x900 | 11.7vh, 7 acts | none | all cues ≥4.5:1 worst frame | clean |
| phone | 390x844 | 12.7vh | none | all clear | clean |
| reduced motion | 1440x900 | 11.7vh | none | all clear | clean |
| compact phone | 360x640 | 14.0vh | none | all clear | clean |

Act shape: flow > pin > flow > pan > pin > flow > pin. Assemble stage and gateway stage publish
`data-sc-verify-state` (rounded dock / pane values, route hop); reduced motion declares the
assembled hold with `data-sc-verify-hold`.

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

- A real phone (iOS video decoding is moot: the page plays no clips; touch scroll feel and Safari
  `:has()` / `inert` support were not tested on a device).
- Keyboard pass was done in code (skip link, focus-visible ring, inert decorative planes, the
  gate's real buttons) but not walked with a screen reader.
- The production deployment root; only `vite build` succeeded locally.
- The intent the visitor types is not passed to /signup (nothing on the signup side reads it).
