import { useEffect, type RefObject } from "react"

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

/** Tabbable descendants of `root`, in DOM order, skipping hidden ones. */
export function tabbables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest("[inert],[hidden]") && (typeof el.checkVisibility !== "function" || el.checkVisibility()),
  )
}

/**
 * Modal focus handling (WCAG 2.1.2 / 2.4.3): while `active`, Tab and
 * Shift+Tab wrap inside `ref`, and focus that escapes (a click on the page
 * behind, a programmatic blur) is pulled back. With `restore`, focus returns
 * on deactivation to whatever had it on activation.
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  { restore = true, initial }: { restore?: boolean; initial?: RefObject<HTMLElement | null> } = {},
) {
  useEffect(() => {
    if (!active) return
    const previous = document.activeElement as HTMLElement | null
    const root = ref.current
    if (root && !root.contains(document.activeElement)) {
      const first = initial?.current ?? tabbables(root)[0] ?? root
      first.focus({ preventScroll: true })
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !ref.current) return
      const items = tabbables(ref.current)
      if (!items.length) {
        e.preventDefault()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      const current = document.activeElement as HTMLElement | null
      const inside = current ? ref.current.contains(current) : false
      if (inside && current && !items.includes(current)) {
        // Focus sits on something inside that is not in the tab order: step from its position.
        const after = items.find((el) => current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
        const before = [...items].reverse().find((el) => current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING)
        e.preventDefault()
        ;(e.shiftKey ? before ?? last : after ?? first).focus()
        return
      }
      if (e.shiftKey && (current === first || !inside)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (current === last || !inside)) {
        e.preventDefault()
        first.focus()
      }
    }
    const onFocusIn = (e: FocusEvent) => {
      const r = ref.current
      if (r && e.target instanceof Node && !r.contains(e.target)) (tabbables(r)[0] ?? r).focus({ preventScroll: true })
    }
    document.addEventListener("keydown", onKey, true)
    document.addEventListener("focusin", onFocusIn)
    return () => {
      document.removeEventListener("keydown", onKey, true)
      document.removeEventListener("focusin", onFocusIn)
      if (restore && previous && document.contains(previous)) previous.focus?.({ preventScroll: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- options are read once per activation
  }, [active, ref])
}
