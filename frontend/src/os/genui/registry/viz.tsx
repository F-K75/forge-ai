/**
 * Visualisation components: Heatmap, Treemap, Funnel, DiffView. Pure layout
 * (tables, positioned boxes, plain-text diff), no chart library and no HTML:
 * every label and line is a React text node.
 */
import clsx from "clsx"
import type { CoreComponentProps } from "./types"
import { CARD, FOCUS, SECTION_LABEL } from "./styles"
import { formatNumber } from "./format"
import { objects, txt } from "./helpers"

// --------------------------------------------------------------------------- Heatmap

const HEAT: Record<string, string> = {
  accent: "bg-accent",
  info: "bg-info",
  success: "bg-ok",
  warning: "bg-warn",
  error: "bg-error",
}

export function Heatmap({ node, ctx }: CoreComponentProps) {
  const rows = (Array.isArray(node.rows) ? node.rows : []).map((r) => txt(r, 80)).slice(0, 50)
  const cols = (Array.isArray(node.columns) ? node.columns : []).map((c) => txt(c, 40)).slice(0, 50)
  const matrix = ctx.list(node.values).slice(0, 50)
  const cell = (r: number, c: number): number | null => {
    const row = matrix[r]
    const v = Array.isArray(row) ? row[c] : null
    return typeof v === "number" && Number.isFinite(v) ? v : null
  }
  const nums: number[] = []
  rows.forEach((_, r) => cols.forEach((_, c) => {
    const v = cell(r, c)
    if (v !== null) nums.push(v)
  }))
  const min = nums.length ? Math.min(...nums) : 0
  const max = nums.length ? Math.max(...nums) : 0
  const span = max - min || 1
  const fill = HEAT[String(node.tone)] ?? HEAT.accent
  const fmt = (v: number) => (node.format === "percent" ? `${formatNumber(v)}%` : formatNumber(v))
  const title = node.title === undefined ? "" : ctx.str(node.title)
  return (
    <div className={clsx("min-w-0 overflow-x-auto", FOCUS)} tabIndex={0} role="region" aria-label={title || "Heatmap"} data-a2ui="Heatmap">
      <table className="border-separate border-spacing-0.5 text-xs">
        {title && <caption className={clsx(SECTION_LABEL, "pb-2 text-left")}>{title}</caption>}
        <thead>
          <tr>
            <td />
            {cols.map((c, i) => (
              <th key={i} scope="col" className="px-1 pb-1 font-medium text-faint">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri}>
              <th scope="row" className="pr-2 text-right font-medium text-muted">
                {r}
              </th>
              {cols.map((_, ci) => {
                const v = cell(ri, ci)
                return (
                  <td key={ci} className="relative h-8 min-w-10 overflow-hidden rounded-sm bg-ink/[0.03] text-center tabular-nums text-ink">
                    {v !== null && (
                      <span
                        aria-hidden="true"
                        className={clsx("absolute inset-0", fill)}
                        // Capped so ink text keeps >= 4.5:1 on the hottest cell in every theme (WCAG 1.4.3).
                        style={{ opacity: 0.1 + ((v - min) / span) * 0.45 }}
                      />
                    )}
                    <span className="relative px-1">{v === null ? "—" : fmt(v)}</span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// --------------------------------------------------------------------------- Treemap

interface Rect {
  index: number
  x: number
  y: number
  w: number
  h: number
}

/** Binary-split treemap layout in a 100x100 box (items sorted by value, descending). */
function treemapLayout(values: number[]): Rect[] {
  const items = values.map((v, index) => ({ index, v: Math.max(0, v) })).filter((i) => i.v > 0)
  items.sort((a, b) => b.v - a.v)
  const out: Rect[] = []
  const split = (list: typeof items, x: number, y: number, w: number, h: number) => {
    if (!list.length) return
    if (list.length === 1) {
      out.push({ index: list[0].index, x, y, w, h })
      return
    }
    const total = list.reduce((s, i) => s + i.v, 0)
    let acc = 0
    let cut = 1
    for (let k = 0; k < list.length - 1; k++) {
      acc += list[k].v
      cut = k + 1
      if (acc >= total / 2) break
    }
    const a = list.slice(0, cut)
    const frac = a.reduce((s, i) => s + i.v, 0) / total
    if (w >= h) {
      split(a, x, y, w * frac, h)
      split(list.slice(cut), x + w * frac, y, w * (1 - frac), h)
    } else {
      split(a, x, y, w, h * frac)
      split(list.slice(cut), x, y + h * frac, w, h * (1 - frac))
    }
  }
  split(items, 0, 0, 100, 100)
  return out
}

// Tints, not saturated fills: ink text stays >= 4.5:1 on every tile in dark, light and high contrast (WCAG 1.4.3).
const TILE = ["bg-accent/30", "bg-info/30", "bg-ok/30", "bg-warn/30", "bg-error/25", "bg-accent/15", "bg-info/15", "bg-ok/15"]

export function Treemap({ node, ctx }: CoreComponentProps) {
  const data = objects(ctx, node.data, 200)
    .map((d) => ({ label: txt(d.label, 80), value: typeof d.value === "number" && Number.isFinite(d.value) ? d.value : 0 }))
    .filter((d) => d.label)
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0)
  const rects = treemapLayout(data.map((d) => d.value))
  const title = node.title === undefined ? "" : ctx.str(node.title)
  return (
    <div className="flex min-w-0 flex-col gap-2" data-a2ui="Treemap">
      {title && <p className={SECTION_LABEL}>{title}</p>}
      <ul className="relative h-64 w-full overflow-hidden rounded-lg" aria-label={title || "Treemap"}>
        {rects.map((r, i) => {
          const d = data[r.index]
          const pct = total ? Math.round((d.value / total) * 1000) / 10 : 0
          return (
            <li
              key={r.index}
              title={`${d.label}: ${formatNumber(d.value)} (${pct}%)`}
              className={clsx("absolute overflow-hidden border border-panel p-1.5 text-xs text-ink", TILE[i % TILE.length])}
              style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` }}
            >
              <span className="block truncate font-medium">{d.label}</span>
              <span className="block truncate tabular-nums text-ink">
                {formatNumber(d.value)} <span className="sr-only">({pct}%)</span>
              </span>
            </li>
          )
        })}
      </ul>
      {!rects.length && <p className="text-caption text-muted">No data.</p>}
    </div>
  )
}

// --------------------------------------------------------------------------- Funnel

export function Funnel({ node, ctx }: CoreComponentProps) {
  const stages = (Array.isArray(node.stages) ? node.stages : []) as Record<string, unknown>[]
  const values = stages.map((s) => Math.max(0, ctx.num(s.value) ?? 0))
  const top = Math.max(...values, 0) || 1
  const title = node.title === undefined ? "" : ctx.str(node.title)
  return (
    <div className="flex min-w-0 flex-col gap-2" data-a2ui="Funnel">
      {title && <p className={SECTION_LABEL}>{title}</p>}
      <ol className="flex flex-col gap-1.5">
        {stages.map((s, i) => {
          const v = values[i]
          const prev = i > 0 ? values[i - 1] : null
          const conv = prev ? Math.round((v / prev) * 1000) / 10 : null
          return (
            <li key={i} className="flex items-center gap-3">
              <span className="w-28 shrink-0 truncate text-caption text-muted">{txt(s.label, 80)}</span>
              <div className="relative h-7 flex-1">
                <div
                  className="mx-auto h-full rounded-md bg-accent/70"
                  style={{ width: `${Math.max(2, (v / top) * 100)}%` }}
                  aria-hidden="true"
                />
              </div>
              <span className="w-28 shrink-0 text-right font-mono text-xs tabular-nums text-ink">
                {formatNumber(v)}
                {conv !== null && <span className="ml-1 text-muted">({conv}%)</span>}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// --------------------------------------------------------------------------- DiffView

type DiffOp = { op: " " | "+" | "-"; text: string }
const MAX_DIFF_LINES = 2000
const MAX_LCS_CELLS = 1_000_000

/** Line diff (LCS on the changed middle; common prefix/suffix trimmed first). */
function diffLines(before: string, after: string): DiffOp[] {
  const a = before.split("\n").slice(0, MAX_DIFF_LINES)
  const b = after.split("\n").slice(0, MAX_DIFF_LINES)
  let pre = 0
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++
  const am = a.slice(pre, a.length - suf)
  const bm = b.slice(pre, b.length - suf)
  const mid: DiffOp[] = []
  if (am.length * bm.length > MAX_LCS_CELLS) {
    am.forEach((text) => mid.push({ op: "-", text }))
    bm.forEach((text) => mid.push({ op: "+", text }))
  } else {
    const n = am.length
    const m = bm.length
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = am[i] === bm[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (am[i] === bm[j]) {
        mid.push({ op: " ", text: am[i] })
        i++
        j++
      } else if (dp[i + 1][j] >= dp[i][j + 1]) mid.push({ op: "-", text: am[i++] })
      else mid.push({ op: "+", text: bm[j++] })
    }
    while (i < n) mid.push({ op: "-", text: am[i++] })
    while (j < m) mid.push({ op: "+", text: bm[j++] })
  }
  return [
    ...a.slice(0, pre).map((text): DiffOp => ({ op: " ", text })),
    ...mid,
    ...a.slice(a.length - suf).map((text): DiffOp => ({ op: " ", text })),
  ]
}

type Row = DiffOp | { op: "gap"; count: number }

/** Collapse unchanged runs to `context` lines around each change. */
function collapse(ops: DiffOp[], context: number): Row[] {
  const keep = ops.map(() => false)
  ops.forEach((o, i) => {
    if (o.op === " ") return
    for (let k = Math.max(0, i - context); k <= Math.min(ops.length - 1, i + context); k++) keep[k] = true
  })
  const rows: Row[] = []
  let gap = 0
  ops.forEach((o, i) => {
    if (keep[i]) {
      if (gap) rows.push({ op: "gap", count: gap })
      gap = 0
      rows.push(o)
    } else gap++
  })
  if (gap) rows.push({ op: "gap", count: gap })
  return rows
}

export function DiffView({ node, ctx }: CoreComponentProps) {
  const ops = diffLines(ctx.str(node.before), ctx.str(node.after))
  const context = typeof node.context === "number" ? Math.min(20, Math.max(0, Math.round(node.context))) : 3
  const rows = collapse(ops, context)
  const added = ops.filter((o) => o.op === "+").length
  const removed = ops.filter((o) => o.op === "-").length
  const filePath = txt(node.filePath, 300)
  return (
    <div className={clsx(CARD, "min-w-0 overflow-hidden")} data-a2ui="DiffView">
      <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
        <span className="min-w-0 truncate font-mono text-xs text-muted">{filePath || "Changes"}</span>
        <span className="shrink-0 font-mono text-xs tabular-nums">
          <span className="text-ok">+{added}</span> <span className="text-error">−{removed}</span>
          <span className="sr-only">
            {" "}
            ({added} lines added, {removed} removed)
          </span>
        </span>
      </div>
      <pre className="max-h-96 overflow-auto py-1 font-mono text-xs leading-5" tabIndex={0} aria-label={`Diff of ${filePath || "text"}`}>
        {rows.length === 0 || (added === 0 && removed === 0) ? (
          <span className="block px-3 text-muted">No changes.</span>
        ) : (
          rows.map((r, i) =>
            r.op === "gap" ? (
              <span key={i} className="block bg-ink/[0.03] px-3 text-faint">
                ⋯ {r.count} unchanged line{r.count > 1 ? "s" : ""}
              </span>
            ) : (
              <span
                key={i}
                className={clsx(
                  "block whitespace-pre-wrap break-all px-3",
                  r.op === "+" && "bg-ok/10 text-ok",
                  r.op === "-" && "bg-error/10 text-error",
                  r.op === " " && "text-ink"
                )}
              >
                {r.op === " " ? " " : r.op} {r.text}
              </span>
            )
          )
        )}
      </pre>
    </div>
  )
}
