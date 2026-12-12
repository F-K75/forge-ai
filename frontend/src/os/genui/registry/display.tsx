/**
 * Display components: Accordion, Stepper, KeyValueGrid, StatCard,
 * ProgressRing, Gauge, AvatarGroup, EmptyState, Kanban, Tree, Calendar.
 * Everything is rendered as React text nodes; bound lists are re-checked at
 * render time (the catalog only validates literal props).
 */
import { useId, useState } from "react"
import clsx from "clsx"
import {
  AlertTriangle,
  BarChart3,
  Check,
  ChevronRight,
  FileText,
  Folder,
  Inbox,
  Minus,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
  type LucideIcon,
} from "lucide-react"
import { Badge as UiBadge } from "../../../components/ui/Badge"
import { Button as UiButton } from "../../../components/ui/Button"
import { useSectionHeadingTag } from "../headingLevel"
import type { CoreComponentProps } from "./types"
import { CARD, FOCUS, LABEL, SECTION_LABEL, TONE_TEXT, type Tone } from "./styles"
import { formatNumber } from "./format"
import { badgeTone, objects, toneOf, txt, type Obj } from "./helpers"


const STROKE: Record<Tone, string> = { info: "text-info", success: "text-ok", warning: "text-warn", error: "text-error" }

// --------------------------------------------------------------------------- Accordion

interface SectionSpec {
  title: unknown
  child: unknown
  open?: unknown
}

export function Accordion({ node, ctx }: CoreComponentProps) {
  const sections = (Array.isArray(node.sections) ? node.sections : []) as SectionSpec[]
  const [open, setOpen] = useState<boolean[]>(() => sections.map((s) => s.open === true))
  const baseId = useId()
  const SectionTag = useSectionHeadingTag()
  return (
    <div className={clsx(CARD, "divide-y divide-border")} data-a2ui="Accordion">
      {sections.map((s, i) => {
        const isOpen = open[i] ?? false
        return (
          <div key={i}>
            <SectionTag className="m-0">
              <button
                type="button"
                id={`${baseId}-h-${i}`}
                aria-expanded={isOpen}
                aria-controls={`${baseId}-p-${i}`}
                onClick={() => setOpen((o) => sections.map((_, j) => (j === i ? !isOpen : (o[j] ?? false))))}
                className={clsx("flex w-full items-center gap-2 px-4 py-3 text-left text-body font-medium text-ink", FOCUS)}
              >
                <ChevronRight
                  aria-hidden="true"
                  className={clsx("h-4 w-4 shrink-0 text-muted transition-transform", isOpen && "rotate-90")}
                />
                {ctx.str(s.title, `Section ${i + 1}`)}
              </button>
            </SectionTag>
            <div
              id={`${baseId}-p-${i}`}
              role="region"
              aria-labelledby={`${baseId}-h-${i}`}
              hidden={!isOpen}
              className="px-4 pb-4"
            >
              {isOpen ? ctx.child(s.child) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// --------------------------------------------------------------------------- Stepper

const STEP_LABEL: Record<string, string> = {
  pending: "Not started",
  current: "Current step",
  complete: "Completed",
  error: "Failed",
  skipped: "Skipped",
}

export function Stepper({ node }: CoreComponentProps) {
  const steps = (Array.isArray(node.steps) ? node.steps : []) as Obj[]
  const vertical = node.orientation === "vertical"
  return (
    <ol
      className={clsx("flex gap-3", vertical ? "flex-col" : "flex-row flex-wrap items-start")}
      data-a2ui="Stepper"
    >
      {steps.map((s, i) => {
        const status = typeof s.status === "string" && s.status in STEP_LABEL ? s.status : "pending"
        const description = txt(s.description)
        return (
          <li
            key={i}
            aria-current={status === "current" ? "step" : undefined}
            className={clsx("flex min-w-0 gap-2", !vertical && "flex-1 basis-32")}
          >
            <span
              aria-hidden="true"
              className={clsx(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums",
                status === "complete" && "border-transparent bg-ok/20 text-ok",
                status === "current" && "border-accent bg-accent/15 text-accent",
                status === "error" && "border-transparent bg-error/20 text-error",
                (status === "pending" || status === "skipped") && "border-border text-muted"
              )}
            >
              {status === "complete" ? <Check className="h-3.5 w-3.5" /> : status === "error" ? <X className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <div className="min-w-0">
              <p className={clsx("text-body", status === "skipped" ? "text-muted line-through" : "text-ink", status === "current" && "font-medium")}>
                {txt(s.label, 120)}
              </p>
              <p className="sr-only">{STEP_LABEL[status]}</p>
              {description && <p className="text-caption text-muted">{description}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

// --------------------------------------------------------------------------- KeyValueGrid

const GRID_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
}

export function KeyValueGrid({ node, ctx }: CoreComponentProps) {
  const items = objects(ctx, node.items, 60)
  const cols = typeof node.columns === "number" ? Math.min(4, Math.max(1, Math.round(node.columns))) : 2
  return (
    <dl className={clsx("grid gap-3", GRID_COLS[cols])} data-a2ui="KeyValueGrid">
      {items.map((it, i) => {
        const hint = txt(it.hint, 200)
        return (
          <div key={i} className="min-w-0 rounded-lg border border-border bg-panel-alt px-3 py-2">
            <dt className={LABEL}>{txt(it.key, 200)}</dt>
            <dd className="break-words text-body text-ink">{ctx.str(it.value, "—") || "—"}</dd>
            {hint && <dd className="text-xs text-faint">{hint}</dd>}
          </div>
        )
      })}
    </dl>
  )
}

// --------------------------------------------------------------------------- StatCard

function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(28 - ((v - min) / span) * 26).toFixed(2)}`)
  return (
    <svg
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      role="img"
      aria-label={`${label} trend: ${values.length} points, low ${formatNumber(min)}, high ${formatNumber(max)}, latest ${formatNumber(values[values.length - 1])}`}
      className="h-8 w-full text-accent"
    >
      <polyline points={pts.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function StatCard({ node, ctx }: CoreComponentProps) {
  const label = txt(node.label, 80)
  const delta = node.delta === undefined ? "" : ctx.str(node.delta)
  const trend = node.trend === "up" || node.trend === "down" ? node.trend : "flat"
  const sentiment = node.sentiment === "positive" || node.sentiment === "negative" ? node.sentiment : "neutral"
  const TrendIcon = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus
  const spark = ctx
    .list(node.sparkline)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    .slice(-120)
  const caption = node.caption === undefined ? "" : ctx.str(node.caption)
  return (
    <div className={clsx(CARD, "flex min-w-0 flex-col gap-1 p-4")} data-a2ui="StatCard">
      <p className={LABEL}>{label}</p>
      <p className="text-headline tabular-nums text-ink">{ctx.str(node.value, "—")}</p>
      {delta && (
        <p
          className={clsx(
            "inline-flex items-center gap-1 text-caption tabular-nums",
            sentiment === "positive" ? "text-ok" : sentiment === "negative" ? "text-error" : "text-muted"
          )}
        >
          <TrendIcon aria-hidden="true" className="h-3.5 w-3.5" />
          <span className="sr-only">{trend === "up" ? "Up" : trend === "down" ? "Down" : "Unchanged"}</span>
          {delta}
        </p>
      )}
      <Sparkline values={spark} label={label} />
      {caption && <p className="text-xs text-faint">{caption}</p>}
    </div>
  )
}

// --------------------------------------------------------------------------- ProgressRing

const RING_SIZE: Record<string, string> = { sm: "h-12 w-12", md: "h-20 w-20", lg: "h-28 w-28" }

export function ProgressRing({ node, ctx }: CoreComponentProps) {
  const label = ctx.str(node.label)
  const max = Math.max(0, ctx.num(node.max) ?? 100) || 100
  const value = Math.min(max, Math.max(0, ctx.num(node.value) ?? 0))
  const pct = Math.round((value / max) * 100)
  const tone = toneOf(node.tone)
  const size = typeof node.size === "string" && node.size in RING_SIZE ? node.size : "md"
  return (
    <div className="flex items-center gap-3" data-a2ui="ProgressRing">
      <div
        role="progressbar"
        aria-label={label || "Progress"}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        className={clsx("relative shrink-0", RING_SIZE[size])}
      >
        <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="18" cy="18" r="15.9155" fill="none" strokeWidth="3" className="stroke-ink/[0.08]" />
          <circle
            cx="18"
            cy="18"
            r="15.9155"
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            stroke="currentColor"
            strokeDasharray={`${pct} 100`}
            className={STROKE[tone]}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-mono text-xs tabular-nums text-ink">{pct}%</span>
      </div>
      {label && <span className="text-body text-ink">{label}</span>}
    </div>
  )
}

// --------------------------------------------------------------------------- Gauge

function gaugeTone(value: number, warning: number | null, critical: number | null, higherIsWorse: boolean): Tone {
  const past = (t: number | null) => t !== null && (higherIsWorse ? value >= t : value <= t)
  if (past(critical)) return "error"
  if (past(warning)) return "warning"
  return warning === null && critical === null ? "info" : "success"
}

export function Gauge({ node, ctx }: CoreComponentProps) {
  const label = ctx.str(node.label)
  const min = typeof node.min === "number" ? node.min : 0
  const max = typeof node.max === "number" && node.max > min ? node.max : min + 100
  const raw = ctx.num(node.value) ?? min
  const value = Math.min(max, Math.max(min, raw))
  const frac = (value - min) / (max - min)
  const unit = txt(node.unit, 16)
  const n = (v: unknown) => (typeof v === "number" ? v : null)
  const tone = gaugeTone(value, n(node.warning), n(node.critical), node.higherIsWorse !== false)
  const shown = `${formatNumber(raw)}${unit ? ` ${unit}` : ""}`
  return (
    <div className="flex flex-col items-center gap-1" data-a2ui="Gauge">
      <div
        role="meter"
        aria-label={label || "Gauge"}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={shown}
        className="relative w-40"
      >
        <svg viewBox="0 0 100 56" className="w-full" aria-hidden="true">
          <path d="M 8 50 A 42 42 0 0 1 92 50" fill="none" strokeWidth="8" strokeLinecap="round" className="stroke-ink/[0.08]" />
          <path
            d="M 8 50 A 42 42 0 0 1 92 50"
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            stroke="currentColor"
            pathLength={100}
            strokeDasharray={`${(frac * 100).toFixed(2)} 100`}
            className={STROKE[tone]}
          />
        </svg>
        <span className={clsx("absolute inset-x-0 bottom-0 text-center font-mono text-body tabular-nums", TONE_TEXT[tone])}>
          {shown}
        </span>
      </div>
      {label && <span className={LABEL}>{label}</span>}
    </div>
  )
}

// --------------------------------------------------------------------------- AvatarGroup

const PRESENCE: Record<string, string> = { online: "bg-ok", busy: "bg-error", away: "bg-warn", offline: "bg-faint" }

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts
  return letters.map((p) => Array.from(p)[0] ?? "").join("").toUpperCase() || "?"
}

export function AvatarGroup({ node }: CoreComponentProps) {
  const people = (Array.isArray(node.people) ? node.people : []) as Obj[]
  const max = typeof node.max === "number" ? Math.min(20, Math.max(1, Math.round(node.max))) : 5
  const shown = people.slice(0, max)
  const rest = people.length - shown.length
  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label={`${people.length} people`} data-a2ui="AvatarGroup">
      {shown.map((p, i) => {
        const name = txt(p.name, 80)
        const role = txt(p.role, 80)
        const status = typeof p.status === "string" && p.status in PRESENCE ? p.status : null
        const full = [name, role, status].filter(Boolean).join(", ")
        return (
          <li key={i} title={full} className="relative">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-panel-alt text-xs font-medium text-ink"
            >
              {initials(name)}
            </span>
            {status && (
              <span aria-hidden="true" className={clsx("absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-panel", PRESENCE[status])} />
            )}
            <span className="sr-only">{full}</span>
          </li>
        )
      })}
      {rest > 0 && (
        <li className="flex h-8 min-w-8 items-center justify-center rounded-full bg-ink/[0.06] px-2 text-xs text-muted">
          +{rest}
          <span className="sr-only"> more</span>
        </li>
      )}
    </ul>
  )
}

// --------------------------------------------------------------------------- EmptyState

const EMPTY_ICON: Record<string, LucideIcon> = {
  inbox: Inbox,
  search: Search,
  chart: BarChart3,
  file: FileText,
  alert: AlertTriangle,
  sparkles: Sparkles,
}

export function EmptyState({ node, ctx }: CoreComponentProps) {
  const Icon = EMPTY_ICON[String(node.icon)] ?? Inbox
  const text = node.text === undefined ? "" : ctx.str(node.text)
  const actionLabel = typeof node.actionLabel === "string" ? node.actionLabel : "Continue"
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-8 text-center" data-a2ui="EmptyState">
      <Icon aria-hidden="true" className="h-8 w-8 text-faint" />
      <p className="text-body font-medium text-ink">{ctx.str(node.title)}</p>
      {text && <p className="max-w-prose text-caption text-muted">{text}</p>}
      {node.action !== undefined && (
        <UiButton
          variant="secondary"
          size="sm"
          className="mt-2"
          loading={ctx.pending}
          onClick={() => ctx.dispatch(node.action, undefined, { label: actionLabel })}
        >
          {actionLabel}
        </UiButton>
      )}
      {ctx.actionError && (
        <p role="alert" className="text-xs text-error">
          {ctx.actionError}
        </p>
      )}
    </div>
  )
}

// --------------------------------------------------------------------------- Kanban

export function Kanban({ node }: CoreComponentProps) {
  const columns = (Array.isArray(node.columns) ? node.columns : []) as Obj[]
  return (
    <div className={clsx("flex gap-3 overflow-x-auto pb-1", FOCUS)} tabIndex={0} role="region" aria-label="Board" data-a2ui="Kanban">
      {columns.map((col, i) => {
        const cards = (Array.isArray(col.cards) ? col.cards : []) as Obj[]
        const title = txt(col.title, 60)
        return (
          <div key={i} role="group" aria-label={title} className="flex w-60 shrink-0 flex-col gap-2 rounded-xl bg-ink/[0.03] p-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <p className={SECTION_LABEL}>{title}</p>
              <UiBadge variant={badgeTone(col.tone)}>{cards.length}</UiBadge>
            </div>
            <ul className="flex flex-col gap-2">
              {cards.map((card, j) => {
                const subtitle = txt(card.subtitle, 200)
                const badge = txt(card.badge, 40)
                return (
                  <li key={j} className={clsx(CARD, "flex flex-col gap-1 p-3")}>
                    <p className="break-words text-body text-ink">{txt(card.title, 200)}</p>
                    {subtitle && <p className="break-words text-caption text-muted">{subtitle}</p>}
                    {badge && (
                      <UiBadge variant={badgeTone(card.tone)} className="w-fit">
                        {badge}
                      </UiBadge>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

// --------------------------------------------------------------------------- Tree

interface TreeNode {
  label: string
  kind: string
  badge: string
  children: TreeNode[]
}

/** Flat depth-indented list → nested nodes (a depth jump of more than one is clamped). */
function buildTree(flat: Obj[]): TreeNode[] {
  const roots: TreeNode[] = []
  const stack: TreeNode[] = []
  for (const n of flat) {
    const label = txt(n.label, 200)
    if (!label) continue
    const want = typeof n.depth === "number" && Number.isFinite(n.depth) ? Math.max(0, Math.floor(n.depth)) : 0
    const depth = Math.min(want, stack.length)
    const node: TreeNode = { label, kind: txt(n.kind, 10), badge: txt(n.badge, 40), children: [] }
    stack.length = depth
    if (depth === 0) roots.push(node)
    else stack[depth - 1].children.push(node)
    stack.push(node)
  }
  return roots
}

function TreeBranch({ nodes, level }: { nodes: TreeNode[]; level: number }) {
  return (
    <ul className={clsx("flex flex-col", level > 0 && "ml-4 border-l border-border pl-2")}>
      {nodes.map((n, i) => (
        <TreeItem key={i} node={n} level={level} />
      ))}
    </ul>
  )
}

function TreeItem({ node, level }: { node: TreeNode; level: number }) {
  const [open, setOpen] = useState(level < 2)
  const hasKids = node.children.length > 0
  const Icon = node.kind === "folder" || (hasKids && node.kind !== "file" && node.kind !== "item") ? Folder : FileText
  const body = (
    <>
      <Icon aria-hidden="true" className={clsx("h-3.5 w-3.5 shrink-0", Icon === Folder ? "text-accent" : "text-faint")} />
      <span className="min-w-0 truncate">{node.label}</span>
      {node.badge && <UiBadge variant="default">{node.badge}</UiBadge>}
    </>
  )
  return (
    <li>
      {hasKids ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={clsx("flex w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-caption text-ink hover:bg-ink/[0.04]", FOCUS)}
        >
          <ChevronRight aria-hidden="true" className={clsx("h-3 w-3 shrink-0 text-muted transition-transform", open && "rotate-90")} />
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-1.5 px-1 py-0.5 pl-[22px] text-caption text-ink">{body}</div>
      )}
      {hasKids && open && <TreeBranch nodes={node.children} level={level + 1} />}
    </li>
  )
}

export function Tree({ node, ctx }: CoreComponentProps) {
  const flat = objects(ctx, node.nodes, 500)
  const roots = buildTree(flat)
  const title = node.title === undefined ? "" : ctx.str(node.title)
  return (
    <div className="flex min-w-0 flex-col gap-1 font-mono" data-a2ui="Tree">
      {title && <p className={clsx(SECTION_LABEL, "font-sans")}>{title}</p>}
      {roots.length ? <TreeBranch nodes={roots} level={0} /> : <p className="text-caption text-muted">Nothing to show.</p>}
    </div>
  )
}

// --------------------------------------------------------------------------- Calendar

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const DOT: Record<string, string> = {
  neutral: "bg-faint",
  accent: "bg-accent",
  info: "bg-info",
  success: "bg-ok",
  warning: "bg-warn",
  error: "bg-error",
}
const pad = (n: number) => String(n).padStart(2, "0")

/** Weeks of a YYYY-MM month (UTC, Sunday first); `null` pads the first and last week. */
function monthGrid(month: string): { year: number; month: number; weeks: (number | null)[][] } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
  if (!m) return null
  const year = Number(m[1])
  const mon = Number(m[2])
  const first = new Date(Date.UTC(year, mon - 1, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  const weeks: (number | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return { year, month: mon, weeks }
}

export function Calendar({ node, ctx }: CoreComponentProps) {
  const grid = monthGrid(typeof node.month === "string" ? node.month : "")
  const events = objects(ctx, node.events, 200)
  const selectable = node.value !== undefined
  const selectedRaw = selectable ? ctx.read(node.value) : null
  const selected = typeof selectedRaw === "string" ? selectedRaw : ""
  if (!grid) return <p className="text-caption text-muted" data-a2ui="Calendar">Invalid month.</p>
  const title = new Date(Date.UTC(grid.year, grid.month - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
  const byDay = new Map<string, Obj[]>()
  for (const e of events) {
    if (typeof e.date !== "string") continue
    const list = byDay.get(e.date) ?? []
    list.push(e)
    byDay.set(e.date, list)
  }
  const focusDay = selected.startsWith(`${grid.year}-${pad(grid.month)}-`) ? Number(selected.slice(8)) : 1
  const onGridKey = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const cur = (e.target as HTMLElement).closest<HTMLElement>("button[data-day]")
    if (!cur) return
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    const day = Number(cur.dataset.day)
    const next =
      step !== undefined ? day + step : e.key === "Home" ? day - new Date(Date.UTC(grid.year, grid.month - 1, day)).getUTCDay() : e.key === "End" ? day + 6 - new Date(Date.UTC(grid.year, grid.month - 1, day)).getUTCDay() : null
    if (next === null) return
    const target = e.currentTarget.querySelector<HTMLElement>(`button[data-day="${next}"]`)
    e.preventDefault()
    target?.focus()
  }
  return (
    // Arrow keys are delegated from the day buttons inside (roving focus); the table itself is not interactive.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <table className="w-full table-fixed border-collapse text-caption" data-a2ui="Calendar" onKeyDown={selectable ? onGridKey : undefined}>
      <caption className="pb-2 text-left text-body font-medium text-ink">{title}</caption>
      <thead>
        <tr>
          {WEEKDAYS.map((d) => (
            <th key={d} scope="col" className="pb-1 text-xs font-medium text-faint">
              {d}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grid.weeks.map((week, w) => (
          <tr key={w}>
            {week.map((day, d) => {
              if (day === null) return <td key={d} className="h-16 border border-border/50" />
              const date = `${grid.year}-${pad(grid.month)}-${pad(day)}`
              const dayEvents = byDay.get(date) ?? []
              const isSel = selected === date
              const dayLabel = (
                <span className={clsx("text-xs tabular-nums", isSel ? "font-medium text-accent" : "text-muted")}>{day}</span>
              )
              return (
                <td key={d} className={clsx("h-16 border border-border/50 p-1 align-top", isSel && "bg-accent/10")}>
                  {selectable ? (
                    <button
                      type="button"
                      data-day={day}
                      tabIndex={day === focusDay ? 0 : -1}
                      aria-pressed={isSel}
                      aria-label={`${new Date(Date.UTC(grid.year, grid.month - 1, day)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length > 1 ? "s" : ""}` : ""}`}
                      onClick={() => ctx.write(node.value, date)}
                      className={clsx("rounded-sm px-1", FOCUS)}
                    >
                      {dayLabel}
                    </button>
                  ) : (
                    dayLabel
                  )}
                  <ul className="mt-0.5 flex flex-col gap-0.5">
                    {dayEvents.slice(0, 3).map((e, k) => (
                      <li key={k} className="flex min-w-0 items-center gap-1 text-[11px] leading-tight text-ink">
                        <span aria-hidden="true" className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", DOT[String(e.tone)] ?? DOT.accent)} />
                        <span className="truncate">{txt(e.label, 120)}</span>
                      </li>
                    ))}
                    {dayEvents.length > 3 && <li className="text-[11px] text-muted">+{dayEvents.length - 3} more</li>}
                  </ul>
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
