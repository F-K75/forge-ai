import { describe, it, expect, afterEach } from 'vitest'
import { cleanup, render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import LandingPage from './LandingPage'
import { PLANS, FAQS, INTENTS, SKILL_DOMAINS } from '../components/landing/landingContent'
import { agentsPane, diffPane, gateComponents, planPane, tasksPane } from '../components/landing/scroll/sampleSession'
import { CAPTURES, parseManifest } from '../components/landing/scroll/captureAssets'
import { validateComponent } from '../os/validate'

afterEach(cleanup)

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/home']}>
      <Routes>
        <Route path="/home" element={<LandingPage />} />
        <Route path="/signup" element={<p>signup page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('LandingPage', () => {
  it('renders one h1, the shell nav and every section heading', () => {
    renderPage()
    const h1 = screen.getAllByRole('heading', { level: 1 })
    expect(h1).toHaveLength(1)
    expect(h1[0]).toHaveTextContent('Forge AI, the agentic software engineering OS.')
    expect(screen.getByRole('main')).toBeInTheDocument()
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Primary' })
    expect(within(nav).getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs')
    expect(within(nav).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '#pricing')
    for (const name of [
      /Windows assembled around your prompt/,
      /The org runs it. You hold the gate./,
      /104 skills in 9 domains/,
      /Speaks the protocols. Routes the models./,
      /Credits, not seats./,
      /Questions/,
      /What should we make\?/,
    ]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
    // Anchors the docs and legal pages link back to.
    for (const id of ['product', 'platform', 'pricing', 'faq']) expect(document.getElementById(id)).not.toBeNull()
  })

  it('keeps the public links: Start building, Sign in, Docs, Privacy, Terms', () => {
    renderPage()
    const start = screen.getAllByRole('link', { name: 'Start building' })
    expect(start.length).toBeGreaterThanOrEqual(1)
    start.forEach((a) => expect(a).toHaveAttribute('href', '/signup'))
    const signIn = screen.getAllByRole('link', { name: /^Sign in$/ })
    expect(signIn.length).toBeGreaterThanOrEqual(2)
    signIn.forEach((a) => expect(a).toHaveAttribute('href', '/login'))
    const legal = screen.getByRole('navigation', { name: 'Legal' })
    expect(within(legal).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
    expect(within(legal).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
  })

  it('carries the chosen intent from the hero composer to the closing composer', () => {
    renderPage()
    const hero = screen.getByLabelText('What should we build?')
    const close = screen.getByLabelText('Describe what to build')
    expect(hero).toHaveValue(INTENTS[0])
    fireEvent.click(screen.getByRole('button', { name: INTENTS[2] }))
    expect(screen.getByRole('button', { name: INTENTS[2] })).toHaveAttribute('aria-pressed', 'true')
    expect(close).toHaveValue(INTENTS[2])
    fireEvent.change(close, { target: { value: 'A recipe box for my family' } })
    expect(hero).toHaveValue('A recipe box for my family')
  })

  it('starts building from the closing composer', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Start building' }))
    expect(screen.getByText('signup page')).toBeInTheDocument()
  })

  it('runs the real ApprovalCard and writes the decision to the sample audit log', async () => {
    renderPage()
    const gate = screen.getByRole('region', { name: 'Approval: Release to production' })
    expect(screen.getByText('Release is waiting for your sign-off')).toBeInTheDocument()
    expect(within(gate).getByText('High risk')).toBeInTheDocument()
    // High risk: the shell's confirm dialog comes first, and Cancel changes nothing.
    fireEvent.click(within(gate).getByRole('button', { name: /Approve/ }))
    let dialog = await screen.findByRole('alertdialog', { name: 'Approve Release to production?' })
    expect(dialog).toHaveTextContent('Risk: high.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('region', { name: 'Approval: Release to production' })).toBeInTheDocument()
    fireEvent.click(within(gate).getByRole('button', { name: /Approve/ }))
    dialog = await screen.findByRole('alertdialog', { name: 'Approve Release to production?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve Release to production' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Approval: Release to production' })).toBeNull())
    expect(screen.queryByRole('region', { name: 'Approval: Release to production' })).toBeNull()
    expect(screen.getByText('Approved. Written to the audit log.')).toBeInTheDocument()
    expect(screen.getByText('Sample run. Approve or Reject changes this page only.')).toBeInTheDocument()
    // The decision is announced, and focus does not fall back to <body> when the buttons go.
    expect(screen.getByRole('status')).toHaveTextContent(/^Approved\. Written to the sample audit log/)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Sample delivery gate and audit log' })))
  })

  it('keeps the billing radio group to one tab stop and moves it with the arrow keys', () => {
    renderPage()
    const monthly = screen.getByRole('radio', { name: /Monthly/ })
    const yearly = screen.getByRole('radio', { name: /Yearly/ })
    expect(monthly).toHaveAttribute('tabindex', '0')
    expect(yearly).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(monthly, { key: 'ArrowRight' })
    expect(yearly).toHaveAttribute('aria-checked', 'true')
    expect(yearly).toHaveAttribute('tabindex', '0')
    expect(document.activeElement).toBe(yearly)
  })

  it('shows every skill domain with counts that add up to 104', () => {
    renderPage()
    expect(SKILL_DOMAINS.reduce((n, d) => n + d.count, 0)).toBe(104)
    for (const d of SKILL_DOMAINS) expect(screen.getByRole('heading', { level: 3, name: d.name })).toBeInTheDocument()
  })

  it('toggles pricing between monthly and yearly', () => {
    renderPage()
    const pro = PLANS.find((p) => p.tier === 'pro')!
    expect(screen.getByTestId('price-pro')).toHaveTextContent(`$${pro.monthly}`)
    const yearly = screen.getByRole('radio', { name: /Yearly/ })
    fireEvent.click(yearly)
    expect(yearly).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('price-pro')).toHaveTextContent(`$${pro.yearly}`)
    expect(screen.getByTestId('price-standard')).toHaveTextContent('$200')
    fireEvent.click(screen.getByRole('radio', { name: /Monthly/ }))
    expect(screen.getByTestId('price-standard')).toHaveTextContent('$20')
  })

  it('opens and closes FAQ answers accessibly', () => {
    renderPage()
    const faq = document.getElementById('faq')!
    const buttons = within(faq).getAllByRole('button')
    expect(buttons).toHaveLength(FAQS.length)
    expect(buttons[0]).toHaveAttribute('aria-expanded', 'true')
    expect(buttons[1]).toHaveAttribute('aria-expanded', 'false')
    const panel = document.getElementById(buttons[1].getAttribute('aria-controls')!)!
    expect(panel).toHaveAttribute('hidden')
    fireEvent.click(buttons[1])
    expect(buttons[1]).toHaveAttribute('aria-expanded', 'true')
    expect(buttons[0]).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('region', { name: FAQS[1].q })).toHaveTextContent(FAQS[1].a)
    fireEvent.click(buttons[1])
    expect(buttons[1]).toHaveAttribute('aria-expanded', 'false')
  })

  it('uses the verified data and secrets wording in the FAQ (docs/DECISIONS.md D3)', () => {
    const data = FAQS.find((f) => f.q === 'What happens to my code and data?')!.a
    expect(data).toContain(
      'Your GitHub token, your own LLM API key, your 2FA secret and webhook signing secrets are encrypted at rest; Forge API keys are stored only as hashes.',
    )
    expect(data).toContain(
      'Export everything in your account, or delete your account and all of its projects, builds, agent runs and history, at any time.',
    )
    for (const f of FAQS) expect(f.q + f.a).not.toContain('—')
  })

  it('hides the decorative hero windows from assistive tech', () => {
    const { container } = renderPage()
    const planes = container.querySelectorAll('.fl-plane > [aria-hidden="true"]')
    expect(planes.length).toBeGreaterThanOrEqual(5)
    planes.forEach((p) => expect(p).toHaveAttribute('inert'))
  })

  it('does not rely on inert: decorative controls are out of the tab order too', () => {
    const { container } = renderPage()
    const inside = container.querySelectorAll('.fl-plane [aria-hidden="true"] :is(a[href], button, input, textarea, [tabindex])')
    expect(inside.length).toBeGreaterThan(0)
    inside.forEach((n) => expect(n).toHaveAttribute('tabindex', '-1'))
  })

  it('scopes the engine tokens with a class, not :has(), and removes it on leave', () => {
    const { unmount } = renderPage()
    expect(document.documentElement).toHaveClass('fl-root')
    unmount()
    expect(document.documentElement).not.toHaveClass('fl-root')
  })
})

describe('landing sample session', () => {
  it('only uses valid Forge Ember catalog components', () => {
    const all = [
      ...agentsPane().components,
      ...tasksPane(INTENTS[0]).components,
      ...diffPane().components,
      ...[0, 1, 2, 3].flatMap((s) => planPane(s).components),
      ...gateComponents('waiting', null),
      ...gateComponents('approved', '10:00'),
      ...gateComponents('rejected', '10:00'),
    ]
    for (const c of all) expect(validateComponent(c), `${c.component} ${c.id}`).toMatchObject({ valid: true })
  })

  it('uses a capture only when the manifest lists its file', () => {
    expect(parseManifest({ assets: [{ file: 'planes/approval-card-high-risk-dark.webp' }, { file: 'stills/desktop-tiled-windows-dark.webp' }] })).toEqual({
      'window-approval': '/brand/capture/planes/approval-card-high-risk-dark.webp',
      'os-home': '/brand/capture/stills/desktop-tiled-windows-dark.webp',
    })
    expect(parseManifest([{ path: '/brand/capture/planes/chart-surface-dark.webp' }])).toEqual({ 'window-diff': '/brand/capture/planes/chart-surface-dark.webp' })
    expect(parseManifest({ files: [{ src: 'unrelated.png' }] })).toEqual({})
    expect(parseManifest(null)).toEqual({})
  })

  it('maps every capture to a file the shipped manifest lists', async () => {
    const fs = await import('node:fs')
    const manifest = JSON.parse(fs.readFileSync('public/brand/capture/manifest.json', 'utf8'))
    expect(Object.keys(parseManifest(manifest)).sort()).toEqual(Object.keys(CAPTURES).sort())
  })
})
