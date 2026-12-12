/**
 * Deterministic demo planner: maps a prompt to the events WS-C would stream
 * for it (mirrors the owner examples in docs/os/CAPABILITY_MATRIX.md). Every
 * payload is contract-valid (see fakeOsBackend.test.ts). Used only when there
 * is no backend; WS-C's rules planner is the real thing.
 *
 * Parity with the live backend in no-key mode (fakeParity.test.ts): chat fails
 * with `llm_unavailable`, data.analyze only analyses an uploaded file, action
 * names are the live capability actions, confirm-required actions need
 * `_confirmed`, and an action answers with exactly one `action.result`.
 */
import { actionNeedsConfirmation, resolveActionName } from "../../capabilities/catalog"
import {
  A2UI_VERSION,
  FORGE_CATALOG_ID,
  type A2UIComponent,
  type AttachmentRef,
  type IntentKind,
  type OsEventDataMap,
  type OsEventType,
  type PresentationKind,
  type SurfacePlacement,
} from "../../contracts"

export interface FakeEventSpec<T extends OsEventType = OsEventType> {
  type: T
  data: OsEventDataMap[T]
  /** Delay before this event, ms. */
  delay: number
}

interface PlanCtx {
  prompt: string
  attachments: AttachmentRef[]
  turnId: string
  idSeed: string
  /** Text of uploaded dataset attachments, by attachment id (demo: kept in memory). */
  datasets?: Record<string, string>
}

interface Rule {
  test: RegExp
  intent: IntentKind
  capability: string | null
  presentation: PresentationKind
  build: (ctx: PlanCtx) => { text?: string; surface?: { placement: SurfacePlacement; components?: A2UIComponent[]; dataModel?: Record<string, unknown> } }
}

const ev = <T extends OsEventType>(type: T, data: OsEventDataMap[T], delay = 120): FakeEventSpec<T> => ({
  type,
  data,
  delay,
})


const DEMO_GATE = { project_id: "proj_demo", run_id: "run_demo", gate_id: "gate_prod_deploy" }

const DATA_RULE: Rule = {
  test: /\b(chart|revenue|analy[sz]e|dataset|csv|spreadsheet|by region)\b/i,
  intent: "analyze_data",
  capability: "data.analyze",
  presentation: "window",
  build: (ctx) => {
    const att = ctx.attachments.find((a) => a.kind === "dataset")
    const text = att ? ctx.datasets?.[att.id] : undefined
    const parsed = text === undefined ? null : parseDataset(text)
    if (!att || !parsed) {
      // Live (no file): a notice, never invented figures.
      return {
        surface: {
          placement: { surface_id: `srf_analyze_${ctx.idSeed}`, presentation: "window", title: "Analyze data", capability_id: "data.analyze", size_hint: "large", focus: true },
          components: [
            { id: "root", component: "Column", children: ["note"], gap: "sm" },
            {
              id: "note",
              component: "Callout",
              tone: att ? "warning" : "info",
              title: att ? "Couldn't analyze this file" : "Analyze data",
              text: att ? "This file has no rows Forge can read." : "Attach a CSV or JSON file (up to 5 MB) and ask again.",
            },
          ],
        },
      }
    }
    return { surface: analysisSurface(`srf_analyze_${ctx.idSeed}`, att.name, parsed) }
  },
}

const RULES: Rule[] = [
  DATA_RULE,
  {
    test: /\bcompare\b.*\b(model|claude|gpt|gemini|llm)s?\b|\b(model|llm)s? (comparison|compare)\b/i,
    intent: "compare_models",
    capability: "models.compare",
    presentation: "window",
    build: ({ idSeed }) => ({
      surface: {
        placement: {
          surface_id: `srf_cmp_${idSeed}`,
          presentation: "window",
          title: "Compare models for coding",
          capability_id: "models.compare",
          size_hint: "regular",
          focus: true,
        },
        components: [
          { id: "root", component: "Column", children: ["table", "note"], gap: "md" },
          {
            id: "table",
            component: "ComparisonTable",
            subjects: [
              { id: "fast", label: "Fast tier" },
              { id: "balanced", label: "Balanced tier" },
              { id: "best", label: "Best tier" },
            ],
            rows: [
              { label: "Coding benchmark", values: ["71%", "83%", "89%"], better: "higher" },
              { label: "Input $/M tokens", values: [0.8, 3, 15], better: "lower" },
              { label: "Output $/M tokens", values: [4, 15, 75], better: "lower" },
              { label: "Median latency", values: ["0.6 s", "1.4 s", "2.9 s"], better: "lower" },
              { label: "Tool use", values: [true, true, true], better: "none" },
            ],
          },
          { id: "note", component: "Text", text: "Auto routes each turn to the cheapest tier that meets the task.", variant: "muted" },
        ],
      },
    }),
  },
  {
    test: /\b(approve|approval|gate|sign off)\b/i,
    intent: "approve_gate",
    capability: "governance.approvals",
    presentation: "inline",
    build: ({ idSeed }) => ({
      surface: {
        placement: {
          surface_id: `srf_gate_${idSeed}`,
          presentation: "inline",
          title: "Production deploy gate",
          capability_id: "governance.approvals",
          size_hint: "compact",
        },
        components: [
          {
            id: "root",
            component: "ApprovalCard",
            gateId: "gate_prod_deploy",
            gateName: "Deploy storefront v2.4 to production",
            reason: "All 214 checks passed. 3 files changed in checkout since the last release.",
            riskLevel: "medium",
            approve: { event: { name: "governance.approvals.approve", context: DEMO_GATE } },
            reject: { event: { name: "governance.approvals.reject", context: DEMO_GATE } },
          },
        ],
      },
    }),
  },
  {
    test: /\b(run|runs|progress|how'?s|status)\b/i,
    intent: "monitor_run",
    capability: "agents.kernel_run",
    presentation: "panel",
    build: ({ idSeed }) => ({
      surface: {
        placement: {
          surface_id: `srf_run_${idSeed}`,
          presentation: "panel",
          title: "Run 42",
          capability_id: "agents.kernel_run",
          size_hint: "regular",
        },
        components: [
          { id: "root", component: "Column", children: ["progress", "steps"], gap: "md" },
          { id: "progress", component: "ProgressBar", label: "Overall", value: 4, max: 6, tone: "info" },
          {
            id: "steps",
            component: "StatusList",
            items: [
              { title: "Plan the change", status: "completed", owner: "Architect" },
              { title: "Write the checkout tests", status: "completed", owner: "QA" },
              { title: "Implement the payment retry", status: "completed", owner: "Developer" },
              { title: "Review the diff", status: "running", owner: "Reviewer", detail: "2 of 3 files reviewed" },
              { title: "Deploy to staging", status: "pending", owner: "Release" },
              { title: "Production gate", status: "pending", owner: "You" },
            ],
          },
        ],
      },
    }),
  },
  {
    test: /\b(projects?|repos?|repositories)\b/i,
    intent: "manage_projects",
    capability: "projects.manage",
    presentation: "window",
    build: ({ idSeed }) => ({
      surface: {
        placement: {
          surface_id: `cap_projects_${idSeed}`,
          presentation: "window",
          title: "Projects",
          capability_id: "projects.manage",
          size_hint: "large",
          focus: true,
        },
      },
    }),
  },
  {
    test: /\b(command center|fleet|dashboard|agents doing)\b/i,
    intent: "open_capability",
    capability: "fleet.overview",
    presentation: "window",
    build: ({ idSeed }) => ({
      surface: {
        placement: {
          surface_id: `cap_fleet_${idSeed}`,
          presentation: "window",
          title: "Fleet overview",
          capability_id: "fleet.overview",
          size_hint: "large",
          focus: true,
        },
      },
    }),
  },
  {
    test: /\b(build|make|create)\b.*\b(site|website|app|landing page|store)\b/i,
    intent: "build_website",
    capability: "build.new",
    presentation: "window",
    build: ({ idSeed, prompt }) => ({
      surface: {
        placement: {
          surface_id: `cap_build_${idSeed}`,
          presentation: "window",
          title: "New build",
          capability_id: "build.new",
          size_hint: "large",
          focus: true,
          params: { prompt: prompt.slice(0, 2000) },
        },
      },
    }),
  },
  {
    test: /\b(billing|credits|invoice|plan|subscription)\b/i,
    intent: "account",
    capability: "account.billing",
    presentation: "window",
    build: ({ idSeed }) => ({
      surface: {
        placement: {
          surface_id: `cap_billing_${idSeed}`,
          presentation: "window",
          title: "Billing and credits",
          capability_id: "account.billing",
          focus: true,
        },
      },
    }),
  },
  {
    test: /\b(what can you do|capabilit|everything|library)\b/i,
    intent: "open_capability",
    capability: "system.capability_library",
    presentation: "panel",
    build: ({ idSeed }) => ({
      surface: {
        placement: {
          surface_id: `cap_library_${idSeed}`,
          presentation: "panel",
          title: "Capability library",
          capability_id: "system.capability_library",
        },
      },
    }),
  },
]

// --------------------------------------------------------------------------- data.analyze (uploaded file only)

export interface ParsedDataset {
  columns: { key: string; numeric: boolean }[]
  rows: Record<string, string | number>[]
}

const MAX_ROWS = 5000
/** Same rule as the live builder: a series >20x smaller than the largest gets the right axis. */
const AXIS_RATIO = 20

function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') quoted = true
    else if (c === ",") {
      out.push(cur)
      cur = ""
    } else cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

/** CSV (header row) or a JSON array of objects; null when there is nothing to chart. */
export function parseDataset(text: string): ParsedDataset | null {
  let records: Record<string, unknown>[] = []
  const trimmed = text.trim()
  if (trimmed.startsWith("[")) {
    try {
      const doc = JSON.parse(trimmed) as unknown
      if (Array.isArray(doc)) records = doc.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object" && !Array.isArray(r))
    } catch {
      return null
    }
  } else {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim())
    const header = splitCsvLine(lines[0] ?? "").map((h, i) => h || `column_${i + 1}`)
    records = lines.slice(1, MAX_ROWS + 1).map((l) => {
      const cells = splitCsvLine(l)
      return Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ""]))
    })
  }
  records = records.slice(0, MAX_ROWS)
  if (!records.length) return null
  const keys = Object.keys(records[0]!).slice(0, 30)
  const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : null)
  const columns = keys.map((key) => ({ key, numeric: records.every((r) => r[key] === "" || r[key] == null || num(r[key]) !== null) }))
  const rows = records.map((r) =>
    Object.fromEntries(columns.map((c) => [c.key, c.numeric ? (num(r[c.key]) ?? 0) : String(r[c.key] ?? "").slice(0, 200)])),
  )
  return { columns, rows }
}

function analysisSurface(surfaceId: string, name: string, ds: ParsedDataset) {
  const numeric = ds.columns.filter((c) => c.numeric)
  const xCol = ds.columns.find((c) => !c.numeric)
  const series = numeric.filter((c) => c !== xCol).slice(0, 3)
  const x = xCol?.key ?? "row"
  let chart: Record<string, string | number>[]
  if (xCol) {
    const totals = new Map<string, Record<string, string | number>>()
    for (const r of ds.rows) {
      const k = String(r[xCol.key] ?? "")
      if (!k) continue
      const b = totals.get(k) ?? { [xCol.key]: k, ...Object.fromEntries(series.map((s) => [s.key, 0])) }
      for (const s of series) b[s.key] = (b[s.key] as number) + (r[s.key] as number)
      totals.set(k, b)
    }
    chart = [...totals.values()].slice(0, 50)
  } else {
    chart = ds.rows.slice(0, 200).map((r, i) => ({ row: i + 1, ...Object.fromEntries(series.map((s) => [s.key, r[s.key]!])) }))
  }
  const peak = (key: string) => Math.max(0, ...chart.map((r) => Math.abs(Number(r[key]) || 0)))
  const top = Math.max(0, ...series.map((s) => peak(s.key)))
  const chartSeries = series.map((s) =>
    series.length > 1 && peak(s.key) > 0 && peak(s.key) * AXIS_RATIO < top
      ? { key: s.key, label: s.key, axis: "right" as const }
      : { key: s.key, label: s.key },
  )
  const title = `Analysis of ${name}`.slice(0, 200)
  const children = ["title", "summary", ...(series.length ? ["chart"] : []), "table"]
  const components: A2UIComponent[] = [
    { id: "root", component: "Column", children, gap: "md" },
    { id: "title", component: "Heading", text: title, level: 2 },
    { id: "summary", component: "Text", text: `${ds.rows.length} rows × ${ds.columns.length} columns.`, variant: "muted" },
    ...(series.length
      ? [{ id: "chart", component: "Chart", kind: xCol ? "bar" : "line", title: `${series.map((s) => s.key).join(" and ")} by ${x}`.slice(0, 200), data: { "@path": "/chart" }, x, series: chartSeries }]
      : []),
    {
      id: "table",
      component: "DataTable",
      columns: ds.columns.map((c) => ({ key: c.key, label: c.key.slice(0, 80), type: c.numeric ? "number" : "text" })),
      rows: { "@path": "/rows" },
      sortable: true,
      pageSize: 50,
    },
  ]
  return {
    placement: { surface_id: surfaceId, presentation: "window" as const, title, capability_id: "data.analyze", size_hint: "large" as const, focus: true },
    components,
    dataModel: { rows: ds.rows.slice(0, 500), chart },
  }
}

// --------------------------------------------------------------------------- turns

/** Live has no model in no-key mode: free-form chat fails like `respond_text` does there. */
export const LLM_UNAVAILABLE = "No model provider is configured, so I can't answer free-form questions yet."

export function planFakeTurn(
  ctx: PlanCtx & { assistantMessageId: string; userMessageId: string; clientTurnId?: string },
): FakeEventSpec[] {
  const hasDataset = ctx.attachments.some((a) => a.kind === "dataset")
  const rule = RULES.find((r) => r.test.test(ctx.prompt)) ?? (hasDataset ? DATA_RULE : undefined)
  const intent = {
    kind: rule?.intent ?? ("chat" as IntentKind),
    confidence: rule ? 0.86 : 0.95,
    capability_ids: rule?.capability ? [rule.capability] : [],
    entities: {},
    source: "rules" as const,
    rationale: rule ? "Demo rules matched the prompt" : null,
  }
  const built = rule?.build(ctx)
  const surface = built?.surface
  const out: FakeEventSpec[] = [
    ev(
      "turn.started",
      {
        message_id: ctx.userMessageId,
        prompt_preview: ctx.prompt.slice(0, 200),
        ...(ctx.clientTurnId ? { client_turn_id: ctx.clientTurnId } : {}),
      },
      0,
    ),
    ev("intent.resolved", { intent }, 220),
    ev(
      "plan.ready",
      {
        plan: {
          plan_id: `plan_${ctx.idSeed}`,
          intent,
          presentation: surface ? surface.placement.presentation : "text",
          steps: [
            surface
              ? {
                  id: "s1",
                  kind: surface.components ? ("render_surface" as const) : ("open_capability" as const),
                  title: `${surface.components ? "Show" : "Open"} ${surface.placement.title}`.slice(0, 200),
                  capability_id: surface.placement.capability_id ?? null,
                  requires_approval: false,
                }
              : { id: "s1", kind: "respond_text" as const, title: "Answer", capability_id: null, requires_approval: false },
          ],
          model: null,
          fallback: true,
        },
      },
      160,
    ),
  ]
  if (!surface) {
    out.push(ev("turn.failed", { error: { code: "llm_unavailable", message: LLM_UNAVAILABLE, retryable: false } }, 120))
    return out
  }
  if (surface.components) {
    out.push(
      ev(
        "a2ui.message",
        {
          message: {
            version: A2UI_VERSION,
            createSurface: {
              surfaceId: surface.placement.surface_id,
              catalogId: FORGE_CATALOG_ID,
              components: surface.components,
              dataModel: surface.dataModel ?? {},
            },
          },
        },
        140,
      ),
    )
  }
  out.push(ev("surface.placed", { placement: surface.placement }, 60))
  out.push(ev("turn.completed", { status: "completed", usage: { input_tokens: 0, output_tokens: 0, cost_usd: 0 } }, 60))
  return out
}

// --------------------------------------------------------------------------- actions

export class UnknownActionError extends Error {
  status = 404
  constructor() {
    super("Unknown action")
  }
}

/**
 * Events answering a user action on a generated surface, like live
 * `POST /actions`: unknown names are a 404; confirm-required actions without
 * `_confirmed` are rejected; otherwise surface updates, then ONE action.result.
 */
export function planFakeAction(
  name: string,
  surfaceId: string,
  actionId: string,
  context: Record<string, unknown> = {},
): FakeEventSpec[] {
  if (!resolveActionName(name)) throw new UnknownActionError()
  const result = (status: "completed" | "rejected", message: string | null, delay = 200) =>
    ev("action.result", { action_id: actionId, status, message }, delay)
  if (actionNeedsConfirmation(name) && context._confirmed !== true) {
    return [result("rejected", "This action requires explicit confirmation")]
  }
  const approved = name === "governance.approvals.approve"
  if (!approved && name !== "governance.approvals.reject") return [result("rejected", "Not available in the demo.")]
  return [
    ev(
      "a2ui.message",
      {
        message: {
          version: A2UI_VERSION,
          updateComponents: {
            surfaceId,
            components: [
              {
                id: "root",
                component: "Callout",
                tone: approved ? "success" : "warning",
                title: approved ? "Deploy approved" : "Deploy rejected",
                text: approved
                  ? "Storefront v2.4 is rolling out to production."
                  : "The release is on hold. The team has been told why.",
              },
            ],
          },
        },
      },
      350,
    ),
    result("completed", approved ? "Gate approved." : "Gate rejected.", 50),
  ]
}
