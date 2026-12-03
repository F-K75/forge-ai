---
name: theming-dark-mode
version: 1.0.0
domain: design_tools
description: Implementing light, dark, and brand themes with semantic color tokens, CSS variables, and contrast checked in every theme.
keywords: [dark mode, light mode, theming, theme switch, color scheme, prefers-color-scheme, css variables, semantic color, brand theme, white-label]
dependencies: [accessible-design-systems]
permissions: [read_repo]
departments: [design]
---
Theme through semantic tokens (surface, text, border, accent) mapped per theme, never through per-component color overrides, and check contrast in every theme.

## Checklist
- [ ] Define semantic color tokens (bg, surface, text-primary, text-muted, border, accent, danger) separate from raw palette values.
- [ ] Map each semantic token per theme via CSS variables on a root attribute or class.
- [ ] Respect prefers-color-scheme by default and persist the user's explicit choice.
- [ ] Avoid flash of wrong theme: set the theme attribute before first paint.
- [ ] Check text and UI contrast (4.5:1 text, 3:1 UI) in every theme.
- [ ] Adjust elevation in dark mode with lighter surfaces, not heavier shadows.
- [ ] Provide theme-aware images, logos, and chart palettes.
- [ ] Replace hard-coded hex values in components with tokens; lint for raw colors.
- [ ] Test focus rings, disabled states, and selection colors in each theme.
- [ ] Document how to add a new brand theme without touching components.

## Pitfalls
- Inverting colors mechanically so brand and status colors lose meaning.
- Components with hard-coded white backgrounds that break dark mode.
