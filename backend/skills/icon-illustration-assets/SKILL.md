---
name: icon-illustration-assets
version: 1.0.0
domain: design_tools
description: Creating and managing icons, illustrations, and image assets as a consistent, optimized, accessible library.
keywords: [icon, icons, icon set, svg, illustration, favicon, sprite, lucide, image optimization, asset pipeline, webp]
dependencies: [accessible-design-systems]
permissions: [read_repo]
departments: [design, engineering]
---
Use one icon family on a fixed grid, ship optimized SVGs as components, and give every meaningful image or icon an accessible name.

## Checklist
- [ ] Pick one icon library or style (stroke width, corner radius, grid) and stick to it.
- [ ] Size icons on a consistent scale (16/20/24) aligned with text sizes.
- [ ] Optimize SVGs (SVGO) and use currentColor so icons inherit theme colors.
- [ ] Wrap icons as components with size and label props.
- [ ] Label icon-only buttons with aria-label; hide decorative icons from screen readers.
- [ ] Pair ambiguous icons with text labels.
- [ ] Serve raster images in modern formats (WebP/AVIF) with responsive srcset and explicit dimensions.
- [ ] Lazy-load below-the-fold images; preload the hero image.
- [ ] Generate favicons and app icons for all required sizes and themes.
- [ ] Track asset ownership and licenses.

## Pitfalls
- Mixing outline and filled icons from different libraries on one screen.
- Multi-megabyte PNG illustrations shipped to mobile users.
