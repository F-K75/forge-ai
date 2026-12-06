# TOKENS: Forge AI landing

Source of truth in code: `frontend/src/components/landing/scroll/forge-landing.css`
(`:root:has(.fl)` block), which reads the shared `--ember-*` primitives in `frontend/src/index.css`.
The app's dark theme uses the same primitives (adopted in the app refresh), so the values live in one place.

Direction: **Ember Night, lit low and warmed.** The page is a live surface built from the
product's own parts, so it stays in the product's family rather than inventing a second brand.
The shift is from neutral near-black to a warm off-black with tinted secondary ink, and a
slightly softer ember accent that clears 4.5:1 for dark text on it. The app refresh can adopt
these six values directly.

| Role | Token | Value | Ember Night today | Note |
|---|---|---|---|---|
| Canvas | `--sc-canvas` | `#0c0b0a` | `#070707` | Warm off-black; no pure black |
| Surface | `--sc-surface` | `#161412` | `#111111` | Windows, rail items |
| Raised | `--fl-raised` | `#1d1a17` | `#181818` | Composer |
| Ink | `--sc-ink` | `#f3efe9` | `#ffffff` | Warm white |
| Ink soft | `--sc-ink-soft` | `#a9a196` | `#a8a8a8` | Tinted, never flat grey; ≥4.5:1 on canvas and surface |
| Accent | `--sc-accent` | `#ff7a2e` | `#ff6600` | One accent: live state, counts, focus, primary action |
| Accent ink | `--sc-accent-ink` | `#160b04` | n/a | Text on the accent |
| Shadow hue | `--sc-shadow-color` | `24 30% 3%` | n/a | Shadows tinted to the canvas |

Hairlines are ink at 12% / 22% (`--sc-hairline`, `--sc-hairline-strong`).

## Type

- Display and text: **Inter** (already loaded by `index.html`). Chosen on purpose, not by
  default: it is the face the product's surfaces render in, and this page is made of those
  surfaces. Display tracking `-0.035em` at h1, `-0.025em` at h2; weights 600 to 620.
- Mono: **Intel One Mono** (already loaded), only for data, counts, window titles and status
  lines, never as a "technical" costume.
- Scale: h1 `clamp(2.1rem, 1.3rem + 2.5vw, 3.4rem)`, h2 `clamp(1.45rem, 1.15rem + 1vw, 2.1rem)`,
  body 1rem / 1.62, measure 62ch. No display type above 3.4rem (live-surface grammar).

## Shape and depth

- Radius: 8px controls, 12px windows, 16px composer, pill only for suggestion chips (the shell's own idiom).
- Elevation: engine `--sc-e2` on windows, `--sc-e3` on composers; inset 1px top edge light.
- Capture planes (real alpha, no baked shadow) take `filter: drop-shadow(...)` so the shadow follows the alpha.

## Motion

- `--sc-ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)`), UI transitions 120 to 200ms, transform and opacity only.
- Scroll-driven values come from the engine's `--sc-p`; the signature move derives `--e`, `--dock`, `--sink`.
