# Ember Night: Forge AI design language

Forge's interface follows the visual language of the Pulse AI SaaS Framer template, a copy of
which is in the owner's Framer workspace. It is adapted for a dense, agentic engineering tool.
We reuse the **style** (tokens, type, shapes, rhythm). We do **not** reuse the template's copy,
logo, brand name or illustrations.

## Principles

1. **Warm off-black canvas, one accent ("lit low and warmed").** Everything is near-monochrome:
   warm white ink (`#F3EFE9`) and ink-alpha hairlines on `#0C0B0A`, with tinted (never flat
   grey) secondary ink. Ember `#FF7A2E` is rare. Use it for state labels (`01 Plan`, `Pro`,
   `Live`), the active nav item marker, focus rings, live indicators and the one primary
   action of a public page. Never use it for large fills or body text. Text on a solid accent
   fill is always `text-on-accent` (accent ink `#160B04` in dark, white on the deeper light accent).
2. **Calm density.** Information-rich screens, but generous 16 to 24px gutters, quiet hairlines
   and no heavy shadows. Where depth is needed (`shadow-e1/e2/e3`), shadows have an offset and a
   soft blur and are tinted to the canvas hue (`--shadow-color`), never neutral black or slate. Hierarchy comes from type weight and contrast, not colour.
3. **Pills and soft cards.** Buttons, chips, segmented controls and badges are full pills
   (`rounded-pill`). One radius scale: 8px controls (`rounded-md`), 12px windows and cards
   (`rounded-lg`), 16px composers and large panels (`rounded-xl`; `2xl`/`3xl` alias to 16px).
   Hairlines are ink at 12% (`border-border`) and 22% (`border-border-strong`).
4. **Glass chrome.** Nav bars, secondary buttons and overlays use `bg-glass` (white 6%) with
   `border-glass-border` (white 12%) and `backdrop-blur`.
5. **Atmosphere, not decoration.** Hero areas and feature cards get depth from soft radial
   gradients (muted olive `#6E6E4D`, rust `#613020`, teal `#3D5757` fading to near-black)
   under a 30% black overlay. Don't use rainbow tiles, neon, chunky black borders or offset
   "brutal" shadows.
6. **Numbers in mono.** Metrics, prices, counts, costs, IDs and timestamps use
   `font-mono` (Intel One Mono) with `tabular` numbers.

## Tokens (see `frontend/src/index.css` and `tailwind.config.ts`)

The dark values are the `--ember-*` primitives at the top of `index.css`, the palette from
`design/scrollcraft/builds/forge-ai/TOKENS.md`. The public landing (`forge-landing.css`) reads the
same primitives, so the landing and the app cannot drift apart.

| Role | Tailwind | Dark value | Light value |
|---|---|---|---|
| Canvas | `bg-base` | `#0C0B0A` | `#FAF8F5` |
| Card / panel | `bg-panel` | `#161412` | `#FFFEFC` |
| Raised / hover | `bg-panel-alt`, `bg-surface-high` | `#1D1A17`, `#26221E` | `#F3F0EB`, `#E9E5DE` |
| Hairline | `border-border` / `border-border-strong` / `border-border-soft` | ink 12% / 22% / 6% | ink 12% / 22% / 6% |
| Text | `text-ink` / `text-muted` / `text-faint` | `#F3EFE9` / `#A9A196` / `#91897E` | `#1C1814` / `#585148` / `#6A6258` |
| Accent | `text-accent`, `bg-accent/[0.12]` | `#FF7A2E`, ember 12% | `#AA440C` (deepened for AA on paper) |
| Text on accent fill | `text-on-accent` | `#160B04` | white |
| Shadow hue | `--shadow-color` (`shadow-e1/e2/e3`) | `hsl(24 30% 3%)` | `hsl(28 30% 22%)` |
| Status | `text-ok` `text-warn` `text-error` `text-info` | green / amber / red / blue | deepened, AA on paper |

Every text token clears 4.5:1 on canvas, panel, raised and surface-high in dark, light and
high-contrast modes. High contrast keeps a black canvas, warm neutral surfaces, 85% hairlines and
a blue accent (`text-on-accent` is black there).

Never hard-code colours (`bg-black`, `text-white`, `#2563EB`, `bg-blue-500`, …). Use the tokens
so the light theme and high-contrast mode keep working. Raw JS colours for charts and canvas
come from `COLORS` in `src/lib/theme.ts`.

## Type

- Family: **Inter** with optical sizing, so large sizes render as Inter Display. Mono: **Intel One Mono**.
- Weights: 500 for headings, labels and buttons. 400 for body. Avoid 700+.
- Tracking: −0.02em on headings, −0.011em on body.
- Scale: `text-hero` 72, `text-display` 42, `text-headline` 32, `text-title` 20, `text-body` 15,
  `text-caption` 13, `text-xs` 12.
- Two-tone headings are a signature move. The first phrase is `text-ink`, the continuation is
  `text-muted`, for example "See the work. <muted>Know what's next.</muted>"

## Components

- **Button** (`components/ui/Button`):
  - `primary`: solid ink pill, the single main CTA per view.
  - `secondary`: glass pill.
  - `tonal`: ember tint, for agent and live actions.
  - `ghost`: for toolbars.
- **Badge**: pill. `accent` is the orange-12% step label (`01 Plan`, `Pro`, `Live`).
- **Card**: 16px radius, hairline, `bg-panel`. Feature cards may add an atmospheric radial gradient layer.
- **Stat tile**:
  - Icon in a 32px rounded square (`bg-ink/[0.06]`).
  - Label `text-caption text-muted`.
  - Value `font-mono text-headline`.
  - Delta `text-xs text-ok` with an arrow, and "vs last week" in `text-faint`.
- **List row** (dashboard "Active Projects"): 56px thumbnail or gradient swatch, title plus one
  muted line, a thin 4px progress bar with a percentage above it, a meta line ("12 tasks · 3/5
  members"), avatar stack, and a status pill on the right.
- **Sidebar** (app shell):
  - Logo at the top, then a `⌘K` search field.
  - Grouped nav with small `text-xs text-faint` group labels. The active item has `bg-ink/[0.06]` and white text.
  - Settings and Help near the bottom, with a user card (avatar, name, role) as the last item.
- **Segmented control**: a pill track `bg-ink/[0.06]`, with the active segment as a solid ink pill
  (like the Monthly/Yearly switch).

## Reference

Reference crops of the template (layout reference only; don't ship them):
`/tmp/claude-0/-home-user-forge-ai/d7c97e5b-4cff-5651-a9a6-4eda1167a7b8/scratchpad/{hero,dash,features,pricing}.png`
