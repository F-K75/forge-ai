import { appendFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test, expect, type Page } from '@playwright/test'

// Accessibility (WCAG 2.2 AA) checks for everything except the landing page.
// Runs axe-core in the browser on each key screen in dark, light and
// high-contrast at desktop (1440x900) and phone (390x844) sizes, and fails on
// serious or critical violations. Demo mode only (the Vite dev server):
//   npx vite --port 3802 --strictPort &
//   FORGE_BASE_URL=http://localhost:3802 npm run test:e2e -- tests/a11y.spec.ts --reporter=list
// A11Y_REPORT=<file> appends every violation (any impact) as JSON lines, for
// the audit in docs/design/ACCESSIBILITY_AUDIT.md.

const require = createRequire(import.meta.url)
function axePath(): string {
  try {
    return require.resolve('axe-core/axe.min.js')
  } catch {
    // axe-core is a dependency of vitest-axe; with an isolated install it is
    // not hoisted to frontend/node_modules.
    return createRequire(require.resolve('vitest-axe')).resolve('axe-core/axe.min.js')
  }
}
const AXE = axePath()

type Theme = 'dark' | 'light' | 'high-contrast'
const THEMES: Theme[] = ['dark', 'light', 'high-contrast']
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
} as const
type ViewportName = keyof typeof VIEWPORTS

interface AxeViolation {
  id: string
  impact: string | null
  help: string
  tags: string[]
  nodes: { target: string[]; failureSummary?: string }[]
}

async function runAxe(page: Page, label: string, opts: { include?: string } = {}): Promise<AxeViolation[]> {
  // Let entrance animations and lazy chunks settle so contrast is measured on final colours.
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(400)
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE })
  const violations = (await page.evaluate(async (include) => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, o: unknown) => Promise<{ violations: unknown[] }> } }).axe
    const res = await axe.run(include ? { include: [include] } : document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      resultTypes: ['violations'],
    })
    return res.violations
  }, opts.include ?? null)) as AxeViolation[]
  const report = process.env.A11Y_REPORT
  if (report) {
    for (const v of violations) {
      appendFileSync(
        report,
        JSON.stringify({ screen: label, id: v.id, impact: v.impact, help: v.help, tags: v.tags, nodes: v.nodes.slice(0, 4).map((n) => ({ target: n.target, summary: n.failureSummary?.slice(0, 300) })), count: v.nodes.length }) + '\n',
      )
    }
  }
  return violations
}

function blocking(violations: AxeViolation[]) {
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
}

async function prepare(page: Page, theme: Theme, viewport: ViewportName) {
  await page.setViewportSize(VIEWPORTS[viewport])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((mode) => {
    if (!sessionStorage.getItem('a11y-seeded')) {
      localStorage.clear()
      sessionStorage.setItem('a11y-seeded', '1')
    }
    localStorage.setItem('forge-theme-mode', mode)
  }, theme)
}

async function home(page: Page) {
  await page.goto('/os')
  await expect(page.getByLabel('Message Forge')).toBeVisible()
}

async function ask(page: Page, prompt: string) {
  const box = page.getByLabel('Message Forge')
  await box.fill(prompt)
  await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled()
  await box.press('Enter')
  // Turn finished: the composer's Stop button is gone again.
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 20_000 })
}

interface Screen {
  name: string
  /** Phone-only, desktop-only or both. */
  viewports?: ViewportName[]
  open: (page: Page, theme: Theme) => Promise<void>
}

const SCREENS: Screen[] = [
  { name: 'os home', open: home },
  {
    name: 'os session with windows',
    open: async (page) => {
      await home(page)
      await ask(page, 'Chart revenue by region')
      await ask(page, 'Compare models for coding')
      await expect(page.locator('[data-window-kind="surface"]')).toHaveCount(2)
    },
  },
  {
    name: 'os approval card + run status',
    open: async (page) => {
      await home(page)
      await ask(page, 'Approve the production deploy gate')
      await ask(page, "How's the storefront run going?")
    },
  },
  {
    name: 'os side panel',
    viewports: ['desktop'],
    open: async (page) => {
      await home(page)
      await ask(page, 'Compare models for coding')
      await page.locator('[data-window-kind="surface"]').getByRole('button', { name: 'Move to side panel' }).click()
      await expect(page.getByTestId('os-panel-dock')).toBeVisible()
    },
  },
  {
    name: 'os minimised shelf',
    viewports: ['desktop'],
    open: async (page) => {
      await home(page)
      await ask(page, 'Compare models for coding')
      await page.getByRole('button', { name: /^Minimize / }).first().click()
      await expect(page.getByRole('list', { name: 'Minimized windows' })).toBeVisible()
    },
  },
  {
    name: 'os command palette',
    open: async (page) => {
      await home(page)
      await page.keyboard.press('Control+KeyK')
      await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
    },
  },
  {
    name: 'os capability library',
    open: async (page) => {
      await home(page)
      await ask(page, 'What can you do?')
      await expect(page.getByText(/Capability library/).first()).toBeVisible()
    },
  },
  {
    name: 'os composer attachments + model menu',
    open: async (page) => {
      await home(page)
      await page.locator('input[type="file"]').first().setInputFiles({ name: 'sales.csv', mimeType: 'text/csv', buffer: Buffer.from('region,revenue\nEU,10\nUS,20\n') })
      await expect(page.getByRole('list', { name: 'Attachments' })).toBeVisible()
      await page.getByRole('button', { name: /^Model: / }).click()
    },
  },
  { name: 'legacy projects', open: (page) => legacy(page, '/projects') },
  { name: 'legacy approvals', open: (page) => legacy(page, '/approvals') },
  { name: 'legacy billing', open: (page) => legacy(page, '/billing') },
  { name: 'legacy settings', open: (page) => legacy(page, '/settings') },
  { name: 'legacy skills', open: (page) => legacy(page, '/skills') },
  { name: 'legacy protocols', open: (page) => legacy(page, '/protocols') },
  { name: 'auth login', open: (page) => page.goto('/login').then(() => {}) },
  { name: 'auth signup', open: (page) => page.goto('/signup').then(() => {}) },
  { name: 'auth forgot password', open: (page) => page.goto('/forgot-password').then(() => {}) },
  { name: 'auth reset password', open: (page) => page.goto('/reset-password?token=demo').then(() => {}) },
  { name: 'public docs hub', open: (page) => page.goto('/docs').then(() => {}) },
  { name: 'public doc page', open: (page) => page.goto('/docs/architecture').then(() => {}) },
  { name: 'public privacy', open: (page) => page.goto('/privacy').then(() => {}) },
  { name: 'public terms', open: (page) => page.goto('/terms').then(() => {}) },
  {
    name: 'a2ui component gallery',
    open: async (page, theme) => {
      await page.goto(`/tests/a11y/gallery.html?theme=${theme}`)
      await expect(page.locator('[data-sample]').first()).toBeVisible()
    },
  },
  {
    name: 'confirm dialog',
    open: async (page, theme) => {
      await page.goto(`/tests/a11y/gallery.html?confirm=1&only=Text&theme=${theme}`)
      await page.getByRole('button', { name: 'Open confirm' }).click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
    },
  },
]

async function legacy(page: Page, path: string) {
  await page.goto(path)
  const win = page.locator('[data-window-kind="legacy_route"]')
  await expect(win).toBeVisible()
  await expect(win.locator(`[data-legacy-route="${path}"]`)).toBeAttached()
}

test.describe('accessibility: axe (WCAG 2.2 AA)', () => {
  for (const screen of SCREENS) {
    for (const viewport of screen.viewports ?? (['desktop', 'phone'] as ViewportName[])) {
      for (const theme of THEMES) {
        test(`${screen.name} [${theme}, ${viewport}]`, async ({ page }) => {
          await prepare(page, theme, viewport)
          await screen.open(page, theme)
          const violations = await runAxe(page, `${screen.name} [${theme}, ${viewport}]`)
          expect(blocking(violations), 'serious/critical axe violations').toEqual([])
        })
      }
    }
  }
})
