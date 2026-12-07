/**
 * Keyboard and screen-reader behaviour fixed in the WCAG 2.2 AA audit
 * (docs/design/ACCESSIBILITY_AUDIT.md): focus trapping and restoration in
 * modal layers, menu-button keyboard model, and axe checks on the changed
 * components. The browser-level sweep is tests/a11y.spec.ts.
 */
import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useRef, useState } from "react"
import { MemoryRouter } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { axe } from "vitest-axe"
import { ConfirmDialogHost, requestConfirm } from "./ConfirmDialog"
import { AccountMenu } from "./AccountMenu"
import { CommandPalette } from "../../components/CommandPalette"
import { OSWindow } from "../../components/OSWindow"
import BrandLogo from "../../components/BrandLogo"
import { SafeMarkdown } from "../../components/ui/SafeMarkdown"
import { useFocusTrap } from "../../hooks/useFocusTrap"

const AXE = { rules: { "color-contrast": { enabled: false } } }
const tick = () => act(() => new Promise((r) => setTimeout(r, 5)))

afterEach(cleanup)

describe("ConfirmDialog focus", () => {
  it("traps Tab inside the alertdialog and returns focus to the opener on Escape", async () => {
    render(
      <>
        <button type="button" onClick={() => void requestConfirm({ surfaceId: "s", componentId: "c", actionName: "files.delete", label: null, riskLevel: "high", context: {} })}>
          Open
        </button>
        <ConfirmDialogHost />
      </>,
    )
    const opener = screen.getByRole("button", { name: "Open" })
    opener.focus()
    fireEvent.click(opener)
    const dialog = await screen.findByRole("alertdialog")
    const [cancel, confirm] = Array.from(dialog.querySelectorAll("button"))
    expect(document.activeElement).toBe(cancel)
    confirm.focus()
    fireEvent.keyDown(confirm, { key: "Tab" })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(confirm)
    fireEvent.keyDown(window, { key: "Escape" })
    await tick()
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})

function TrapHarness() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(ref, open)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Launch
      </button>
      {open && (
        <div ref={ref} role="dialog" aria-label="Trap">
          <button type="button">One</button>
          <div tabIndex={-1} data-testid="scroller">
            text
          </div>
          <button type="button" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      )}
      <button type="button">Outside</button>
    </>
  )
}

describe("useFocusTrap", () => {
  it("moves focus in, wraps Tab, steps from a non-tabbable inside, pulls stray focus back and restores", async () => {
    render(<TrapHarness />)
    const launch = screen.getByRole("button", { name: "Launch" })
    launch.focus()
    fireEvent.click(launch)
    const one = await screen.findByRole("button", { name: "One" })
    expect(document.activeElement).toBe(one)
    const done = screen.getByRole("button", { name: "Done" })
    done.focus()
    fireEvent.keyDown(done, { key: "Tab" })
    expect(document.activeElement).toBe(one)
    screen.getByTestId("scroller").focus()
    fireEvent.keyDown(document.activeElement!, { key: "Tab" })
    expect(document.activeElement).toBe(done)
    screen.getByRole("button", { name: "Outside" }).focus()
    expect(document.activeElement).toBe(one)
    fireEvent.click(done)
    await waitFor(() => expect(document.activeElement).toBe(launch))
  })
})

function renderWithShell(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("CommandPalette", () => {
  it("is a modal combobox: focus on the input, Tab stays inside, Escape closes and restores focus", async () => {
    const { container } = renderWithShell(
      <>
        <button type="button">Before</button>
        <CommandPalette items={[{ id: "a", label: "Alpha", section: "Actions", run: () => {} }, { id: "b", label: "Beta", section: "Actions", run: () => {} }]} />
      </>,
    )
    const before = screen.getByRole("button", { name: "Before" })
    before.focus()
    fireEvent.keyDown(window, { key: "k", ctrlKey: true })
    const input = await screen.findByRole("combobox", { name: "Search commands" })
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect(screen.getAllByRole("option").every((o) => o.tabIndex === -1)).toBe(true)
    expect(await axe(container, AXE)).toHaveNoViolations()
    fireEvent.keyDown(input, { key: "Tab" })
    expect(screen.getByRole("dialog", { name: "Command palette" }).contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(window, { key: "Escape" })
    await waitFor(() => expect(document.activeElement).toBe(before))
  })
})

describe("AccountMenu", () => {
  it("follows the menu-button model: focus into the menu, arrows rove, Escape returns to the trigger", async () => {
    const { container } = renderWithShell(<AccountMenu />)
    const trigger = screen.getByRole("button", { name: /^Account/ })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "ArrowDown" })
    const menu = await screen.findByRole("menu", { name: "Account" })
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'))
    expect(items.every((i) => i.tabIndex === -1)).toBe(true)
    await waitFor(() => expect(document.activeElement).toBe(items[0]))
    fireEvent.keyDown(items[0], { key: "ArrowDown" })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1], { key: "End" })
    expect(document.activeElement).toBe(items[items.length - 1])
    expect(await axe(container, AXE)).toHaveNoViolations()
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("menu")).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})

describe("changed components pass axe", () => {
  it("OSWindow controls are named buttons with the dot hidden from assistive tech", async () => {
    const { container } = render(
      <OSWindow id="w1" title="Report" role="dialog">
        <p>Body</p>
      </OSWindow>,
    )
    for (const name of ["Close Report", "Minimize Report", "Maximize Report"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("h-6", "w-6")
    }
    expect(await axe(container, AXE)).toHaveNoViolations()
  })

  it("SafeMarkdown makes wide code and tables keyboard-scrollable", async () => {
    const { container } = render(<SafeMarkdown source={"```\nconst x = 1\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |"} variant="prose" />)
    expect(container.querySelector("pre")).toHaveAttribute("tabindex", "0")
    expect(screen.getByRole("region", { name: "Table: A, B" })).toHaveAttribute("tabindex", "0")
    expect(await axe(container, AXE)).toHaveNoViolations()
  })

  it("BrandLogo is decorative next to visible brand text", async () => {
    const { container } = render(
      <a href="/home">
        <BrandLogo size="sm" decorative /> Forge AI
      </a>,
    )
    expect(container.querySelector("img")).toHaveAttribute("alt", "")
    render(<BrandLogo size="sm" />)
    expect(screen.getByRole("img", { name: "Forge AI" })).toBeInTheDocument()
    expect(await axe(container, AXE)).toHaveNoViolations()
  })
})
