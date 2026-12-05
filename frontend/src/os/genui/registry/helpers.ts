/** Shared, pure helpers for the registry components (no React components here). */
import type { BadgeVariant } from "../../../components/ui/Badge"
import type { RenderContext } from "./types"
import type { Tone } from "./styles"

export type Obj = Record<string, unknown>

/** Plain objects from a literal or bound list (anything else is dropped). */
export function objects(ctx: RenderContext, value: unknown, cap: number): Obj[] {
  return ctx
    .list(value)
    .filter((x): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x))
    .slice(0, cap)
}

export const txt = (v: unknown, max = 300): string => (typeof v === "string" ? v.slice(0, max) : "")

export function toneOf(v: unknown, fallback: Tone = "info"): Tone {
  return v === "info" || v === "success" || v === "warning" || v === "error" ? v : fallback
}

const BADGE_TONE: Record<string, BadgeVariant> = {
  neutral: "default",
  accent: "accent",
  info: "info",
  success: "success",
  warning: "warning",
  error: "error",
}
export const badgeTone = (v: unknown): BadgeVariant => BADGE_TONE[String(v)] ?? "default"
