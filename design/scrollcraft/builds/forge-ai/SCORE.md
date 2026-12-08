# SCORE: Forge AI

## Grammar: Live surface (uniqueness.md §2.3)

The honest pitch is "watch what it does", and the product's parts can run on the page: the A2UI
registry renders real catalog components from sample messages, so the honesty rule holds (real markup,
real logic, sample data labelled as a sample session on the face of the page).

Why the other seven lost:

- **Filmic one-shot**: needs generated footage (no generation key) and would be a painting of the
  product; it also forbids the tool chrome that is the product.
- **Chaptered editorial**: reading about agents is the problem; long-form puts the product in a caption.
- **Continuous world**: no geography to travel; requires worldflight legs we cannot generate.
- **Typographic poster**: the asset that converts is the running surface, not a sentence.
- **Gallery / catalog**: one product, not a range; labelling the org as objects flattens how it works.
- **Split stage**: needs a "manual" column we would have to invent, i.e. invented comparisons.
- **Rhythmic cutlist**: bans pin and dwell, and the approval gate is a held state by nature.

Live surface constraints applied: app chrome is the nav (a shell top bar with a tab strip), no
wordmark-plus-CTA marketing bar, no scrims, no full-bleed photography, no kinetic stacks, no display
headings; copy lives in the surface idiom (status lines, panel titles, help notes). Bans honoured:
no `scrub`, `kinetic`, `spotlight`; no `drift` at all (one ground). Close is an actual input.

## Fingerprint gate

Registry `design/scrollcraft/FINGERPRINTS.md` is empty: nothing to clear. Gate passes 6/6 by
definition. The planned row is appended after verification.

## Signature move

**Intent tether + assembly.** The visitor's chosen sentence is the title of the assembled workspace,
the subject of the governed run, and the pre-filled text of the closing composer. Assembly is bespoke
page code (`signature.ts`) reading act `--sc-p`, not a kit device.

## Score

| # | Act | Beat | Device | Span | Why this one |
|---|---|---|---|---|---|
| 1 | Intent (hero) | Recognition | `flow` + `parallax` + pointer depth | natural, ~1.15vh | A natural-flow hero lets the planes separate at different rates as the visitor leaves; no pin before the peak's pin |
| 2 | Assemble | Turn (PEAK) | `pin` + bespoke `--sc-p` assembly | **3.2** | Held breath, then the largest visual change on the page; the frame holds while state advances |
| 3 | Govern | Substance | `reveal` (approval pane wipes in) + `--sc-p` stepper in flow | natural, ~1.4vh | A wipe is a change of state: the run arrives at the gate |
| 4 | Skills | Range | `pan` | 2.2 | Lateral travel reads as breadth |
| 5 | Gateway | Openness | `pin` + `--sc-p` route trace | 1.6 | The frame holds while one request walks through protocols to providers |
| 6 | Plans + Help | Terms | `flow` + `in` | natural | Administrative; compressed, short stagger |
| 7 | Close | Commitment | `pin` (hold) + real input | 1.2 | The page stops and hands over an input |

Families: flow/parallax, pin, reveal, pan, pin, flow+in, pin. Five distinct families; no family twice in a
row; zero scrub. Peak span 3.2 against the next largest 2.2. Planned length about 11 to 12
viewport-heights over 7 acts, outside the 13.6 to 13.8 band.

## Layer contract (hero)

| Plane | Asset | Movement | Contact / occlusion |
|---|---|---|---|
| Far | Shell backdrop: dim window outlines of the workspace (`capture: os-home` when merged) | parallax -1.6, smallest pointer shift | Sits behind everything; never carries copy |
| Mid | Three real catalog windows (Agents, Tasks, Diff) or capture stills | parallax -0.9 / -0.6, pointer 10 to 16px | Scattered around the composer, never over the h1 |
| Focal | Composer + h1 + sub (semantic HTML) | 1x (copy rides the page) | Always fully readable |
| Near | Real `ApprovalCard` fragment, oversized, cropped by the frame edge, softened | parallax +0.8, strongest pointer | Crosses the lower-right corner, overlaps one mid window, clears the composer |
| Atmosphere | Ember light pool behind the composer, grain | static | Separation only |

Opening: scattered windows at depth around a composer. Midpoint: the windows fall back and the
composer is alone. Exit: (act 2) the windows return and dock.

## Mobile composition

Hero: two mid windows only (stacked at top-left/bottom-right corners, smaller), no near plane, h1 at
`--sc-t-2xl`. Assembly: windows dock into a single column of stacked panes (tab-like) above the
docked composer; travel distances are shorter. Rail cards narrower. Gateway lists stack.

## Reduced motion

No pinned space is added for motion. The hero keeps its depth statically (scale, overlap, softness).
The assembled workspace is shown already docked. Route trace drawn complete. Rail becomes the engine's
scroll region.

## Assets as shipped (after capture merge, commit 6e22dbf)

Hero planes resolve through `captureAssets.ts`: far `stills/desktop-tiled-windows-dark.webp`
(blurred, 10%), mid `planes/window-run-42-dark.webp`, `planes/window-model-comparison-dark.webp`,
`planes/chart-surface-dark.webp`, near `planes/approval-card-high-risk-dark.webp` (blurred; the live
high-risk gate capture since 2026-12-08). CSS
`drop-shadow` follows each plane's alpha. The assemble and govern acts stay on the live A2UI
catalog render (the claim "rendered by that catalog" depends on it). Clips are not used: the
live-surface grammar bans `scrub`. Nothing generated.

Govern's gate is high risk, as the product rates a pre-delivery gate, and Approve / Reject open the
shell's real confirm dialog (in-page component, no video). The live filters capture stays in the
library: no beat needs it and the grammar bans the scrub it would need (see VERIFY.md).
