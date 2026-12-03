/**
 * Demo fake vs live backend (no-key mode) parity. The same scripted prompts
 * run through the fake; every event must satisfy the shared contract and have
 * the shape the live backend produces for that prompt (backend/core/os:
 * planner + executors + actions), so demo-mode tests say something about live.
 */
import { describe, expect, it } from "vitest"
import type { AttachmentRef, OsEvent, UserActionRequest } from "../../contracts"
import { actionNeedsConfirmation, resolveActionName } from "../../capabilities/catalog"
import { validateContract, validateOsEvent } from "../../validate"
import { createFakeOsBackend } from "./fakeOsBackend"
import { LLM_UNAVAILABLE } from "./fakePlanner"

type Fake = ReturnType<typeof createFakeOsBackend>

function collect(be: Fake, sessionId: string, afterSeq: number, until: (e: OsEvent) => boolean) {
  const events: OsEvent[] = []
  return new Promise<OsEvent[]>((done) => {
    be.subscribe(sessionId, {
      onEvent: (e) => {
        events.push(e)
        if (until(e)) done(events)
      },
      onInvalid: (raw, errors) => {
        throw new Error(`invalid event ${JSON.stringify(raw)}: ${JSON.stringify(errors)}`)
      },
    }, afterSeq)
  })
}

const terminal = (e: OsEvent) => e.type === "turn.completed" || e.type === "turn.failed"

async function turn(prompt: string, opts: { be?: Fake; attachments?: AttachmentRef[] } = {}) {
  const be = opts.be ?? createFakeOsBackend({ storage: null, speed: 0 })
  const accepted = await be.createTurn(null, { client_turn_id: `ct_${prompt.length}_${Math.random()}`, prompt, attachments: opts.attachments })
  const events = await collect(be, accepted.session_id, accepted.after_seq, terminal)
  for (const e of events) expect(validateOsEvent(e).errors, e.type).toEqual([])
  expect(events.filter(terminal)).toHaveLength(1)
  expect(events.map((e) => e.type).slice(0, 3)).toEqual(["turn.started", "intent.resolved", "plan.ready"])
  return { be, accepted, events }
}

const surfaceOf = (events: OsEvent[]) => {
  const created = events.find((e) => e.type === "a2ui.message")
  const msg = created?.type === "a2ui.message" ? created.data.message : null
  return msg && "createSurface" in msg ? { ...msg.createSurface, components: msg.createSurface.components ?? [] } : null
}
const placementOf = (events: OsEvent[]) => {
  const e = events.find((x) => x.type === "surface.placed")
  return e?.type === "surface.placed" ? e.data.placement : null
}

// Expected live shapes for the scripted prompts (no model key, no file unless attached).
const SCRIPT: { prompt: string; types: string[]; capability?: string }[] = [
  { prompt: "Tell me a joke", types: ["turn.started", "intent.resolved", "plan.ready", "turn.failed"] },
  { prompt: "Hello", types: ["turn.started", "intent.resolved", "plan.ready", "turn.failed"] },
  { prompt: "Chart revenue by region", types: ["turn.started", "intent.resolved", "plan.ready", "a2ui.message", "surface.placed", "turn.completed"], capability: "data.analyze" },
  { prompt: "Build me a site for my bakery", types: ["turn.started", "intent.resolved", "plan.ready", "surface.placed", "turn.completed"], capability: "build.new" },
  { prompt: "Show my projects", types: ["turn.started", "intent.resolved", "plan.ready", "surface.placed", "turn.completed"], capability: "projects.manage" },
  { prompt: "Approve the prod deploy", types: ["turn.started", "intent.resolved", "plan.ready", "a2ui.message", "surface.placed", "turn.completed"], capability: "governance.approvals" },
]

describe("demo fake ↔ live parity", () => {
  it.each(SCRIPT)("$prompt streams the live event shape", async ({ prompt, types, capability }) => {
    const { events } = await turn(prompt)
    expect(events.map((e) => e.type)).toEqual(types)
    const plan = events.find((e) => e.type === "plan.ready")
    if (plan?.type !== "plan.ready") throw new Error("no plan")
    // Live plans a single step and emits no assistant text for capability turns.
    expect(plan.data.plan.steps).toHaveLength(1)
    expect(plan.data.plan.steps[0]!.capability_id ?? undefined).toBe(capability)
    if (capability) expect(placementOf(events)?.capability_id).toBe(capability)
  })

  it("chat without a model fails with llm_unavailable, like live respond_text", async () => {
    const { events } = await turn("Tell me a joke")
    const failed = events.at(-1)!
    expect(failed.type).toBe("turn.failed")
    if (failed.type === "turn.failed") expect(failed.data.error).toEqual({ code: "llm_unavailable", message: LLM_UNAVAILABLE, retryable: false })
    expect(events.some((e) => e.type === "text.delta" || e.type === "text.completed")).toBe(false)
  })

  it("data.analyze without a file asks for one and invents no figures", async () => {
    const { events } = await turn("Chart revenue by region")
    const surface = surfaceOf(events)!
    expect(surface.components.map((c) => c.component).sort()).toEqual(["Callout", "Column"])
    expect(JSON.stringify(surface)).toContain("Attach a CSV or JSON file")
    expect(surface.dataModel ?? {}).toEqual({})
  })

  it("data.analyze analyses an uploaded file, with a second axis for a >20x smaller series", async () => {
    const be = createFakeOsBackend({ storage: null, speed: 0 })
    const file = new File(["month,revenue,deals\nJan,120000,12\nFeb,150000,15\n"], "sales.csv", { type: "text/csv" })
    const att = await be.uploadAttachment(file)
    expect(att.kind).toBe("dataset")
    const { events } = await turn("Analyze this", { be, attachments: [att] })
    const surface = surfaceOf(events)!
    const chart = surface.components.find((c) => c.component === "Chart")!
    expect(chart.series).toEqual([{ key: "revenue", label: "revenue" }, { key: "deals", label: "deals", axis: "right" }])
    expect(surface.components.some((c) => c.component === "DataTable")).toBe(true)
    expect(placementOf(events)?.title).toBe("Analysis of sales.csv")
  })

  it("build.new carries the prompt as a placement param", async () => {
    const { events } = await turn("Build me a site for my bakery")
    expect(placementOf(events)?.params).toEqual({ prompt: "Build me a site for my bakery" })
  })

  describe("actions", () => {
    async function gate() {
      const { be, accepted, events } = await turn("Approve the prod deploy")
      const card = surfaceOf(events)!.components.find((c) => c.component === "ApprovalCard")!
      const event = (k: "approve" | "reject") => (card[k] as { event: { name: string; context: Record<string, unknown> } }).event
      return { be, accepted, surfaceId: surfaceOf(events)!.surfaceId, event, last: events.at(-1)!.seq }
    }

    async function act(g: Awaited<ReturnType<typeof gate>>, which: "approve" | "reject", extra: Record<string, unknown> = {}) {
      const ev = g.event(which)
      const req: UserActionRequest = {
        session_id: g.accepted.session_id,
        turn_id: g.accepted.turn_id,
        action_id: `act_${which}_${Object.keys(extra).length}`,
        a2ui: {
          version: "1.0",
          action: { name: ev.name, surfaceId: g.surfaceId, sourceComponentId: "root", timestamp: "2026-12-01T00:00:00Z", context: { ...ev.context, ...extra } },
        },
      }
      expect(validateContract("UserActionRequest", req).errors).toEqual([])
      const done = collect(g.be, g.accepted.session_id, g.last, (e) => e.type === "action.result")
      await g.be.sendAction(req)
      const events = await done
      await new Promise((r) => setTimeout(r, 0))
      return events
    }

    it("uses live capability action names", async () => {
      const g = await gate()
      for (const k of ["approve", "reject"] as const) {
        expect(g.event(k).name).toBe(`governance.approvals.${k}`)
        expect(resolveActionName(g.event(k).name)).not.toBeNull()
      }
      expect(actionNeedsConfirmation("governance.approvals.reject")).toBe(true)
    })

    it("rejects a confirm-required action without _confirmed (one action.result)", async () => {
      const events = await act(await gate(), "reject")
      expect(events.map((e) => e.type)).toEqual(["action.result"])
      if (events[0]!.type === "action.result") {
        expect(events[0]!.data).toMatchObject({ status: "rejected", message: "This action requires explicit confirmation" })
      }
    })

    it.each(["approve", "reject"] as const)("%s completes with exactly one action.result", async (which) => {
      const events = await act(await gate(), which, which === "reject" ? { _confirmed: true } : {})
      expect(events.map((e) => e.type)).toEqual(["a2ui.message", "action.result"])
      for (const e of events) expect(validateOsEvent(e).errors).toEqual([])
      if (events[1]!.type === "action.result") expect(events[1]!.data.status).toBe("completed")
    })

    it("refuses unknown action names like live (404)", async () => {
      const g = await gate()
      await expect(
        g.be.sendAction({
          session_id: g.accepted.session_id,
          action_id: "act_x",
          a2ui: { version: "1.0", action: { name: "gate.approve", surfaceId: g.surfaceId, sourceComponentId: "root", timestamp: "2026-12-01T00:00:00Z", context: {} } },
        }),
      ).rejects.toMatchObject({ status: 404 })
    })
  })

  it("dedupes a retried client_turn_id like live", async () => {
    const be = createFakeOsBackend({ storage: null, speed: 0 })
    const a = await be.createTurn(null, { client_turn_id: "ct_same", prompt: "Show my projects" })
    const b = await be.createTurn(null, { client_turn_id: "ct_same", prompt: "Show my projects" })
    expect(b).toEqual(a)
  })

  it("restores a capability turn with its placement (as live saves it)", async () => {
    const { be, accepted } = await turn("Build me a site for my bakery")
    const d = await be.getSession(accepted.session_id)
    for (const m of d.messages) expect(validateContract("SessionMessage", m).errors).toEqual([])
    const assistant = d.messages.find((m) => m.role === "assistant")!
    expect(assistant.text).toBeNull()
    expect(assistant.placements?.[0]).toMatchObject({ capability_id: "build.new", params: { prompt: "Build me a site for my bakery" } })
  })
})
