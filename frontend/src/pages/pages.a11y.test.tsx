/**
 * Accessibility behaviour of the components changed in the second WCAG 2.2 AA
 * pass (legacy pages: planning, agents, admin, marketplace, reviews, history,
 * files). See docs/design/ACCESSIBILITY_AUDIT.md.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { MemoryRouter } from "react-router-dom"
import { axe } from "vitest-axe"
import { ModalFocus } from "../components/ui/ModalFocus"
import { Tabs } from "../components/ui/Tabs"
import { CreateSprintModal } from "./pm/sprint/CreateSprintModal"
import { AgentPayloadModal } from "./pm/agentRun/AgentPayloadModal"
import AdminOpsPage from "./AdminOpsPage"
import KanbanTab from "./pm/KanbanTab"
import { usePMStore } from "../store/pmStore"

vi.mock("../lib/pmApi", () => ({
  tasksApi: { execute: vi.fn().mockResolvedValue({}), updateStatus: vi.fn().mockResolvedValue({}) },
}))
// Admin sub-pages fetch data; their content is not under test here.
vi.mock("./AdminConsole", () => ({ default: () => <p>overview</p> }))
vi.mock("./LLMManagementPage", () => ({ default: () => <p>llm</p> }))
vi.mock("./PromptStudioPage", () => ({ default: () => <p>prompts</p> }))
vi.mock("./OptimizationDashboard", () => ({ default: () => <p>optimization</p> }))
vi.mock("./EngineeringHealthPage", () => ({ default: () => <p>health</p> }))

const AXE = { rules: { "color-contrast": { enabled: false } } }
const frame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))))

afterEach(cleanup)

function DialogHarness({ nested = false }: { nested?: boolean }) {
  const [open, setOpen] = useState(false)
  const [inner, setInner] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="Outer">
          <ModalFocus onClose={() => setOpen(false)} />
          <button type="button">First</button>
          {nested && (
            <button type="button" onClick={() => setInner(true)}>
              Nested
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)}>
            Last
          </button>
          {inner && (
            <div role="dialog" aria-modal="true" aria-label="Inner">
              <ModalFocus onClose={() => setInner(false)} />
              <button type="button">Inner only</button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

describe("ModalFocus / useModalDialog", () => {
  it("moves focus in, wraps Tab, closes on Escape and restores focus", async () => {
    const { container } = render(<DialogHarness />)
    const opener = screen.getByRole("button", { name: "Open" })
    opener.focus()
    fireEvent.click(opener)
    await frame()
    expect(screen.getByRole("button", { name: "First" })).toBe(document.activeElement)
    screen.getByRole("button", { name: "Last" }).focus()
    fireEvent.keyDown(document.activeElement!, { key: "Tab" })
    expect(screen.getByRole("button", { name: "First" })).toBe(document.activeElement)
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true })
    expect(screen.getByRole("button", { name: "Last" })).toBe(document.activeElement)
    expect(await axe(container, AXE)).toHaveNoViolations()
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(opener).toBe(document.activeElement)
  })

  it("only the topmost of stacked dialogs handles Escape and Tab", async () => {
    render(<DialogHarness nested />)
    fireEvent.click(screen.getByRole("button", { name: "Open" }))
    await frame()
    const nested = screen.getByRole("button", { name: "Nested" })
    nested.focus()
    fireEvent.click(nested)
    await frame()
    expect(screen.getByRole("button", { name: "Inner only" })).toBe(document.activeElement)
    fireEvent.keyDown(document.activeElement!, { key: "Tab" })
    expect(screen.getByRole("button", { name: "Inner only" })).toBe(document.activeElement)
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("dialog", { name: "Inner" })).toBeNull()
    expect(screen.getByRole("dialog", { name: "Outer" })).toBeTruthy()
    expect(nested).toBe(document.activeElement)
  })
})

describe("Tabs (ui)", () => {
  it("has one tab stop and selects with arrow keys, Home and End", async () => {
    function Harness() {
      const [v, setV] = useState("a")
      return (
        <Tabs
          label="Views"
          value={v}
          onChange={setV}
          items={[
            { value: "a", label: "Alpha" },
            { value: "b", label: "Beta" },
            { value: "c", label: "Gamma" },
          ]}
        />
      )
    }
    const { container } = render(<Harness />)
    const tabs = screen.getAllByRole("tab")
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1])
    tabs[0]!.focus()
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" })
    expect(screen.getByRole("tab", { name: "Beta" })).toBe(document.activeElement)
    expect(screen.getByRole("tab", { name: "Beta" }).getAttribute("aria-selected")).toBe("true")
    fireEvent.keyDown(document.activeElement!, { key: "End" })
    expect(screen.getByRole("tab", { name: "Gamma" }).getAttribute("aria-selected")).toBe("true")
    fireEvent.keyDown(document.activeElement!, { key: "Home" })
    expect(screen.getByRole("tab", { name: "Alpha" })).toBe(document.activeElement)
    expect(screen.getByRole("tablist", { name: "Views" })).toBeTruthy()
    expect(await axe(container, AXE)).toHaveNoViolations()
  })
})

describe("AdminOpsPage section tabs", () => {
  it("rove with arrow keys and label the panel", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/admin?tab=overview"]}>
        <AdminOpsPage />
      </MemoryRouter>,
    )
    const overview = screen.getByRole("tab", { name: /Overview/ })
    expect(overview.tabIndex).toBe(0)
    overview.focus()
    fireEvent.keyDown(overview, { key: "ArrowRight" })
    const llm = screen.getByRole("tab", { name: /LLM & Models/ })
    expect(llm).toBe(document.activeElement)
    expect(llm.getAttribute("aria-selected")).toBe("true")
    expect(screen.getByRole("tabpanel").textContent).toBe("llm")
    expect(await axe(container, AXE)).toHaveNoViolations()
  })
})

describe("planning dialogs", () => {
  it("CreateSprintModal is a labelled modal with a named close button and no axe violations", async () => {
    const onClose = vi.fn()
    const { container } = render(<CreateSprintModal isOpen onClose={onClose} onCreateSprint={vi.fn()} currentSprintCount={1} />)
    await frame()
    const dialog = screen.getByRole("dialog", { name: /Plan new sprint cycle/ })
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy()
    expect(await axe(container, AXE)).toHaveNoViolations()
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("AgentPayloadModal: keyboard-reachable payload region, no axe violations", async () => {
    const { container } = render(
      <AgentPayloadModal isOpen onClose={vi.fn()} title="PRD payload" agentName="PM" payload={{ a: 1 }} />,
    )
    await frame()
    const region = screen.getByRole("region", { name: "Payload" })
    expect(region.tabIndex).toBe(0)
    expect(await axe(container, AXE)).toHaveNoViolations()
  })
})

describe("KanbanTab keyboard alternative to drag and drop", () => {
  beforeEach(() => {
    usePMStore.setState({
      tasks: [
        { id: "task-1", title: "Implement OAuth token refresh", status: "backlog", priority: "p0", initiative_id: "i" },
        { id: "task-2", title: "Write API docs", status: "ready", priority: "p2", initiative_id: "i" },
      ] as never,
      sprints: [] as never,
      initiative: { id: "i", name: "Test", tech_stack: [] } as never,
    })
  })

  it("cards are not buttons wrapping buttons; Alt+ArrowRight moves a task and announces it", async () => {
    const { container } = render(<KanbanTab />)
    const title = screen.getByRole("button", { name: "Implement OAuth token refresh" })
    expect(title.closest('[role="button"]')).toBeNull()
    title.focus()
    fireEvent.keyDown(title, { key: "ArrowRight", altKey: true })
    expect(usePMStore.getState().tasks.find((t) => t.id === "task-1")?.status).toBe("ready")
    expect(screen.getByText(/Implement OAuth token refresh moved to Ready/).getAttribute("aria-live")).toBe("polite")
    fireEvent.keyDown(screen.getByRole("button", { name: "Implement OAuth token refresh" }), { key: "ArrowLeft", altKey: true })
    expect(usePMStore.getState().tasks.find((t) => t.id === "task-1")?.status).toBe("backlog")
    const results = await axe(container, { rules: { ...AXE.rules, region: { enabled: false } } })
    expect(results.violations.filter((v) => v.id === "nested-interactive")).toEqual([])
  })
})
