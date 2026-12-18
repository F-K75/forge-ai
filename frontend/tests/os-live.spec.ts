import { test, expect, type Page, type APIRequestContext } from '@playwright/test'

// Forge OS shell against the REAL local stack in LIVE mode with no LLM key
// (.claude/skills/run-forge-locally): frontend built/served with VITE_WS_URL
// set, FastAPI backend with Mongo + Redis and no provider keys.
//
//   FORGE_BASE_URL=http://localhost:5173 FORGE_LIVE_API=http://127.0.0.1:8000 \
//     npx playwright test tests/os-live.spec.ts
//
// Skipped unless FORGE_LIVE_API is set. Each test registers its own user, and
// the suite stays well inside the SSE caps (8 streams / user / worker, 60
// connects / min): one page per test, one session stream at a time.

const API = process.env.FORGE_LIVE_API
const PASSWORD = 'SuperSecret123!'

const CSV = [
  'region,quarter,revenue,deals',
  'North America,Q1,1600000,42',
  'North America,Q2,1520000,40',
  'Europe,Q1,980000,31',
  'Europe,Q2,1105000,35',
  'APAC,Q1,640000,22',
].join('\n')

async function registerUser(request: APIRequestContext): Promise<string> {
  const email = `os-live+${Date.now()}${Math.floor(Math.random() * 1e4)}@example.com`
  const r = await request.post(`${API}/auth/register`, { data: { email, name: 'Live Tester', password: PASSWORD } })
  expect(r.ok()).toBeTruthy()
  return email
}

async function signIn(page: Page, email: string) {
  await page.goto('/login')
  await page.fill('input[type="email"]', email)
  await page.fill('input[type="password"]', PASSWORD)
  await page.click('button[type="submit"]')
  await page.waitForURL(/\/os/)
  await expect(page.getByLabel('Message Forge')).toBeVisible()
}

async function ask(page: Page, prompt: string) {
  const box = page.getByLabel('Message Forge')
  await box.fill(prompt)
  await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled()
  await box.press('Enter')
}

async function settled(page: Page) {
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0, { timeout: 20_000 })
}

test.describe('Forge OS live, no LLM key', () => {
  test.skip(!API, 'set FORGE_LIVE_API to run against a live no-key stack')

  test.beforeEach(async ({ page, request }) => {
    const email = await registerUser(request)
    await signIn(page, email)
  })

  test('sign-in lands on the minimal prompt-first home', async ({ page }) => {
    await expect(page.getByTestId('os-composer')).toHaveAttribute('data-variant', 'center')
    await expect(page.locator('[data-os-window]')).toHaveCount(0)
  })

  test('free-form chat with no key says plainly that no model is configured', async ({ page }) => {
    await ask(page, 'Tell me a joke')
    await settled(page)
    await expect(page.getByText(/No language model is configured/).first()).toBeVisible()
  })

  test('generated surfaces pass client validation and render (model comparison, formatted prices)', async ({ page }) => {
    await ask(page, 'Compare models for coding')
    await settled(page)
    const win = page.locator('[data-window-kind="surface"]').last()
    await expect(win.getByRole('region', { name: 'Comparison', exact: true })).toBeVisible()
    await expect(win).toContainText(/\$\d+\.\d{2}/)
    await expect(page.locator('[data-genui-fallback]')).toHaveCount(0)
    // The composer is free again (the fast turn did not leave it on Stop).
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible()
  })

  test('a second prompt in the same session shows once (optimistic copy reconciled on client_turn_id)', async ({ page }) => {
    await ask(page, 'Show my projects')
    // The session exists and the first turn is done before the second prompt goes out.
    await expect(page).toHaveURL(/\/os\/s\/[A-Za-z0-9_.:-]+$/)
    await expect(page.locator('li[data-role="user"]:not([data-pending])')).toHaveCount(1)
    await settled(page)
    await ask(page, 'Compare models for code review')
    await settled(page)
    const users = page.locator('li[data-role="user"]')
    await expect(users).toHaveCount(2)
    await expect(users.filter({ hasText: 'Compare models for code review' })).toHaveCount(1)
    await expect(page.locator('li[data-role="user"][data-pending="true"]')).toHaveCount(0)
  })

  test('a CSV upload builds chart + table + filters, and filters narrow the table', async ({ page }) => {
    await page.locator('input[type="file"]').setInputFiles({ name: 'revenue.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
    await ask(page, 'Chart revenue by region')
    await settled(page)
    const win = page.locator('[data-window-kind="surface"]').last()
    await expect(win.locator('figure[data-a2ui="Chart"]')).toBeVisible()
    const table = win.getByRole('region', { name: /Table with/ })
    await expect(table).toContainText('1,600,000')
    await expect(table.locator('tbody tr')).toHaveCount(5)
    // "All" once: the FilterBar's own, not a second copy from the builder.
    await expect(win.getByLabel('region', { exact: true }).locator('option')).toHaveText(['All', 'APAC', 'Europe', 'North America'])
    await win.getByLabel('region', { exact: true }).selectOption('Europe')
    await expect(table.locator('tbody tr')).toHaveCount(2)
  })

  test('"show my projects" opens the legacy page in a window without its page hero', async ({ page }) => {
    await ask(page, 'Show my projects')
    await settled(page)
    const win = page.locator('[data-os-window]').last()
    await expect(win.getByLabel('Workspace actions')).toBeVisible()
    await expect(win.getByRole('region', { name: 'Workspaces Hero' })).toHaveCount(0)
  })

  test('opening a generated-UI capability from the palette shows a real surface, not a placeholder', async ({ page }) => {
    await page.keyboard.press('Control+KeyK')
    await page.getByLabel('Search commands').fill('decision log')
    await page.keyboard.press('Enter')
    await settled(page)
    // A window or side panel holding a generated surface (here a notice that a
    // project is needed), never the empty "ask in the prompt" placeholder.
    await expect(page.locator('[data-surface-id]').last()).toBeVisible()
    await expect(page.locator('[data-surface-id]').last()).toContainText('Decision log')
    await expect(page.getByText(/Ask for it in the prompt and Forge builds it/)).toHaveCount(0)
  })

  test('reload restores the session with its windows and chips', async ({ page }) => {
    await ask(page, 'Compare models for coding')
    await settled(page)
    const url = page.url()
    const before = await page.locator('[data-os-window]').count()
    await page.reload()
    await expect(page).toHaveURL(url)
    await expect(page.locator('[data-os-window]')).toHaveCount(before)
    await expect(page.locator('[data-genui-fallback]')).toHaveCount(0)
  })

  test('old URLs still work and open as windows', async ({ page }) => {
    for (const path of ['/projects', '/command']) {
      await page.goto(path)
      await expect(page.locator(`[data-legacy-route="${path}"]`)).toBeAttached()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
    }
  })
})
