import { useLayoutEffect, useRef } from "react"
import { useModalDialog } from "../../hooks/useModalDialog"

/**
 * Drop-in modal keyboard behaviour for an existing dialog element: render it
 * as a child of the element with `role="dialog"` (or `alertdialog`) while the
 * dialog is open. It finds that element and applies `useModalDialog` to it:
 * focus moves in, Tab is trapped, Escape calls `onClose`, focus returns to
 * the opener on close.
 *
 *   <div role="dialog" aria-modal="true" aria-labelledby="t">
 *     <ModalFocus onClose={close} />
 *     ...
 */
export function ModalFocus({ onClose, closeOnEscape = true }: { onClose: () => void; closeOnEscape?: boolean }) {
  const marker = useRef<HTMLSpanElement>(null)
  const dialog = useRef<HTMLElement | null>(null)
  // Layout effect: resolved before useModalDialog's effect reads the ref.
  useLayoutEffect(() => {
    const el = marker.current?.closest<HTMLElement>('[role="dialog"],[role="alertdialog"]') ?? null
    if (el && !el.hasAttribute("tabindex")) el.tabIndex = -1
    if (el) el.classList.add("focus:outline-none")
    dialog.current = el
  }, [])
  useModalDialog(dialog, true, onClose, { closeOnEscape })
  return <span ref={marker} hidden />
}
