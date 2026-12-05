/**
 * Plain-text rendering of a surface, for the text fallback, transcripts and
 * screen-reader summaries. Walks the component tree from `root` (or every
 * component when there is no root) and extracts readable text only.
 */
import type { A2UIComponent, JsonObject } from "../contracts"
import { expandChildren, resolveDynamic, type BindingContext } from "./binding"
import { ROOT_COMPONENT_ID } from "./surfaceStore"

export const MAX_SURFACE_TEXT = 4000

function str(v: unknown, ctx: BindingContext): string {
  const r = resolveDynamic(v, ctx)
  return typeof r === "string" ? r : typeof r === "number" && Number.isFinite(r) ? String(r) : ""
}

function arr(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((x) => typeof x === "object" && x !== null) as Record<string, unknown>[]) : []
}

export function surfaceToText(components: Record<string, A2UIComponent>, dataModel: JsonObject): string {
  const lines: string[] = []
  const seen = new Set<string>()
  let size = 0
  const push = (line: string) => {
    const l = line.trim()
    if (!l || size > MAX_SURFACE_TEXT) return
    lines.push(l)
    size += l.length + 1
  }

  const visit = (id: string, scope: string | null, depth: number) => {
    const key = `${id}@${scope ?? ""}`
    const node = components[id]
    if (!node || seen.has(key) || depth > 32 || size > MAX_SURFACE_TEXT) return
    seen.add(key)
    const ctx: BindingContext = { dataModel, scope }
    switch (node.component) {
      case "Heading":
      case "Text":
      case "Badge":
        push(str(node.text, ctx))
        break
      case "Callout":
        push([str(node.title, ctx), str(node.text, ctx)].filter(Boolean).join(": "))
        break
      case "Card":
        push(str(node.title, ctx))
        break
      case "KeyValueList": {
        const items = resolveDynamic(node.items, ctx)
        for (const i of arr(items)) push(`${str(i.key, ctx)}: ${str(i.value, ctx)}`)
        break
      }
      case "MetricRow":
        for (const i of arr(node.items)) push(`${String(i.label ?? "")}: ${str(i.value, ctx)}${i.delta ? ` (${str(i.delta, ctx)})` : ""}`)
        break
      case "ProgressBar":
        push(`${str(node.label, ctx)}: ${str(node.value, ctx)} / ${str(node.max, ctx)}`)
        break
      case "LinkList":
        for (const l of arr(node.links)) push(`${String(l.label ?? "")} (${String(l.url ?? "")})`)
        break
      case "DataTable": {
        const rows = resolveDynamic(node.rows, ctx)
        const cols = arr(node.columns)
        push(`Table: ${cols.map((c) => String(c.label ?? "")).join(", ")} (${Array.isArray(rows) ? rows.length : 0} rows)`)
        break
      }
      case "Chart":
        push(`Chart: ${str(node.title, ctx) || String(node.kind ?? "")}`)
        break
      case "Checklist":
        for (const i of arr(node.items)) push(`${i.checked ? "[x]" : "[ ]"} ${String(i.label ?? "")}`)
        break
      case "StatusList":
        for (const i of arr(node.items)) push(`${String(i.title ?? "")}: ${String(i.status ?? "")}`)
        break
      case "Timeline":
        for (const e of arr(node.events)) push(String(e.label ?? ""))
        break
      case "ApprovalCard":
        push(`Approval needed: ${String(node.gateName ?? "")}`)
        break
      case "CostBreakdown":
        push(`Total cost: $${typeof node.total === "number" ? node.total.toFixed(4) : "0"}`)
        break
      case "KeyValueGrid": {
        for (const i of arr(resolveDynamic(node.items, ctx))) push(`${str(i.key, ctx)}: ${str(i.value, ctx)}`)
        break
      }
      case "StatCard":
        push(`${String(node.label ?? "")}: ${str(node.value, ctx)}${node.delta !== undefined ? ` (${str(node.delta, ctx)})` : ""}`)
        break
      case "ProgressRing":
      case "Gauge":
        push(`${str(node.label, ctx)}: ${str(node.value, ctx)}${node.max !== undefined ? ` / ${str(node.max, ctx)}` : ""}`)
        break
      case "Stepper":
        for (const s of arr(node.steps)) push(`${s.status === "complete" ? "[x]" : s.status === "current" ? "[>]" : "[ ]"} ${String(s.label ?? "")}`)
        break
      case "Funnel":
        for (const s of arr(node.stages)) push(`${String(s.label ?? "")}: ${str(s.value, ctx)}`)
        break
      case "Heatmap":
      case "Treemap":
        push(`Chart: ${str(node.title, ctx) || node.component}`)
        break
      case "DiffView":
        push(`Diff: ${typeof node.filePath === "string" ? node.filePath : "text"}`)
        break
      case "Tree":
        for (const n of arr(resolveDynamic(node.nodes, ctx)).slice(0, 100)) {
          push(`${"  ".repeat(typeof n.depth === "number" ? Math.min(12, Math.max(0, n.depth)) : 0)}${String(n.label ?? "")}`)
        }
        break
      case "Calendar":
        for (const e of arr(resolveDynamic(node.events, ctx))) push(`${String(e.date ?? "")}: ${String(e.label ?? "")}`)
        break
      case "AvatarGroup":
        push(arr(node.people).map((p) => String(p.name ?? "")).join(", "))
        break
      case "EmptyState":
        push([str(node.title, ctx), str(node.text, ctx)].filter(Boolean).join(": "))
        break
      case "Kanban":
        for (const c of arr(node.columns)) push(`${String(c.title ?? "")}: ${arr(c.cards).map((k) => String(k.title ?? "")).join(", ")}`)
        break
      case "Button":
        break
      default:
        break
    }
    for (const prop of ["children"]) {
      for (const c of expandChildren(node[prop], ctx)) visit(c.componentId, c.scope || null, depth + 1)
    }
    if (node.component === "Tabs" || node.component === "Accordion") {
      for (const t of arr(node.component === "Tabs" ? node.tabs : node.sections)) {
        push(str(t.title, ctx))
        if (typeof t.child === "string") visit(t.child, scope, depth + 1)
      }
    }
  }

  if (components[ROOT_COMPONENT_ID]) visit(ROOT_COMPONENT_ID, null, 0)
  else for (const id of Object.keys(components)) visit(id, null, 0)
  const text = lines.join("\n")
  return text.length > MAX_SURFACE_TEXT ? text.slice(0, MAX_SURFACE_TEXT - 1) + "…" : text
}
