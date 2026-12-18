# Forge product capture

Real footage of the Forge app for the scroll-driven marketing site. Most frames come from the
frontend in demo mode (`npx vite`, no `VITE_WS_URL`); the assets marked `"source": "live"` in the
manifest were shot against the real stack (see **Live captures** below). All of it was driven with
Playwright Chromium. Nothing was generated or retouched. The only input we supplied is a 15-row CSV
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
  No clip has audio. `*-poster.webp` is each clip's own first frame. Playwright's recorder drew the
  1440x900 page into the top-left of a 1728x1080 frame with a grey border; every clip (demo and
  live) is now cropped to the page before encoding, so the masters are the page upscaled to 1080p.

## Live captures (2026-12-07)

Shot against the real stack: FastAPI backend, MongoDB 9.0.8 and Redis on scratch ports, migrations
and `ensure_os_indexes` run, **no LLM key** (the OS intent step falls back to its phrase rules, which
is how these prompts route), a test user registered through `/auth/register` and a project
"Storefront". Nothing from that database is in this repo.

- **Filters re-charting** (`*-filters-*`, `window-data-analysis-filtered`, `filter-bar`,
  `clips/filters-rechart`): the same 15-row CSV uploaded through the composer with "Chart revenue
  by region". The live `data.analyze` surface carries a FilterBar (Search, region, month); choosing
  month = Sep re-aggregates the chart from the embedded rows (axis 600K to 220K), region = Europe
  narrows it to one region. The summary line above the bar keeps describing the whole file.
- **High-risk approval with confirm** (`*-approval-high-risk-*`, `*-approval-confirm-*`,
  `approvals-clear`, `approval-confirm-dialog`, `clips/approve-confirm`): a kernel run started with
  `POST /v1/projects/{id}/kernel/runs` (`require_delivery_approval: true`, one `delivery`-department
  task "Deploy storefront v2.4 to production", the same shape `backend/tests/test_kernel_gate_decisions.py`
  uses). The kernel parks the run at its real `pre_delivery_approval` gate; asking "What needs my
  approval?" routes to `governance.approvals`, which rates that gate **high** risk, so Approve opens
  the shell's confirm dialog. Confirming approves the gate through the durable gate path (the audit
  log records it). After a decision the live card itself does not change (the action settles
  silently), so the clip ends on the confirmed card and `desktop-approvals-clear` shows the follow-up
  question answering "Nothing needs your approval". The approved task then fails for lack of a model
  key; that part is not shown.

Gaps:
- The demo-mode gate (`approve-gate`, `*-approval-card-*`) is medium risk, so it has no confirm
  step; the live captures above cover the high-risk confirm.
- Live FilterBar selects list "All" twice when opened (a product quirk, not visible closed).
- The workflow canvas steps keep their default names ("Step 1" to "Step 4"), and React Flow's
  top and bottom handles give the edges an S-curve. That is how the product renders a graph
  built by hand.
- The greeting depends on the clock ("Good evening, Admin.").
