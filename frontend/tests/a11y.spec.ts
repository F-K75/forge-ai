import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { pixelContrast, type IncompleteNode } from './a11y/contrast'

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

/** Last scan's `color-contrast` nodes that axe could not decide (see `./a11y/contrast.ts`). */
let lastIncompleteContrast: IncompleteNode[] = []

async function runAxe(page: Page, label: string, opts: { include?: string } = {}): Promise<AxeViolation[]> {
  // Let entrance animations and lazy chunks settle so contrast is measured on final colours.
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {})
  await page.waitForTimeout(400)
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE })
  const { violations, incomplete } = (await page.evaluate(async (include) => {
    type R = { id: string; nodes: unknown[] }
    const axe = (window as unknown as { axe: { run: (ctx: unknown, o: unknown) => Promise<{ violations: R[]; incomplete: R[] }> } }).axe
    const res = await axe.run(include ? { include: [include] } : document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      resultTypes: ['violations', 'incomplete'],
    })
    return { violations: res.violations, incomplete: res.incomplete.find((r) => r.id === 'color-contrast')?.nodes ?? [] }
  }, opts.include ?? null)) as { violations: AxeViolation[]; incomplete: IncompleteNode[] }
  lastIncompleteContrast = incomplete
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

/**
 * Measures the text axe left "incomplete" on colour contrast against the
 * rendered pixels behind it; returns the failures as readable lines.
 */
async function measuredContrastFailures(page: Page, label: string): Promise<string[]> {
  const res = await pixelContrast(page, lastIncompleteContrast)
  const report = process.env.A11Y_REPORT
  if (report) {
    for (const c of res.checked) appendFileSync(report, JSON.stringify({ screen: label, id: 'pixel-contrast', ...c, pass: c.ratio >= c.required }) + '\n')
    for (const s of res.skipped) appendFileSync(report, JSON.stringify({ screen: label, id: 'pixel-contrast-skipped', ...s }) + '\n')
  }
  return res.failures.map((f) => `${f.ratio}:1 < ${f.required}:1 "${f.text}" fg ${f.fg} on ${f.bg} (${f.reason}) -> ${f.target}`)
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
  const pathname = path.split('?')[0]
  await expect(win.locator(`[data-legacy-route^="${pathname}"]`).first()).toBeAttached()
}

// ---- Second pass: the legacy pages the first pass did not scan, and the
// dialogs, drawers and popovers they open (all inside OS windows).
const P = '/p/demo-project'
const INIT = `${P}/initiatives/init-fintech-ledger`
const legacyWin = (page: Page) => page.locator('[data-window-kind="legacy_route"]').first()
/** The topmost open modal dialog or drawer (OS windows are non-modal dialogs). */
const modal = (page: Page) => page.locator('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]').last()

SCREENS.push(
  { name: 'page command center', open: (page) => legacy(page, '/command') },
  { name: 'page agents', open: (page) => legacy(page, '/agents') },
  {
    name: 'page project agents kernel + inspector',
    open: async (page) => {
      await legacy(page, `${P}/agents`)
      await expect(legacyWin(page).getByRole('tab', { name: 'Orchestration Kernel' })).toHaveAttribute('aria-selected', 'true')
      await expect(legacyWin(page).getByRole('region', { name: 'Multi-Agent Collaboration Inspector' })).toBeVisible()
    },
  },
  ...(['Visual Graph', 'Execution Timeline', 'Agent Roster', 'Deliverables'] as const).map(
    (view): Screen => ({
      name: `page agents view ${view}`,
      viewports: ['desktop'],
      open: async (page) => {
        await legacy(page, '/agents')
        await legacyWin(page).getByRole('tab', { name: view }).click()
      },
    }),
  ),
  ...(['Repair Loops', 'Skills', 'Protocols', 'Worktrees', 'Memory', 'Traces', 'Delegations'] as const).map(
    (tab): Screen => ({
      name: `page agents kernel inspector ${tab}`,
      viewports: ['desktop'],
      open: async (page) => {
        await legacy(page, `${P}/agents`)
        await legacyWin(page).getByRole('tablist', { name: 'Inspector views' }).getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
      },
    }),
  ),
  {
    name: 'dialog agents agent inspector drawer',
    open: async (page) => {
      await legacy(page, '/agents')
      await legacyWin(page).getByRole('tab', { name: 'Agent Roster' }).click()
      await legacyWin(page).getByRole('button', { name: /^Inspect / }).first().click()
      await expect(modal(page)).toBeVisible()
    },
  },
  {
    name: 'dialog agents artifact preview',
    open: async (page) => {
      await legacy(page, '/agents')
      await legacyWin(page).getByRole('tab', { name: 'Execution Timeline' }).click()
      await legacyWin(page).locator('button:has(svg.lucide-file-text)').first().click()
      await expect(modal(page)).toBeVisible()
    },
  },
  { name: 'page marketplace', open: (page) => legacy(page, '/marketplace') },
  {
    name: 'dialog marketplace starter details',
    open: async (page) => {
      await legacy(page, '/marketplace')
      await legacyWin(page).getByRole('heading', { level: 2 }).getByRole('button').first().click()
      await expect(modal(page)).toBeVisible()
    },
  },
  {
    name: 'dialog marketplace publish starter',
    open: async (page) => {
      await legacy(page, '/marketplace')
      await legacyWin(page).getByRole('button', { name: 'Publish Starter' }).click()
      await expect(page.getByRole('dialog', { name: 'Publish Community Starter' })).toBeVisible()
    },
  },
  { name: 'page admin overview', open: (page) => legacy(page, '/admin?tab=overview') },
  { name: 'page admin llm', open: (page) => legacy(page, '/admin?tab=llm') },
  { name: 'page admin prompts', open: (page) => legacy(page, '/admin?tab=prompts') },
  { name: 'page admin optimization', open: (page) => legacy(page, '/admin?tab=optimization') },
  { name: 'page admin health', open: (page) => legacy(page, '/admin?tab=health') },
  ...(['Fleet routing', 'Provider gateways', 'Cost'] as const).map(
    (tab): Screen => ({
      name: `page admin llm ${tab}`,
      open: async (page) => {
        await legacy(page, '/admin?tab=llm')
        await legacyWin(page).getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
      },
    }),
  ),
  {
    name: 'page admin llm table view',
    viewports: ['desktop'],
    open: async (page) => {
      await legacy(page, '/admin?tab=llm')
      await legacyWin(page).getByRole('button', { name: 'Table view' }).click()
    },
  },
  {
    name: 'dialog admin llm prompt playground',
    open: async (page) => {
      await legacy(page, '/admin?tab=llm')
      await legacyWin(page).locator('#models-playground-btn').click()
      await expect(modal(page)).toBeVisible()
    },
  },
  {
    name: 'dialog admin llm assign model',
    open: async (page) => {
      await legacy(page, '/admin?tab=llm')
      await legacyWin(page).getByRole('button', { name: /^Assign agent/ }).first().click()
      await expect(modal(page)).toBeVisible()
    },
  },
  { name: 'page initiatives list', open: (page) => legacy(page, `${P}/initiatives`) },
  { name: 'page initiative overview', open: (page) => legacy(page, INIT) },
  ...(['board', 'sprints', 'agent-runs', 'roadmap', 'graph', 'releases', 'activity', 'integrations', 'analytics'] as const).map(
    (tab): Screen => ({ name: `page initiative ${tab}`, open: (page) => legacy(page, `${INIT}/${tab}`) }),
  ),
  ...(
    [
      ['initiative survey', INIT, (w: Loc) => w.getByRole('button', { name: /Survey & Architecture/ })],
      ['initiative copilot', INIT, (w: Loc) => w.getByRole('button', { name: 'Ask Copilot', exact: true })],
      ['initiative media drawer', INIT, (w: Loc) => w.getByRole('button', { name: /Media Intelligence/ })],
      ['board task detail', `${INIT}/board`, (w: Loc) => w.locator('[id^="kanban-task-title-"]').first()],
      ['board create task', `${INIT}/board`, (w: Loc) => w.getByRole('button', { name: /^Add task to / }).first()],
      ['board dependencies', `${INIT}/board`, (w: Loc) => w.locator('[id^="kanban-link-deps-btn-"]').first()],
      ['sprints new sprint', `${INIT}/sprints`, (w: Loc) => w.getByRole('button', { name: /New sprint|Plan First Sprint/ }).first()],
      ['sprints add task', `${INIT}/sprints`, (w: Loc) => w.getByRole('button', { name: /^Add (First )?Task/ }).first()],
      ['roadmap epic', `${INIT}/roadmap`, (w: Loc) => w.locator('#roadmap-view-container button').first()],
      ['agent runs payload', `${INIT}/agent-runs`, (w: Loc) => w.getByRole('button', { name: /^Inspect .* payload$/ }).first()],
      ['graph diagnostics', `${INIT}/graph`, (w: Loc) => w.getByRole('button', { name: /Diagnostics/ }).first()],
      ['releases changelog', `${INIT}/releases`, (w: Loc) => w.locator('#btn-export-changelog')],
      ['releases manage', `${INIT}/releases`, (w: Loc) => w.locator('[id^="btn-inspect-release-"]').first()],
      ['activity export', `${INIT}/activity`, (w: Loc) => w.locator('#btn-export-activity')],
      ['activity event', `${INIT}/activity`, (w: Loc) => w.getByRole('button', { name: /^Inspect: / }).first()],
      ['analytics export', `${INIT}/analytics`, (w: Loc) => w.locator('#btn-export-analytics')],
      ['integrations webhooks', `${INIT}/integrations`, (w: Loc) => w.locator('#btn-open-webhooks-modal')],
      ['integrations configure', `${INIT}/integrations`, (w: Loc) => w.getByRole('button', { name: /^(Configure|Connect)$/ }).first()],
    ] as const
  ).map(
    ([name, path, opener]): Screen => ({
      name: `dialog ${name}`,
      open: async (page) => {
        await legacy(page, path)
        await opener(legacyWin(page)).click()
        await expect(modal(page)).toBeVisible()
      },
    }),
  ),
  {
    name: 'dialog initiatives survey',
    open: async (page) => {
      await legacy(page, `${P}/initiatives`)
      await legacyWin(page).getByRole('textbox', { name: /Describe a product/ }).fill('Telehealth portal')
      await legacyWin(page).getByRole('button', { name: /Guided Architecture Survey/ }).click()
      await expect(modal(page)).toBeVisible()
    },
  },
  { name: 'page reviews list', open: (page) => legacy(page, '/reviews') },
  { name: 'page review detail', open: (page) => legacy(page, '/reviews/run-forge-core-9a') },
  ...(
    [
      ['reviews quick backlog', '/reviews', (w: Loc) => w.getByRole('button', { name: 'Quick Backlog' }).first()],
      ['history inspect run', `${P}/history`, (w: Loc) => w.getByRole('button', { name: /^Inspect/ }).first()],
      ['history trigger run', `${P}/history`, (w: Loc) => w.getByRole('button', { name: /Trigger Run/ })],
      ['files new file', `${P}/files`, (w: Loc) => w.getByRole('button', { name: 'New File', exact: true })],
      ['files delete file', `${P}/files`, (w: Loc) => w.getByRole('button', { name: /^Delete / }).first()],
    ] as const
  ).map(
    ([name, path, opener]): Screen => ({
      name: `dialog ${name}`,
      open: async (page) => {
        await legacy(page, path)
        await opener(legacyWin(page)).click()
        await expect(modal(page)).toBeVisible()
      },
    }),
  ),
  { name: 'page history', open: (page) => legacy(page, `${P}/history`) },
  { name: 'page files', open: (page) => legacy(page, `${P}/files`) },
  { name: 'page launch', open: (page) => legacy(page, '/launch') },
  {
    name: 'page 3d studio',
    open: async (page) => {
      await legacy(page, '/studio-3d')
      await expect(legacyWin(page).getByRole('img', { name: /3D/ })).toBeVisible()
    },
  },
  {
    name: 'page onboarding',
    open: async (page) => {
      await page.goto('/onboarding')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    },
  },
)

test.describe('accessibility: axe (WCAG 2.2 AA)', () => {
  for (const screen of SCREENS) {
    for (const viewport of screen.viewports ?? (['desktop', 'phone'] as ViewportName[])) {
      for (const theme of THEMES) {
        test(`${screen.name} [${theme}, ${viewport}]`, async ({ page }) => {
          await prepare(page, theme, viewport)
          await screen.open(page, theme)
          const label = `${screen.name} [${theme}, ${viewport}]`
          const violations = await runAxe(page, label)
          expect(blocking(violations), 'serious/critical axe violations').toEqual([])
          expect(await measuredContrastFailures(page, label), 'contrast measured on rendered pixels (axe incomplete)').toEqual([])
        })
      }
    }
  }
})

test.describe('accessibility: pixel contrast helper', () => {
  // The helper must catch what axe leaves "incomplete": text over a gradient
  // and over backdrop-filter glass. One fixture fails, its scrimmed twin passes.
  test('flags low contrast over a gradient and glass, passes the scrimmed version', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.desktop)
    await page.setContent(`
      <main style="font: 16px sans-serif; margin: 0">
        <div style="width: 320px; background: linear-gradient(90deg, #111 0%, #eee 100%); padding: 20px">
          <p id="bad-gradient" style="color: #fff; margin: 0">White text over a dark-to-light gradient</p>
          <p id="good-gradient" style="color: #fff; margin: 8px 0 0"><span style="background: rgb(0 0 0 / 0.72); padding: 2px 4px">Same text on a scrim</span></p>
        </div>
        <div style="position: relative; height: 80px; background: url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2220%22 height=%2220%22><rect width=%2210%22 height=%2220%22 fill=%22%23fafafa%22/><rect x=%2210%22 width=%2210%22 height=%2220%22 fill=%22%23777%22/></svg>')">
          <p id="bad-glass" style="position: absolute; inset: 20px; margin: 0; color: #888; backdrop-filter: blur(2px)">Grey text on frosted glass</p>
        </div>
      </main>`)
    await runAxe(page, 'pixel contrast fixture')
    const res = await pixelContrast(page, lastIncompleteContrast)
    const failed = res.failures.map((f) => f.target)
    expect(failed).toEqual(expect.arrayContaining(['#bad-gradient', '#bad-glass']))
    expect(failed).not.toContain('#good-gradient > span')
    expect(failed).not.toContain('#good-gradient')
  })
})

// --------------------------------------------------------------------------- keyboard walkthroughs

const focusedName = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    return el && el !== document.body ? el.getAttribute('aria-label') || el.textContent?.trim() || el.tagName : 'BODY'
  })

test.describe('accessibility: keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await prepare(page, 'dark', 'desktop')
  })

  test('command palette: opens on the input, Tab stays inside, Escape restores focus', async ({ page }) => {
    await home(page)
    await page.getByLabel('Message Forge').focus()
    await page.keyboard.press('Control+KeyK')
    const dialog = page.getByRole('dialog', { name: 'Command palette' })
    await expect(page.getByRole('combobox', { name: 'Search commands' })).toBeFocused()
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab')
      const where = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))
      expect(await dialog.evaluate((d) => d.contains(document.activeElement)), where).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByLabel('Message Forge')).toBeFocused()
  })

  test('account and model menus: arrows rove, Escape returns to the trigger', async ({ page }) => {
    await home(page)
    const account = page.getByTestId('os-account-button')
    await account.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitem', { name: 'Billing and credits' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(account).toBeFocused()

    const model = page.getByRole('button', { name: /^Model: / })
    await model.focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menuitemradio', { name: /^Auto/ })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(model).toBeFocused()
    await expect(model).not.toHaveAccessibleName('Model: Auto')
  })

  test('windows: Alt+arrows move and resize, Escape returns to the prompt, minimise focuses the shelf', async ({ page }) => {
    await home(page)
    await ask(page, 'Compare models for coding')
    const win = page.locator('[data-os-window]').first()
    await win.focus()
    await expect(win).toBeFocused()
    const a = (await win.boundingBox())!
    // Left/up: the window opens centred, so it can always move that way (right may be clamped).
    await page.keyboard.press('Alt+ArrowLeft')
    await expect.poll(async () => (await win.boundingBox())!.x).toBeLessThan(a.x)
    await page.keyboard.press('Alt+Shift+ArrowUp')
    await expect.poll(async () => (await win.boundingBox())!.height).toBeLessThan(a.height)
    await page.keyboard.press('Escape')
    await expect(page.getByLabel('Message Forge')).toBeFocused()
    await expect(page.locator('[data-os-window]')).toHaveCount(1)
    await page.getByRole('button', { name: 'Minimize Compare models for coding' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Restore Compare models for coding' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(win).toBeVisible()
    expect(await focusedName(page)).not.toBe('BODY')
  })

  test('phone navigation drawer: focus moves in, Tab is trapped, Escape closes and restores', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.phone)
    await home(page)
    const opener = page.getByRole('button', { name: 'Open navigation' })
    await opener.focus()
    await page.keyboard.press('Enter')
    const drawer = page.getByRole('dialog', { name: 'Navigation' })
    await expect(drawer).toBeVisible()
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      expect(await drawer.evaluate((d) => d.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('confirm dialog: Tab is trapped, Escape declines and restores focus', async ({ page }) => {
    await page.goto('/tests/a11y/gallery.html?confirm=1&only=Text')
    const opener = page.getByRole('button', { name: 'Open confirm' })
    await opener.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('alertdialog')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('settings tabs: one tab stop, arrow keys select', async ({ page }) => {
    await page.goto('/settings')
    const tabs = page.getByRole('tablist', { name: 'Settings sections' }).getByRole('tab')
    await tabs.first().focus()
    await page.keyboard.press('ArrowRight')
    await expect(tabs.nth(1)).toBeFocused()
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel')).toBeVisible()
  })

  test('A2UI widgets: tabs, calendar and radio groups rove with arrows', async ({ page }) => {
    await page.goto('/tests/a11y/gallery.html?only=Tabs,Calendar,RadioGroup')
    const tabs = page.locator('[data-sample="Tabs"]').getByRole('tab')
    await tabs.first().focus()
    await page.keyboard.press('ArrowRight')
    await expect(tabs.nth(1)).toBeFocused()
    const day = page.locator('[data-sample="Calendar"] button[tabindex="0"]')
    await day.focus()
    const before = await day.getAttribute('data-day')
    await page.keyboard.press('ArrowDown')
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.day)).toBe(String(Number(before) + 7))
    const radios = page.locator('[data-sample="RadioGroup"]').getByRole('radio')
    await radios.first().focus()
    await page.keyboard.press('ArrowDown')
    await expect(radios.nth(1)).toBeFocused()
  })

  test('streaming reply: thread is aria-busy while pending and the reply is announced', async ({ page }) => {
    await home(page)
    await page.getByLabel('Message Forge').fill('Compare models for coding')
    await page.getByLabel('Message Forge').press('Enter')
    const thread = page.getByTestId('os-thread')
    await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 20_000 })
    await expect(thread).toHaveAttribute('aria-busy', 'false')
    await expect(page.locator('p.sr-only[aria-live="polite"]').first()).not.toBeEmpty()
  })
})

// --------------------------------------------------------------------------- keyboard: legacy pages

type Loc = ReturnType<Page['locator']>

/** Opens a dialog from `opener` with the keyboard, checks focus moves in, Tab/Shift+Tab stay inside, Escape closes and focus returns. */
async function dialogRoundTrip(page: Page, opener: Loc, dialog: Loc, tabs = 8) {
  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
  for (let i = 0; i < tabs; i++) {
    await page.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab')
    const where = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))
    expect(await dialog.evaluate((d) => d.contains(document.activeElement)), where).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
}

/** One tab stop; ArrowRight moves focus to and selects the next tab; Home goes to the first. */
async function rovingTabs(page: Page, tablist: Loc) {
  const tabs = tablist.getByRole('tab')
  await expect(tablist.locator('[role="tab"][tabindex="0"]')).toHaveCount(1)
  const selected = tablist.locator('[role="tab"][aria-selected="true"]')
  await selected.focus()
  const before = await selected.textContent()
  await page.keyboard.press('ArrowRight')
  const focused = tablist.locator('[role="tab"]:focus')
  await expect(focused).toHaveAttribute('aria-selected', 'true')
  expect(await focused.textContent()).not.toBe(before)
  await page.keyboard.press('Home')
  await expect(tabs.first()).toBeFocused()
}

test.describe('accessibility: keyboard (pages)', () => {
  test.beforeEach(async ({ page }) => {
    await prepare(page, 'dark', 'desktop')
  })

  test('agents: view and inspector tabs rove; agent drawer and artifact preview trap and restore focus', async ({ page }) => {
    await legacy(page, `${P}/agents`)
    const win = legacyWin(page)
    await rovingTabs(page, win.getByRole('tablist', { name: 'Inspector views' }))
    await rovingTabs(page, win.getByRole('tablist', { name: 'Orchestrator Views' }))
    await win.getByRole('tab', { name: 'Agent Roster' }).click()
    await dialogRoundTrip(page, win.getByRole('button', { name: /^Inspect / }).first(), modal(page))
    await win.getByRole('tab', { name: 'Execution Timeline' }).click()
    await dialogRoundTrip(page, win.locator('button:has(svg.lucide-file-text)').first(), modal(page), 4)
  })

  test('admin: section and LLM tabs rove; playground and assign dialogs trap and restore focus', async ({ page }) => {
    await legacy(page, '/admin?tab=llm')
    const win = legacyWin(page)
    await rovingTabs(page, win.getByRole('tablist', { name: 'Models and Intelligence Views' }))
    await dialogRoundTrip(page, win.locator('#models-playground-btn'), modal(page))
    await win.getByRole('tab', { name: /^Model catalog/ }).click()
    await dialogRoundTrip(page, win.getByRole('button', { name: /^Assign agent/ }).first(), modal(page), 5)
    await rovingTabs(page, win.getByRole('tablist', { name: 'Admin Ops sections' }))
  })

  test('kanban: task opens from the keyboard; Alt+Arrow moves it between columns (drag alternative)', async ({ page }) => {
    await legacy(page, `${INIT}/board`)
    const win = legacyWin(page)
    const title = win.locator('#kanban-column-backlog [id^="kanban-task-title-"]').first()
    const id = await title.getAttribute('id')
    await dialogRoundTrip(page, title, modal(page))
    await title.focus()
    await page.keyboard.press('Alt+ArrowRight')
    const moved = win.locator(`#kanban-column-ready #${id}`)
    await expect(moved).toBeAttached()
    await expect(moved).toBeFocused()
    await expect(win.getByRole('status').filter({ hasText: /moved to Ready/ })).toBeAttached()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(win.locator(`#kanban-column-backlog #${id}`)).toBeFocused()
  })

  test('initiative: view tabs rove; copilot, media drawer and survey trap and restore focus', async ({ page }) => {
    await legacy(page, INIT)
    const win = legacyWin(page)
    await dialogRoundTrip(page, win.getByRole('button', { name: 'Ask Copilot', exact: true }), modal(page))
    await dialogRoundTrip(page, win.getByRole('button', { name: /Media Intelligence/ }).first(), modal(page))
    await dialogRoundTrip(page, win.getByRole('button', { name: /Survey & Architecture/ }), modal(page))
    await rovingTabs(page, win.getByRole('tablist', { name: 'Initiative views' }))
  })

  test('planning dialogs: sprints, releases, activity, analytics, integrations trap and restore focus', async ({ page }) => {
    const cases: [string, (w: Loc) => Loc][] = [
      [`${INIT}/sprints`, (w) => w.getByRole('button', { name: /New sprint|Plan First Sprint/ }).first()],
      [`${INIT}/releases`, (w) => w.locator('#btn-export-changelog')],
      [`${INIT}/releases`, (w) => w.locator('[id^="btn-inspect-release-"]').first()],
      [`${INIT}/activity`, (w) => w.getByRole('button', { name: /^Inspect: / }).first()],
      [`${INIT}/analytics`, (w) => w.locator('#btn-export-analytics')],
      [`${INIT}/integrations`, (w) => w.locator('#btn-open-webhooks-modal')],
      [`${INIT}/graph`, (w) => w.getByRole('button', { name: /Diagnostics/ }).first()],
    ]
    for (const [path, opener] of cases) {
      // Start each case from a clean shell (one window), see prepare().
      await page.evaluate(() => sessionStorage.clear()).catch(() => {})
      await legacy(page, path)
      await dialogRoundTrip(page, opener(legacyWin(page)), modal(page), 5)
    }
  })

  test('reviews, history and files dialogs trap and restore focus', async ({ page }) => {
    const cases: [string, (w: Loc) => Loc][] = [
      ['/reviews', (w) => w.getByRole('button', { name: 'Quick Backlog' }).first()],
      [`${P}/history`, (w) => w.getByRole('button', { name: /Trigger Run/ })],
      [`${P}/files`, (w) => w.getByRole('button', { name: 'New File', exact: true })],
    ]
    for (const [path, opener] of cases) {
      // Start each case from a clean shell (one window), see prepare().
      await page.evaluate(() => sessionStorage.clear()).catch(() => {})
      await legacy(page, path)
      await dialogRoundTrip(page, opener(legacyWin(page)), modal(page), 5)
    }
  })

  test('marketplace: cards open details from the keyboard; details and publish dialogs trap and restore focus', async ({ page }) => {
    await legacy(page, '/marketplace')
    const win = legacyWin(page)
    await dialogRoundTrip(page, win.getByRole('heading', { level: 2 }).getByRole('button').first(), modal(page))
    await dialogRoundTrip(page, win.getByRole('button', { name: 'Publish Starter' }), page.getByRole('dialog', { name: 'Publish Community Starter' }))
  })
})

// ---- Third pass: states the earlier passes never opened.

/** axe (serious/critical) plus measured contrast; returns readable failures. */
async function scanAll(page: Page, label: string): Promise<string[]> {
  return [...blocking(await runAxe(page, label)), ...(await measuredContrastFailures(page, label))]
}

// The survey's questions come from an LLM endpoint the demo server does not
// have, so earlier passes only ever saw an empty wizard. Serve six questions
// (one per category, single choice, multiple choice and free text).
const SURVEY_QUESTIONS = [
  ['Target Audience & User Roles', 'Who are the primary users?', ['Patients', 'Clinicians', 'Clinic admins'], true],
  ['MVP Scope & Core Workflows', 'Which workflows ship in the MVP?', ['Video visits', 'Booking', 'Prescriptions'], true],
  ['Tech Stack & Architecture', 'Which stack should we use?', ['React + FastAPI + Postgres', 'Next.js + Node', 'React Native + Go'], false],
  ['Third-Party Integrations & APIs', 'Which integrations are required?', ['Stripe billing', 'Twilio video', 'EHR (FHIR)'], true],
  ['Security, Compliance & SLAs', 'Which compliance regimes apply?', ['HIPAA', 'SOC 2', 'GDPR'], true],
  ['Timeline, Sprint Cadence & Business Model', 'Anything else about the launch timeline?', [], false],
] as const

async function serveSurveyQuestions(page: Page) {
  await page.route('**/api/gemini/clarify-initiative', (route) =>
    route.fulfill({
      json: {
        product_summary: 'Telehealth portal',
        inferred_domain: 'Healthcare',
        questions: SURVEY_QUESTIONS.map(([category, question, options, multi], i) => ({
          id: `q${i + 1}`,
          category,
          question,
          why_needed: 'Shapes the architecture and the first sprint.',
          placeholder: 'Type an answer',
          options,
          allow_multiple: multi,
        })),
      },
    }),
  )
}

test.describe('accessibility: third pass (toasts, 3D, survey steps)', () => {
  for (const viewport of ['desktop', 'phone'] as ViewportName[]) {
    for (const theme of THEMES) {
      test(`toast notification [${theme}, ${viewport}]`, async ({ page }) => {
        await prepare(page, theme, viewport)
        await legacy(page, '/billing')
        await legacyWin(page).locator('#btn-select-plan-free').click()
        // Demo mode has no billing API: the request fails and an error toast appears.
        const toast = page.getByRole('alert').filter({ hasText: "Couldn't change your plan" })
        await expect(toast).toBeVisible()
        // Focus inside the stack pauses its timer while the scan runs.
        await page.getByRole('button', { name: 'Dismiss notification' }).focus()
        expect(await scanAll(page, `toast [${theme}, ${viewport}]`)).toEqual([])
      })

      test(`survey: every wizard step, all questions, summary [${theme}, ${viewport}]`, async ({ page }) => {
        test.setTimeout(240_000)
        await prepare(page, theme, viewport)
        await serveSurveyQuestions(page)
        await legacy(page, INIT)
        await legacyWin(page).getByRole('button', { name: /Survey & Architecture/ }).click()
        const dlg = page.getByRole('dialog', { name: 'Requirements survey' })
        await expect(dlg).toBeVisible()
        await expect(dlg.getByRole('button', { name: `All (${SURVEY_QUESTIONS.length})` })).toBeVisible()
        await dlg.getByRole('button', { name: /Step-by-Step/ }).click()
        const failures: string[] = []
        for (let step = 1; step <= 25; step++) {
          await expect(dlg.getByRole('status').filter({ hasText: /^Question \d+ of \d+$/ })).toHaveText(new RegExp(`^Question ${step} of`))
          failures.push(...(await scanAll(page, `survey step ${step} [${theme}, ${viewport}]`)))
          const next = dlg.getByRole('button', { name: 'Next', exact: true })
          if (!(await next.count())) break
          await next.click()
        }
        await dlg.getByRole('button', { name: 'Review Validation Summary' }).first().click()
        failures.push(...(await scanAll(page, `survey summary [${theme}, ${viewport}]`)))
        await dlg.getByRole('button', { name: /^All \(\d+\)$/ }).click()
        failures.push(...(await scanAll(page, `survey all questions [${theme}, ${viewport}]`)))
        expect(failures).toEqual([])
      })
    }
  }

  test('toast: focus is not stolen; Dismiss works from the keyboard', async ({ page }) => {
    await prepare(page, 'dark', 'desktop')
    await legacy(page, '/billing')
    const plan = legacyWin(page).locator('#btn-select-plan-free')
    await plan.focus()
    await page.keyboard.press('Enter')
    const toast = page.getByRole('alert').filter({ hasText: "Couldn't change your plan" })
    await expect(toast).toBeVisible()
    await expect(toast).toHaveAttribute('aria-live', 'assertive')
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="alert"], [role="status"]'))).toBe(false)
    await page.getByRole('button', { name: 'Dismiss notification' }).focus()
    await page.keyboard.press('Enter')
    await expect(toast).toHaveCount(0)
  })

  test('3D studio: named viewport with a text summary, keyboard orbit, scoped H shortcut, motion paused', async ({ page }) => {
    await prepare(page, 'dark', 'desktop')
    await legacy(page, '/studio-3d')
    const win = legacyWin(page)
    const viewport = win.getByRole('img', { name: 'Interactive 3D Forge Multi-Agent Core' })
    await expect(viewport).toBeVisible()
    // Text alternative: the description lists every agent node and the keys.
    await expect(viewport).toHaveAccessibleDescription(/Architect \(System Topology.*Arrow keys rotate/)
    // Reduced motion: continuous motion starts paused.
    await expect(win.getByRole('button', { name: 'Motion Paused' })).toBeVisible()
    // Typing H elsewhere does not toggle the controls (WCAG 2.1.4).
    await page.getByLabel('Message Forge').focus()
    await page.keyboard.press('h')
    await expect(win.getByRole('button', { name: 'Hide 3D controls' })).toBeVisible()
    // Arrow keys orbit the camera: the rendered frame changes.
    await viewport.focus()
    await page.waitForTimeout(400)
    const before = await viewport.screenshot()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(600)
    expect((await viewport.screenshot()).equals(before)).toBe(false)
    await page.keyboard.press('h')
    await expect(win.getByRole('button', { name: /Show 3D Controls/ })).toBeVisible()
    // The non-3D equivalent: the node list selects agents and announces them.
    const architect = win.getByRole('complementary', { name: 'Specialist Agent Nodes' }).getByRole('button', { name: /^Architect/ })
    await architect.click()
    await expect(architect).toHaveAttribute('aria-pressed', 'true')
    await expect(win.getByRole('region', { name: 'Architect agent details' })).toBeVisible()
    await expect(win.getByRole('status').filter({ hasText: 'Architect agent selected' })).toBeAttached()
  })
})

// ---- Reflow (WCAG 1.4.10: 320 CSS px, the width of 1280 px at 400%) and text
// spacing (1.4.12: the bookmarklet's line/letter/word/paragraph spacing).
const TEXT_SPACING = '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}'

/** Page-level horizontal scroll, text pushed off the right edge outside a scroller, text clipped by its own box. */
async function reflowProblems(page: Page): Promise<string[]> {
  await page.waitForTimeout(500)
  return page.evaluate(() => {
    const out: string[] = []
    const doc = document.scrollingElement!
    if (doc.scrollWidth > window.innerWidth + 1) out.push(`page scrolls sideways: ${doc.scrollWidth} > ${window.innerWidth}`)
    const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent || '').trim().slice(0, 40)}"`
    const inScroller = (el: Element) => {
      for (let a = el.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a).overflowX
        if ((o === 'auto' || o === 'scroll') && a.scrollWidth > a.clientWidth) return true
      }
      return false
    }
    for (const el of Array.from(document.querySelectorAll('body *')) as HTMLElement[]) {
      if (el.closest('.sr-only, [aria-hidden="true"]')) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') continue
      const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim())
      if (!ownText) continue
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      if (r.right > window.innerWidth + 2 && !inScroller(el)) out.push(`off the right edge: ${name(el)}`)
      const clipX = cs.overflowX === 'hidden' || cs.overflowX === 'clip'
      const clipY = cs.overflowY === 'hidden' || cs.overflowY === 'clip'
      if (clipY && el.scrollHeight > el.clientHeight + 2 && !/line-clamp/.test(el.className)) out.push(`clipped vertically: ${name(el)}`)
      if (clipX && el.scrollWidth > el.clientWidth + 2 && cs.textOverflow !== 'ellipsis') out.push(`clipped horizontally: ${name(el)}`)
    }
    return [...new Set(out)]
  })
}

const REFLOW_SCREENS: [string, (page: Page) => Promise<void>][] = [
  ['os home', home],
  ['os window', async (page) => {
    await home(page)
    await ask(page, 'Compare models for coding')
  }],
  ['settings window', (page) => legacy(page, '/settings')],
  ['billing window', (page) => legacy(page, '/billing')],
  ['command palette', async (page) => {
    await home(page)
    await page.keyboard.press('Control+KeyK')
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
  }],
  ['files dialog', async (page) => {
    await legacy(page, `${P}/files`)
    await legacyWin(page).getByRole('button', { name: 'New File', exact: true }).click()
    await expect(modal(page)).toBeVisible()
  }],
  ['login', (page) => page.goto('/login').then(() => {})],
  ['signup', (page) => page.goto('/signup').then(() => {})],
  ['docs hub', (page) => page.goto('/docs').then(() => {})],
  ['doc page', (page) => page.goto('/docs/architecture').then(() => {})],
  ['privacy', (page) => page.goto('/privacy').then(() => {})],
  ['terms', (page) => page.goto('/terms').then(() => {})],
]

test.describe('accessibility: reflow and text spacing', () => {
  for (const [name, open] of REFLOW_SCREENS) {
    test(`${name}: 320 px wide, then with text spacing at 320 and 1280`, async ({ page }) => {
      await prepare(page, 'dark', 'phone')
      await page.setViewportSize({ width: 320, height: 640 })
      await open(page)
      expect(await reflowProblems(page), '320 px').toEqual([])
      await page.addStyleTag({ content: TEXT_SPACING })
      expect(await reflowProblems(page), '320 px + text spacing').toEqual([])
      await page.setViewportSize({ width: 1280, height: 800 })
      expect(await reflowProblems(page), '1280 px + text spacing').toEqual([])
    })
  }
})

// ---- Live backend (FORGE_LIVE_API): screens whose content only exists with
// a real backend and a real signed-in user. Run the stack with no LLM key
// (.claude/skills/run-forge-locally), the frontend with VITE_WS_URL set, then
//   FORGE_BASE_URL=<vite> FORGE_LIVE_API=<api origin the frontend calls> \
//   FORGE_LIVE_MONGO=mongodb://localhost:27017/<db>   # optional: seeds a pending high-risk gate
//   npm run test:e2e -- tests/a11y.spec.ts -g "live backend" --reporter=list
const LIVE = process.env.FORGE_LIVE_API
const LIVE_MONGO = process.env.FORGE_LIVE_MONGO
const LIVE_PASSWORD = 'SuperSecret123!'

/** Mutating API call from a seeding context (its own session and CSRF token, never the page's). */
async function liveApi(request: APIRequestContext, method: string, path: string, data?: unknown) {
  const csrf = (await (await request.get(`${LIVE}/auth/csrf-token`)).json()).csrf_token
  const r = await request.fetch(`${LIVE}${path}`, { method, data, headers: { 'X-CSRF-Token': csrf } })
  expect(r.ok(), `${method} ${path}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.json()
}

async function liveUser(page: Page, request: APIRequestContext, seed?: (projectId: string) => Promise<void>) {
  const email = `a11y-live+${Date.now()}${Math.floor(Math.random() * 1e4)}@example.com`
  expect((await request.post(`${LIVE}/auth/register`, { data: { email, name: 'Live A11y', password: LIVE_PASSWORD } })).ok()).toBeTruthy()
  const project = await liveApi(request, 'POST', '/projects/', { name: 'Bakery site', description: 'Storefront for a bakery' })
  await seed?.(project.id)
  await page.goto('/login')
  await page.fill('input[type="email"]', email)
  await page.fill('input[type="password"]', LIVE_PASSWORD)
  await page.click('button[type="submit"]')
  await page.waitForURL(/\/os/)
  await expect(page.getByLabel('Message Forge')).toBeVisible()
  return project.id as string
}

/** A run paused at a pending production-deploy gate (no LLM key means real runs never get that far). */
function seedPendingGate(projectId: string) {
  const db = new URL(LIVE_MONGO!)
  const name = db.pathname.replace(/^\//, '')
  db.pathname = '/'
  execFileSync('python3', [
    '-c',
    `import sys, uuid, datetime
from pymongo import MongoClient
now = datetime.datetime.now(datetime.timezone.utc).isoformat()
MongoClient(sys.argv[1])[sys.argv[2]].kernel_runs.insert_one({"id": "run_" + uuid.uuid4().hex[:12], "project_id": sys.argv[3],
  "objective": "Deploy the bakery site to production", "status": "waiting_approval", "created_at": now, "updated_at": now,
  "approval_gates": [{"gate_id": "gate_" + uuid.uuid4().hex[:8], "gate_name": "production_deploy", "status": "pending",
  "reason": "Production deploy requested by the release agent", "created_at": now}]})`,
    db.toString(),
    name,
    projectId,
  ])
}

const LIVE_CSV = ['region,quarter,revenue,deals', 'North America,Q1,1600000,42', 'Europe,Q1,980000,31', 'Europe,Q2,1105000,35', 'APAC,Q1,640000,22'].join('\n')

test.describe('accessibility: live backend', () => {
  test.skip(!LIVE, 'set FORGE_LIVE_API to run against a live no-key stack')
  test.setTimeout(180_000)

  for (const theme of THEMES) {
    test(`live screens: no-key reply, data.analyze filters, run status, billing, settings lists, error state [${theme}]`, async ({ page, request }) => {
      await prepare(page, theme, 'desktop')
      let runId = ''
      await liveUser(page, request, async (pid) => {
        // A real kernel run: with no key it fails, which is the state to check.
        runId = (await liveApi(request, 'POST', `/v1/projects/${pid}/kernel/runs`, { objective: 'Build and deploy the bakery storefront' })).id
        await liveApi(request, 'POST', '/api-keys/', { name: 'CI deploy key' })
      })
      const failures: string[] = []
      const box = page.getByLabel('Message Forge')
      const turn = async (prompt: string) => {
        await box.fill(prompt)
        await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled()
        await box.press('Enter')
        await expect(box).toHaveValue('')
        await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 30_000 })
      }
      await turn('Tell me a joke')
      await expect(page.getByText(/No language model is configured/).first()).toBeVisible()
      failures.push(...(await scanAll(page, `live no-key reply [${theme}]`)))

      await page.locator('input[type="file"]').first().setInputFiles({ name: 'revenue.csv', mimeType: 'text/csv', buffer: Buffer.from(LIVE_CSV) })
      await turn('Chart revenue by region')
      const win = page.locator('[data-window-kind="surface"]').last()
      await expect(win.locator('figure[data-a2ui="Chart"]')).toBeVisible()
      await win.getByLabel('region', { exact: true }).selectOption('Europe')
      await expect(win.getByRole('region', { name: /Table with/ }).locator('tbody tr')).toHaveCount(2)
      failures.push(...(await scanAll(page, `live data.analyze filtered [${theme}]`)))

      await turn(`How's run ${runId} going?`)
      failures.push(...(await scanAll(page, `live run status [${theme}]`)))

      for (const path of ['/billing', '/settings']) {
        await page.goto(path)
        await expect(page.locator(`[data-legacy-route^="${path}"]`).first()).toBeAttached()
        await page.waitForTimeout(1500)
        failures.push(...(await scanAll(page, `live ${path} [${theme}]`)))
      }
      const settings = page.locator('[data-window-kind="legacy_route"]').filter({ has: page.locator('[data-legacy-route^="/settings"]') })
      await settings.getByRole('tab', { name: /Developer API Keys/ }).click()
      await expect(settings.getByText('CI deploy key')).toBeVisible()
      failures.push(...(await scanAll(page, `live settings api keys [${theme}]`)))
      await settings.getByRole('tab', { name: /Integrations/ }).click()
      await page.waitForTimeout(1500)
      failures.push(...(await scanAll(page, `live settings integrations (webhooks) [${theme}]`)))

      // Error state: the projects request fails.
      await page.route('**/projects/**', (route) => (route.request().resourceType() === 'fetch' || route.request().resourceType() === 'xhr' ? route.fulfill({ status: 500, json: { detail: 'boom' } }) : route.continue()))
      await page.goto('/projects')
      await expect(page.locator('[data-legacy-route^="/projects"]').first()).toBeAttached()
      await page.waitForTimeout(1500)
      failures.push(...(await scanAll(page, `live projects error [${theme}]`)))
      expect(failures).toEqual([])
    })
  }

  test('live approval: high-risk gate asks for confirmation; dialog traps focus, Escape declines', async ({ page, request }) => {
    test.skip(!LIVE_MONGO, 'set FORGE_LIVE_MONGO to seed a pending gate')
    await prepare(page, 'dark', 'desktop')
    await liveUser(page, request, async (pid) => seedPendingGate(pid))
    const box = page.getByLabel('Message Forge')
    await box.fill('Approve the prod deploy')
    await box.press('Enter')
    await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 30_000 })
    // Not the sidebar's session button, which is named after the prompt.
    const approve = page.getByRole('main').getByRole('button', { name: /^Approve(?! the prod deploy)/ }).first()
    await expect(approve).toBeVisible()
    expect(await scanAll(page, 'live approval card')).toEqual([])
    await approve.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByTestId('os-confirm')
    await expect(dialog).toBeVisible()
    expect(await scanAll(page, 'live approval confirm dialog')).toEqual([])
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(approve).toBeFocused()
  })

  test('live approval: confirming a high-risk approve replaces the card with the decision', async ({ page, request }) => {
    test.skip(!LIVE_MONGO, 'set FORGE_LIVE_MONGO to seed a pending gate')
    await prepare(page, 'dark', 'desktop')
    await liveUser(page, request, async (pid) => seedPendingGate(pid))
    const box = page.getByLabel('Message Forge')
    await box.fill('Approve the prod deploy')
    await box.press('Enter')
    await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 30_000 })
    const main = page.getByRole('main')
    const card = main.locator('[data-a2ui="ApprovalCard"]').first()
    await expect(card).toBeVisible()
    // Inline under the page h1: the surface's heading is an h2, not an h4.
    await expect(main.getByRole('heading', { name: /gate needs your decision/, level: 2 }).first()).toBeVisible()
    await card.getByRole('button', { name: 'Approve', exact: true }).click()
    const dialog = page.getByTestId('os-confirm')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button').last().click()
    await expect(dialog).toHaveCount(0)
    // The server answers with updateComponents: the card becomes a read-only decision.
    await expect(main.getByText('Gate approved').first()).toBeVisible({ timeout: 15_000 })
    await expect(main.getByText(/Approved by Live A11y at/).first()).toBeVisible()
    await expect(main.locator('[data-a2ui="ApprovalCard"]')).toHaveCount(0)
    expect(await scanAll(page, 'live approval decided')).toEqual([])
  })
})
