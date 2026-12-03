/**
 * Two-way data binding (A2UI v1.0): inputs bound with {"@path"} write back to
 * the surface's data model in the surfaceStore, composites get `bindings` /
 * `setValue`, and actions carry the current bound values in their context.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FORGE_CATALOG_ID, type A2UIServerMessage, type CompositeComponentProps, type UserActionRequest } from "../contracts"
import AgentConfigForm from "../capabilities/composites/AgentConfigForm"
import { GenUIProvider } from "./GenUIProvider"
import { registerComposite } from "./registry"
import { SurfaceView } from "./SurfaceView"
import { createSurfaceStore, MAX_DATA_MODEL_BYTES, type SurfaceStore } from "./surfaceStore"

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined)
  vi.spyOn(console, "error").mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function create(surfaceId: string, components: unknown[], dataModel: Record<string, unknown> = {}): A2UIServerMessage {
  return { version: "1.0", createSurface: { surfaceId, catalogId: FORGE_CATALOG_ID, components, dataModel } } as unknown as A2UIServerMessage
}

function mount(store: SurfaceStore, surfaceId: string, post = vi.fn().mockResolvedValue({})) {
  render(
    <GenUIProvider sessionId="ses_1" store={store} post={post}>
      <SurfaceView surfaceId={surfaceId} />
    </GenUIProvider>
  )
  return post
}

const contextOf = (post: ReturnType<typeof vi.fn>, call = 0) => (post.mock.calls[call][1] as UserActionRequest).a2ui.action.context

describe("AgentConfigForm two-way binding", () => {
  it("writes edits to the bound data model and sends them in the Create action's context", async () => {
    const store = createSurfaceStore()
    store.getState().applyMessage(
      create(
        "s",
        [
          { id: "root", component: "AgentConfigForm", value: { "@path": "/agent" }, submit: { event: { name: "agents.create.create", context: { project_id: "proj_1" } } } },
        ],
        { agent: { role: "", department: "engineering", skills: [], budget_usd: 1, objective: "triage bugs" } }
      )
    )
    const off = registerComposite("AgentConfigForm", AgentConfigForm)
    try {
      const post = mount(store, "s")
      fireEvent.change(screen.getByLabelText("Role"), { target: { value: "bug_triager" } })
      fireEvent.change(screen.getByLabelText("Department"), { target: { value: "qa" } })
      fireEvent.change(screen.getByLabelText("Skills (comma separated)"), { target: { value: "triage, github" } })

      const agent = store.getState().surfaces.s.dataModel.agent
      expect(agent).toMatchObject({ role: "bug_triager", department: "qa", skills: ["triage", "github"], budget_usd: 1 })
      // Keys the form does not own survive the write-back.
      expect(agent).toMatchObject({ objective: "triage bugs" })

      fireEvent.click(screen.getByRole("button", { name: "Create agent" }))
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
      expect(contextOf(post)).toMatchObject({ project_id: "proj_1", role: "bug_triager", department: "qa", skills: ["triage", "github"], budget_usd: 1 })
    } finally {
      off()
    }
  })
})

describe("composite bindings / setValue", () => {
  it("exposes the scope-resolved pointer of each bound prop and refuses writes outside them or over the size cap", () => {
    const store = createSurfaceStore()
    store.getState().applyMessage(
      create("s", [{ id: "root", component: "AgentConfigForm", value: { "@path": "/p" }, submit: { event: { name: "x" } } }], { p: "proj_1", other: 1 })
    )
    let received: CompositeComponentProps | null = null
    const off = registerComposite("AgentConfigForm", (p: CompositeComponentProps) => {
      received = p
      return <p>{String(p.props.value)}</p>
    })
    try {
      mount(store, "s")
      const p = received! as CompositeComponentProps
      expect(p.props.value).toBe("proj_1")
      expect(p.bindings).toEqual({ value: "/p" })
      expect(p.setValue!("/other", 2)).toBe(false)
      expect(p.setValue!("/p", "x".repeat(MAX_DATA_MODEL_BYTES + 10))).toBe(false)
      expect(store.getState().surfaces.s.dataModel).toEqual({ p: "proj_1", other: 1 })
      let ok = false
      act(() => {
        ok = p.setValue!("/p", "proj_2")
      })
      expect(ok).toBe(true)
      expect(store.getState().surfaces.s.dataModel).toEqual({ p: "proj_2", other: 1 })
      expect(screen.getByText("proj_2")).toBeInTheDocument()
    } finally {
      off()
    }
  })
})

describe("core inputs write back", () => {
  const form = () =>
    create(
      "f",
      [
        { id: "root", component: "Form", children: ["name", "tier", "notify"], submitLabel: "Create",
          submit: { event: { name: "create_thing", context: { name: { "@path": "/form/name" }, tier: { "@path": "/form/tier" }, notify: { "@path": "/form/notify" } } } } },
        { id: "name", component: "TextField", label: "Name", value: { "@path": "/form/name" } },
        { id: "tier", component: "Select", label: "Tier", value: { "@path": "/form/tier" }, options: [{ value: "fast", label: "Fast" }, { value: "best", label: "Best" }] },
        { id: "notify", component: "Toggle", label: "Notify me", value: { "@path": "/form/notify" } },
      ],
      { form: { name: "", tier: "fast", notify: false } }
    )

  it("TextField, Select and Toggle update the data model and the submit context", async () => {
    const store = createSurfaceStore()
    store.getState().applyMessage(form())
    const post = mount(store, "f")
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Scout" } })
    fireEvent.change(screen.getByLabelText("Tier"), { target: { value: "best" } })
    fireEvent.click(screen.getByRole("switch", { name: "Notify me" }))
    expect(store.getState().surfaces.f.dataModel).toEqual({ form: { name: "Scout", tier: "best", notify: true } })
    expect(screen.getByLabelText("Name")).toHaveValue("Scout")
    fireEvent.click(screen.getByRole("button", { name: "Create" }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(contextOf(post)).toEqual({ name: "Scout", tier: "best", notify: true })
  })

  it("a write that would exceed the data-model size cap is refused", () => {
    const store = createSurfaceStore()
    const big = "y".repeat(MAX_DATA_MODEL_BYTES - 200)
    store.getState().applyMessage(
      create("c", [{ id: "root", component: "TextField", label: "Notes", value: { "@path": "/notes" }, maxLength: 20000 }], { notes: "", big })
    )
    mount(store, "c")
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "short" } })
    expect(store.getState().surfaces.c.dataModel.notes).toBe("short")
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "z".repeat(5000) } })
    expect(store.getState().surfaces.c.dataModel.notes).toBe("short")
    expect(screen.getByLabelText("Notes")).toHaveValue("short")
  })
})
