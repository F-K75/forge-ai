import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { WindowState, WorkspaceState } from "../contracts"
import { WORKSPACE_STORAGE_KEY, loadLocalWorkspace, mergeWorkspace, startWorkspaceSync, type WorkspaceTransport } from "./workspaceClient"
import { emptyWorkspace, useWindowStore } from "./windowStore"

const win = (id: string, patch: Partial<WindowState> = {}): WindowState => ({
  id,
  kind: "surface",
  title: id,
  presentation: "window",
  surface_id: id,
  z: 1,
  state: "normal",
  ...patch,
})
const ws = (version: number, windows: WindowState[], patch: Partial<WorkspaceState> = {}): WorkspaceState => ({
  ...emptyWorkspace(),
  version,
  windows,
  updated_at: "2026-11-27T10:00:00.000Z",
  ...patch,
})

describe("mergeWorkspace (409 reconciliation)", () => {
  it("server wins on workspace fields; local window changes, adds and deletes survive", () => {
    const base = ws(3, [win("a"), win("b"), win("c")])
    const local = ws(3, [win("a", { title: "moved", bounds: { x: 9, y: 9, w: 400, h: 300 } }), win("c"), win("new")], {
      nav_collapsed: true,
    })
    const server = ws(4, [win("a"), win("b", { title: "server edit" }), win("c", { title: "server c" }), win("srv")], {
      name: "Renamed on server",
    })
    const merged = mergeWorkspace(base, local, server)
    const byId = Object.fromEntries(merged.windows.map((w) => [w.id, w]))
    expect(merged.version).toBe(4)
    expect(merged.name).toBe("Renamed on server")
    expect(merged.nav_collapsed).toBe(false)
    expect(byId.a!.title).toBe("moved") // local change wins
    expect(byId.b).toBeUndefined() // deleted locally
    expect(byId.c!.title).toBe("server c") // unchanged locally -> server copy
    expect(byId.new).toBeDefined() // added locally
    expect(byId.srv).toBeDefined() // added on server
  })
})

describe("startWorkspaceSync", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it("mirrors to localStorage and survives a reload", () => {
    const h = startWorkspaceSync({ transport: null })
    useWindowStore.getState().open({ kind: "surface", surface_id: "x", title: "X" })
    expect(loadLocalWorkspace().windows).toHaveLength(1)
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toContain('"surface_id":"x"')
    h.stop()
  })

  it("debounces PUTs with the server version and merges on 409", async () => {
    let serverState = ws(5, [win("srv")])
    const put = vi.fn(async (body: WorkspaceState) => {
      if (body.version !== serverState.version) throw { status: 409 }
      serverState = { ...body, version: body.version + 1 }
      return serverState
    })
    const transport: WorkspaceTransport = { getCurrent: vi.fn(async () => serverState), put }
    useWindowStore.getState().hydrate(emptyWorkspace())
    localStorage.clear()
    const h = startWorkspaceSync({ transport, debounceMs: 100 })
    await vi.runOnlyPendingTimersAsync() // initial GET
    expect(useWindowStore.getState().workspace.version).toBe(5)

    // Someone else bumps the server meanwhile.
    serverState = ws(6, [win("srv"), win("other")])
    useWindowStore.getState().open({ kind: "surface", surface_id: "mine", title: "Mine" })
    useWindowStore.getState().open({ kind: "surface", surface_id: "mine2", title: "Mine 2" })
    await vi.advanceTimersByTimeAsync(150) // one debounced PUT -> 409 -> merge
    await vi.advanceTimersByTimeAsync(150) // retry PUT
    await h.flush()
    const ids = useWindowStore.getState().workspace.windows.map((w) => w.surface_id)
    expect(ids).toEqual(expect.arrayContaining(["srv", "other", "mine", "mine2"]))
    expect(put.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(useWindowStore.getState().workspace.version).toBe(7)
    h.stop()
  })

  // Review S-5: the local default id could win the first sync (client clock
  // ahead / never-saved server workspace) and every PUT then 404ed.
  it("adopts the server id when the local mirror on ws_default wins the first sync", async () => {
    const server = ws(0, [], { id: "wsp_server", updated_at: "2000-01-01T00:00:00.000Z" })
    const put = vi.fn(async (body: WorkspaceState) => ({ ...body, version: body.version + 1 }))
    const transport: WorkspaceTransport = { getCurrent: vi.fn(async () => server), put }
    localStorage.clear()
    useWindowStore.getState().hydrate({ ...emptyWorkspace(), id: "ws_default", windows: [win("local")], updated_at: "2099-01-01T00:00:00.000Z" })
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(useWindowStore.getState().workspace))
    const h = startWorkspaceSync({ transport, debounceMs: 50 })
    await vi.runOnlyPendingTimersAsync()
    await h.flush()
    expect(put).toHaveBeenCalled()
    expect(put.mock.calls.every(([b]) => b.id === "wsp_server")).toBe(true)
    expect(useWindowStore.getState().workspace.id).toBe("wsp_server")
    expect(useWindowStore.getState().workspace.windows.map((w) => w.surface_id)).toEqual(["local"])
    h.stop()
  })

  it("never pushes another workspace's mirror (other account / device): the server wins", async () => {
    const server = ws(0, [win("theirs")], { id: "wsp_b" })
    const put = vi.fn(async (body: WorkspaceState) => ({ ...body, version: body.version + 1 }))
    const transport: WorkspaceTransport = { getCurrent: vi.fn(async () => server), put }
    localStorage.clear()
    useWindowStore.getState().hydrate({ ...emptyWorkspace(), id: "wsp_a", version: 9, windows: [win("old")], updated_at: "2099-01-01T00:00:00.000Z" })
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(useWindowStore.getState().workspace))
    const h = startWorkspaceSync({ transport, debounceMs: 50 })
    await vi.runOnlyPendingTimersAsync()
    await h.flush()
    expect(put).not.toHaveBeenCalled()
    expect(useWindowStore.getState().workspace.id).toBe("wsp_b")
    expect(useWindowStore.getState().workspace.windows.map((w) => w.surface_id)).toEqual(["theirs"])
    h.stop()
  })
})
