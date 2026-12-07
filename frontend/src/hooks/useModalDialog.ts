import { useEffect, useRef, type RefObject } from "react"
import { tabbables } from "./useFocusTrap"

// Open modal dialogs, innermost last. Only the top one traps focus and
// handles Escape, so a confirmation opened from a dialog behaves.
const stack: RefObject<HTMLElement | null>[] = []

/**
 * Modal dialog / drawer keyboard behaviour (WCAG 2.1.2, 2.4.3, 2.4.11):
 * while `open`, focus moves into `ref` (the `initial` element, else the
 * first tabbable, else the dialog itself), Tab and Shift+Tab wrap inside it,
 * focus that escapes is pulled back, Escape calls `onClose`, and on close
 * focus returns to whatever had it before opening.
 *
 * Give the dialog element `tabIndex={-1}` so it can take focus when it has
 * no tabbable content. Works for dialogs that are always mounted (pass the
 * open flag) and for ones mounted only while open (pass `true`).
 */
export function useModalDialog(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
  { initial, closeOnEscape = true }: { initial?: RefObject<HTMLElement | null>; closeOnEscape?: boolean } = {},
) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    stack.push(ref)
    const isTop = () => stack[stack.length - 1] === ref

    const focusFirst = () => {
      const root = ref.current
      if (!root) return
      const target = initial?.current ?? tabbables(root)[0] ?? root
      target.focus({ preventScroll: true })
    }
    // The dialog may render in the same commit; wait a frame if it is not there yet.
    let raf = 0
    if (ref.current) {
      if (!ref.current.contains(document.activeElement)) focusFirst()
    } else {
      raf = requestAnimationFrame(focusFirst)
    }

    const onKey = (e: KeyboardEvent) => {
      const root = ref.current
      if (!root || !isTop()) return
      if (e.key === "Escape" && closeOnEscape) {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== "Tab") return
      const items = tabbables(root)
      if (!items.length) {
        e.preventDefault()
        root.focus()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      const current = document.activeElement as HTMLElement | null
      const inside = !!current && root.contains(current)
      if (inside && current && !items.includes(current)) {
        const after = items.find((el) => current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
        const before = [...items].reverse().find((el) => current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING)
        e.preventDefault()
        ;(e.shiftKey ? before ?? last : after ?? first).focus()
      } else if (e.shiftKey && (current === first || !inside)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (current === last || !inside)) {
        e.preventDefault()
        first.focus()
      }
    }
    const onFocusIn = (e: FocusEvent) => {
      const root = ref.current
      if (!root || !isTop()) return
      // Toasts and other portals outside every dialog: pull focus back.
      if (e.target instanceof Node && !root.contains(e.target)) (tabbables(root)[0] ?? root).focus({ preventScroll: true })
    }
    // Capture on window so this runs before the OS window's own Escape handling.
    window.addEventListener("keydown", onKey, true)
    document.addEventListener("focusin", onFocusIn)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("keydown", onKey, true)
      document.removeEventListener("focusin", onFocusIn)
      const i = stack.lastIndexOf(ref)
      if (i >= 0) stack.splice(i, 1)
      if (previous && previous !== document.body && document.contains(previous)) {
        previous.focus({ preventScroll: true })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- options are read once per opening
  }, [open, ref])
}
