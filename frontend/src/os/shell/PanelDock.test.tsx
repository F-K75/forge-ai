import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MOBILE_QUERY } from "./hooks"
import { PanelDock } from "./PanelDock"
import { emptyWorkspace, useWindowStore } from "./windowStore"
import { WORKSPACE_STORAGE_KEY, startWorkspaceSync } from "./workspaceClient"

vi.mock("./WindowContent", () => ({
  WindowContent: ({ win }: { win: { title: string } }) => <p>body of {win.title}</p>,
}))

const s = () => useWindowStore.getState()
const originalMatchMedia = window.matchMedia
let phone = false
const listeners = new Set<() => void>()

function setPhone(next: boolean) {
  phone = next
  act(() => listeners.forEach((l) => l()))
}

beforeEach(() => {
  phone = false
  listeners.clear()
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() {
      return query === MOBILE_QUERY && phone
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  })) as unknown as typeof window.matchMedia
  localStorage.clear()
  s().hydrate(emptyWorkspace())
  s().setPanelSheet("peek")
})

afterEach(() => {
  cleanup()
  window.matchMedia = originalMatchMedia
})

const dock = () => screen.getByRole("complementary", { name: "Side panel" })
// jsdom has no Tailwind: the collapsed body carries the `hidden` class.
const bodyShown = () => !screen.getByText("body of Run timeline").parentElement!.classList.contains("hidden")

describe("PanelDock across devices", () => {
  it("a panel left open on desktop restores on a phone as a collapsed sheet, and as the side panel back on desktop", () => {
    // Desktop: open a run timeline in the side panel; it is persisted as the user's intent.
    s().open({ kind: "surface", surface_id: "srf_run", title: "Run timeline", presentation: "panel" })
    const saved = s().workspace
    expect(saved.windows[0]!.presentation).toBe("panel")
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(saved))

    // Phone: the same workspace is restored.
    s().hydrate(emptyWorkspace())
    s().setPanelSheet("expanded")
    phone = true
    const h = startWorkspaceSync({ transport: null })
    render(<PanelDock />)
    expect(dock()).toHaveAttribute("data-sheet", "peek")
    expect(dock().className).not.toMatch(/\bfixed\b/)
    expect(bodyShown()).toBe(false)
    const toggle = screen.getByRole("button", { name: "Expand Run timeline" })
    expect(toggle).toHaveAttribute("aria-expanded", "false")

    // Tapping the handle expands it to a sheet; the stored intent is untouched.
    fireEvent.click(toggle)
    expect(dock()).toHaveAttribute("data-sheet", "expanded")
    expect(dock().className).toMatch(/\bfixed\b/)
    expect(bodyShown()).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Collapse Run timeline" }))
    expect(dock()).toHaveAttribute("data-sheet", "peek")
    expect(s().workspace.windows[0]!.presentation).toBe("panel")

    // Back on desktop: the side panel, not a sheet.
    setPhone(false)
    expect(dock()).not.toHaveAttribute("data-sheet")
    expect(dock().className).toMatch(/w-\[400px\]/)
    expect(bodyShown()).toBe(true)
    h.stop()
  })

  it("expands when a panel is opened, tapped or moved into the dock on a phone", () => {
    phone = true
    const a = s().open({ kind: "surface", surface_id: "a", title: "Library", presentation: "panel" })
    render(<PanelDock />)
    expect(dock()).toHaveAttribute("data-sheet", "expanded")

    act(() => s().setPanelSheet("peek"))
    fireEvent.click(screen.getByRole("tab", { name: "Library" }))
    expect(dock()).toHaveAttribute("data-sheet", "expanded")

    // Background opens (focus: false) don't pop the sheet open.
    act(() => s().setPanelSheet("peek"))
    act(() => {
      s().open({ kind: "surface", surface_id: "b", title: "Quiet", presentation: "panel", focus: false })
    })
    expect(dock()).toHaveAttribute("data-sheet", "peek")

    act(() => s().focus(a))
    expect(dock()).toHaveAttribute("data-sheet", "expanded")
  })
})
