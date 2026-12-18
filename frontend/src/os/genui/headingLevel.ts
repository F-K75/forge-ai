/**
 * Heading levels of a generated surface relative to its container.
 *
 * A surface's `Heading.level` is relative (1 = the surface's most important
 * heading). SurfaceView knows where the surface sits: inline in the
 * conversation (under the page's h1), or in a window / panel (under its h2
 * title). It provides the tag level the surface's top-most heading gets, so a
 * surface whose smallest heading is level 3 still starts one below its
 * container instead of jumping from h1 to h4.
 */
import { createContext, useContext } from "react"
import type { A2UIComponent } from "../contracts"

export interface SurfaceHeadings {
  /** Tag level (2..6) of the surface's top-most heading. */
  top: number
  /** Smallest `Heading.level` in the surface (1..4), or null when it has none. */
  min: number | null
}

export const SurfaceHeadingContext = createContext<SurfaceHeadings | null>(null)

export function clampLevel(level: unknown): number {
  return Math.min(4, Math.max(1, typeof level === "number" && Number.isFinite(level) ? Math.round(level) : 2))
}

export function surfaceHeadings(components: Record<string, A2UIComponent>, containerLevel = 1): SurfaceHeadings {
  let min: number | null = null
  for (const c of Object.values(components)) {
    if (c.component !== "Heading") continue
    const l = clampLevel((c as { level?: unknown }).level)
    min = min === null ? l : Math.min(min, l)
  }
  return { top: Math.min(6, Math.max(2, Math.round(containerLevel) + 1)), min }
}

function tag(n: number): "h2" | "h3" | "h4" | "h5" | "h6" {
  return `h${Math.min(6, Math.max(2, n))}` as "h2" | "h3" | "h4" | "h5" | "h6"
}

/** The tag for a `Heading` of this (relative) level. Outside a SurfaceView: level + 1, as before. */
export function useHeadingTag(level: number) {
  const ctx = useContext(SurfaceHeadingContext)
  if (!ctx) return tag(level + 1)
  return tag(ctx.top + level - (ctx.min ?? level))
}

/** The tag for a section heading nested in the surface (Accordion): one below its top heading, if any. */
export function useSectionHeadingTag() {
  const ctx = useContext(SurfaceHeadingContext)
  if (!ctx) return tag(3)
  return tag(ctx.min === null ? ctx.top : ctx.top + 1)
}
