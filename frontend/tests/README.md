# Playwright end-to-end tests

| Spec | Needs |
| --- | --- |
| `os-shell.spec.ts` | Demo mode only: the Vite dev server (the shell's in-browser fake backend). |
| `a11y.spec.ts` | Demo mode (the Vite dev server). axe (WCAG 2.2 AA) plus pixel-measured contrast for what axe leaves "incomplete" (`tests/a11y/contrast.ts`) on the shell, A2UI gallery (`tests/a11y/gallery.html`), legacy pages and their dialogs, auth and public pages, toasts, the 3D studio, every survey step; keyboard walkthroughs; reflow at 320 px and text spacing (use `--workers=4`). The `live backend` section runs only with `FORGE_LIVE_API` (and `FORGE_LIVE_MONGO` for the seeded gate) against the live stack. See `docs/design/ACCESSIBILITY_AUDIT.md`. |
| `os-live.spec.ts` | The live stack (backend + Mongo + Redis), see the `run-forge-locally` skill. |
| `smoke-e2e.spec.ts`, `initiatives.spec.ts` | The live stack. |

## Running

Always run Playwright from `frontend/` through the project's own runner:

```bash
cd frontend
npx vite --port 3501 --strictPort &          # demo mode
FORGE_BASE_URL=http://localhost:3501 npm run test:e2e -- tests/os-shell.spec.ts --reporter=list
# equivalent: node node_modules/@playwright/test/cli.js test tests/os-shell.spec.ts --reporter=list
```

Pass `--reporter=list` when running unattended: the config's default `html`
reporter serves the report and waits when a test fails. Stop the Vite server
afterwards.

## Do not use `npx playwright`

`npx playwright` resolves bins from the npm workspace root. When the root has
no `node_modules/.bin/playwright` (agent worktrees, where only
`frontend/node_modules` is a symlink to the main checkout's, and also the
bun-installed main checkout), npx runs a *global* `playwright` instead. The
specs then import a second copy of `@playwright/test`, and every file fails
with "Playwright Test did not expect test.describe() to be called here" /
"No tests found".

`npm run test:e2e` (and `node node_modules/@playwright/test/cli.js`) use
`frontend/node_modules/.bin` first, so the runner and the specs share one copy.
`playwright.config.ts` checks this on load and stops with a
"Playwright runner mismatch" error naming both copies if they differ.

In an agent worktree, create the symlink if it is missing and never commit it:

```bash
ln -s /home/user/forge-ai/frontend/node_modules frontend/node_modules
```
