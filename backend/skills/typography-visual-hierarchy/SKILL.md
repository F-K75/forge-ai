---
name: typography-visual-hierarchy
version: 1.0.0
domain: design_tools
description: Setting typography and visual hierarchy with type scales, font pairing, spacing, and grids for readable, scannable interfaces.
keywords: [typography, type scale, font pairing, font, line height, visual hierarchy, whitespace, spacing scale, readability, line length, heading levels]
dependencies: [accessible-design-systems]
permissions: [read_repo]
departments: [design, engineering]
---
Use a small modular type scale, limited weights, and consistent spacing so importance is obvious at a glance and text is comfortable to read.

## Checklist
- [ ] Define a modular type scale (e.g. 1.2 or 1.25 ratio) with 5-7 sizes as tokens.
- [ ] Limit to one or two font families and a few weights.
- [ ] Set body text at 16px+ with 1.4-1.6 line height and 45-80 character line length.
- [ ] Establish hierarchy with size, weight, and color contrast, not only with size.
- [ ] Use a spacing scale (4/8 px base) for margins and gaps; group related items closer.
- [ ] Align to a layout grid and consistent content widths.
- [ ] Map visual headings to semantic heading levels in order.
- [ ] Load fonts efficiently: subset, preload, and font-display swap.
- [ ] Check readability in dark mode and at 200% zoom.
- [ ] Audit screens for one clear primary focal point each.

## Pitfalls
- Five competing bold headings so nothing stands out.
- Light gray body text that fails contrast for readability.
