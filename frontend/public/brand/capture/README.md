# Forge product capture

Real footage of the Forge app for the scroll-driven marketing site. Every frame comes from the
frontend in demo mode (`npx vite`, no `VITE_WS_URL`), driven with Playwright Chromium. Nothing
was generated or retouched. The only input we supplied is a 15-row CSV
(`q3-revenue-by-region.csv`: region, month, revenue, orders) uploaded through the composer.
`manifest.json` lists every file with its size, pixel dimensions, theme, viewport, alpha flag and
a description of what it shows.

- `stills/`: full-viewport screenshots, WebP q82. Desktop shots are 1440x900 CSS px at 2x
  (2880x1800). Phone shots are 390x844 at 2x (780x1688). Dark is the default theme; light
  versions exist for home, data analysis and Command Center.
- `planes/`: single UI elements (windows, cards, composer, chart, palette) with real alpha,
  WebP yuva420p. Each one was shot with the rest of the page hidden and the canvas cleared, plus
  a 32 to 48px transparent margin. They have no drop shadow, so add one in CSS when you layer
  them. `approval-approved` has a translucent background and needs a dark plate behind it.
- `clips/`: screen recordings made at 1440x900 and captured at 1728x1080. Each was encoded for
  scrubbing with `.claude/skills/scroll-craft/scripts/encode.sh`. `name.mp4` is the desktop
  master (1080p, gop 8, crf 20) and `name-m.mp4` is the mobile variant (720p, gop 4, crf 24).
  No clip has audio. `*-poster.webp` is each clip's own first frame.

Gaps:
- **Filters re-charting** could not be captured. The FilterBar on `data.analyze` surfaces comes
  from the live backend, and the demo planner never emits it. `palette-to-command-center`
  stands in as the fourth clip. Re-shoot against the live stack if the site needs this beat.
- **Approve with confirm**: the demo gate is medium risk, so Approve goes through without a
  confirmation dialog. The shell only confirms high and critical risk or destructive actions. The
  clip and stills show the card, then the "Deploy approved" result.
- The workflow canvas steps keep their default names ("Step 1" to "Step 4"), and React Flow's
  top and bottom handles give the edges an S-curve. That is how the product renders a graph
  built by hand.
- The greeting depends on the clock ("Good evening, Admin.").
