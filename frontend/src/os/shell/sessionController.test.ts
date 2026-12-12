import { afterEach, describe, expect, it, vi } from "vitest"
import type { OsEvent, TurnAccepted } from "../contracts"
import { osBackend } from "./adapters"
import { STATIC_CAPABILITY_CATALOG } from "../capabilities"
import { detachSession, launchCapability, launchPrompt, sendPrompt, withActionProject } from "./sessionController"
import { emptyThread, reduceThread, useSessionStore } from "./sessionStore"
import { useWindowStore } from "./windowStore"

const SID = "ses_race"

function ev(seq: number, type: OsEvent["type"], data: unknown, turn = "turn_fast"): OsEvent {
  return { v: "forge-os/1", seq, session_id: SID, turn_id: turn, ts: "2026-11-28T10:00:00Z", type, data } as OsEvent
}

afterEach(() => {
  detachSession()
  vi.restoreAllMocks()
})

// QA (live, no key): a deterministic turn finished on the open stream before
// the POST that started it resolved; sendPrompt then marked the finished turn
// as running and the composer stayed on "Stop" for good.
describe("sendPrompt vs a turn that already ended on the stream", () => {
  it("does not mark an already-completed turn as running", async () => {
    useWindowStore.getState().setActiveSession(SID)
    useSessionStore.getState().setThread(SID, emptyThread(true))
    vi.spyOn(osBackend, "createTurn").mockImplementation(async () => {
      // The stream delivers the whole turn first…
      for (const e of [
        ev(1, "turn.started", { message_id: "msg_u", prompt_preview: "show my projects" }),
        ev(2, "turn.completed", { status: "completed" }),
      ]) {
        useSessionStore.getState().updateThread(SID, (t) => reduceThread(t, e).thread)
      }
      // …then the POST resolves.
      return { session_id: SID, turn_id: "turn_fast", stream_path: `/v1/os/sessions/${SID}/stream`, after_seq: 0 } as TurnAccepted
    })
    await sendPrompt({ prompt: "show my projects" })
    expect(useSessionStore.getState().threads[SID]?.runningTurnId).toBeNull()
  })

  it("still marks a turn running when its end has not arrived yet", async () => {
    useWindowStore.getState().setActiveSession(SID)
    useSessionStore.getState().setThread(SID, emptyThread(true))
    vi.spyOn(osBackend, "createTurn").mockResolvedValue({
      session_id: SID, turn_id: "turn_slow", stream_path: `/v1/os/sessions/${SID}/stream`, after_seq: 0,
    } as TurnAccepted)
    await sendPrompt({ prompt: "tell me a joke" })
    expect(useSessionStore.getState().threads[SID]?.runningTurnId).toBe("turn_slow")
  })

  // QA (live): a second prompt in an open session showed twice, one copy
  // dimmed. turn.started arrived on the already-open stream before the POST
  // resolved, so nothing tied it to the optimistic message (no turn id yet,
  // different message id); client_turn_id does.
  it("reconciles the optimistic prompt with a turn.started that beats the POST", async () => {
    useWindowStore.getState().setActiveSession(SID)
    useSessionStore.getState().setThread(SID, emptyThread(true))
    vi.spyOn(osBackend, "createTurn").mockImplementation(async (_sid, req) => {
      const e = ev(1, "turn.started", { message_id: "msg_server_u", prompt_preview: "second question", client_turn_id: req.client_turn_id }, "turn_two")
      useSessionStore.getState().updateThread(SID, (t) => reduceThread(t, e).thread)
      return { session_id: SID, turn_id: "turn_two", stream_path: `/v1/os/sessions/${SID}/stream`, after_seq: 0 } as TurnAccepted
    })
    await sendPrompt({ prompt: "second question" })
    const users = useSessionStore.getState().threads[SID]!.messages.filter((m) => m.role === "user")
    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({ id: "msg_server_u", turn_id: "turn_two", text: "second question" })
    expect(users[0]!.pending).toBeFalsy()
  })

})

// Review B-1: palette / library / sidebar opening an a2ui capability showed an
// empty "ask in the prompt" window. It now requests the surface as an explicit turn.
describe("launchCapability", () => {
  const a2uiIds = STATIC_CAPABILITY_CATALOG.capabilities.filter((c) => c.renderer.kind === "a2ui").map((c) => c.id)

  it.each(a2uiIds)("%s is requested from the server, not opened as a placeholder", async (id) => {
    useWindowStore.getState().setActiveSession(SID)
    useSessionStore.getState().setThread(SID, emptyThread(true))
    const before = useWindowStore.getState().workspace.windows.length
    const create = vi.spyOn(osBackend, "createTurn").mockResolvedValue({
      session_id: SID, turn_id: "turn_l", stream_path: `/v1/os/sessions/${SID}/stream`, after_seq: 0,
    } as TurnAccepted)
    expect(launchCapability(id)).toBeNull()
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const req = create.mock.calls[0]![1]
    expect(req.prompt).toBe(launchPrompt(id))
    expect(req.prompt).toMatch(new RegExp(`(^|\\s)/${id.replace(/\./g, "\\.")}$`))
    expect(useWindowStore.getState().workspace.windows.length).toBe(before)
  })

  it("opens component and legacy capabilities directly, without a turn", () => {
    const create = vi.spyOn(osBackend, "createTurn")
    const id = launchCapability("projects.manage")
    expect(id).toBeTruthy()
    expect(create).not.toHaveBeenCalled()
  })
})

describe("ended turn bookkeeping", () => {
  it("is bounded", () => {
    let t = emptyThread(true)
    for (let i = 1; i <= 40; i++) t = reduceThread(t, ev(i, "turn.completed", { status: "completed" }, `turn_${i}`)).thread
    expect(t.endedTurnIds).toHaveLength(32)
    expect(t.endedTurnIds?.at(-1)).toBe("turn_40")
  })
})

// Live QA: "Create agent" on a generated form was refused with "This capability
// needs a project" because the OS session is not project-bound.
describe("withActionProject", () => {
  const req = (name: string, context: Record<string, unknown> = {}) => ({
    action_id: "a1", session_id: SID,
    a2ui: { version: "1.0" as const, action: { name, surfaceId: "srf", sourceComponentId: "b", timestamp: "2026-12-03T10:00:00Z", context } },
  })

  it("adds the active project to actions of project-bound capabilities", () => {
    expect(withActionProject(req("agents.create.create", { role: "x" }), "p1").a2ui.action.context).toEqual({ role: "x", project_id: "p1" })
  })

  it("keeps a project the surface already names, and leaves other actions alone", () => {
    expect(withActionProject(req("agents.create.create", { project_id: "p0" }), "p1").a2ui.action.context.project_id).toBe("p0")
    const plain = req("models.compare.compare")
    expect(withActionProject(plain, "p1")).toBe(plain)
    const none = req("agents.create.create")
    expect(withActionProject(none, null)).toBe(none)
  })
})
