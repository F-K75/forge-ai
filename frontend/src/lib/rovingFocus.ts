import type { KeyboardEvent } from "react"

/**
 * Roving focus for composite widgets (WAI-ARIA tabs, menus, radio groups,
 * toolbars): attach to the container's onKeyDown. Arrow keys move focus
 * between the items matching `selector` (wrapping), Home/End jump to the ends.
 * With `activate`, the newly focused item is clicked too (tabs with automatic
 * activation, radio groups). Returns true when it handled the key.
 */
export function rovingKeyDown(
  e: KeyboardEvent<HTMLElement>,
  selector: string,
  { activate = false, orientation = "both" }: { activate?: boolean; orientation?: "horizontal" | "vertical" | "both" } = {},
): boolean {
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-disabled") !== "true",
  )
  const i = items.indexOf(document.activeElement as HTMLElement)
  if (i < 0 || !items.length) return false
  const nextKeys = orientation === "vertical" ? ["ArrowDown"] : orientation === "horizontal" ? ["ArrowRight"] : ["ArrowRight", "ArrowDown"]
  const prevKeys = orientation === "vertical" ? ["ArrowUp"] : orientation === "horizontal" ? ["ArrowLeft"] : ["ArrowLeft", "ArrowUp"]
  let next = -1
  if (nextKeys.includes(e.key)) next = (i + 1) % items.length
  else if (prevKeys.includes(e.key)) next = (i - 1 + items.length) % items.length
  else if (e.key === "Home") next = 0
  else if (e.key === "End") next = items.length - 1
  if (next < 0) return false
  e.preventDefault()
  const el = items[next]!
  el.focus()
  if (activate) el.click()
  return true
}
