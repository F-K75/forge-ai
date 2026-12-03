import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * Fail fast when the Playwright runner is not the copy this project's
 * `@playwright/test` uses; otherwise every spec dies with "did not expect
 * test.describe() to be called here". This happens with `npx playwright` in an
 * agent worktree whose frontend/node_modules is a symlink: the worktree root
 * has no node_modules/.bin, so npx falls back to a global `playwright`.
 * See tests/README.md.
 */
function packageDirOf(file: string): string | null {
  let dir = path.dirname(file)
  while (dir !== path.dirname(dir)) {
    if (existsSync(path.join(dir, 'package.json'))) return dir
    dir = path.dirname(dir)
  }
  return null
}

const RUNNER_MISMATCH = 'Playwright runner mismatch'

function assertSinglePlaywright() {
  try {
    const entry = process.argv[1]
    if (!entry) return
    const runnerPkg = packageDirOf(realpathSync(entry))
    if (!runnerPkg) return
    const name = JSON.parse(readFileSync(path.join(runnerPkg, 'package.json'), 'utf8')).name
    const runnerPlaywright =
      name === 'playwright'
        ? runnerPkg
        : name === '@playwright/test'
          ? path.dirname(realpathSync(createRequire(path.join(runnerPkg, 'cli.js')).resolve('playwright/package.json')))
          : null
    if (!runnerPlaywright) return // not the CLI (e.g. an IDE integration): nothing to check
    const testPkg = path.dirname(createRequire(import.meta.url).resolve('@playwright/test/package.json'))
    const ours = path.dirname(realpathSync(createRequire(path.join(testPkg, 'index.js')).resolve('playwright/package.json')))
    if (ours !== runnerPlaywright) {
      throw new Error(
        `${RUNNER_MISMATCH}: ${runnerPlaywright} is not the copy this project uses (${ours}). ` +
          'From frontend/, run `npm run test:e2e -- <args>` (or `node node_modules/@playwright/test/cli.js test <args>`) ' +
          'instead of `npx playwright`; see tests/README.md.',
      )
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith(RUNNER_MISMATCH)) throw err
  }
}
assertSinglePlaywright()

const BASE_URL = process.env.FORGE_BASE_URL || 'http://localhost:3000'

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    ignoreHTTPSErrors: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: process.env.CI
    ? undefined
    : {
        command: 'npm run dev',
        url: BASE_URL,
        reuseExistingServer: true,
        timeout: 120_000,
      },
})
