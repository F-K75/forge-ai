import { useEffect, type KeyboardEvent, type RefObject } from "react"
import { rovingKeyDown } from "../lib/rovingFocus"

const ITEM = '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]'

/**
 * WAI-ARIA menu button keyboard model for a disclosure-style menu:
 * - opening moves focus to the checked item (or the first item);
 * - arrows / Home / End rove between items (items should be tabIndex={-1});
 * - Escape closes and returns focus to the trigger; Tab closes and moves on;
 * - ArrowDown / ArrowUp on the trigger open the menu.
 */
export function useMenuKeyboard({
  open,
  setOpen,
  menuRef,
  triggerRef,
  focusChecked = true,
}: {
  open: boolean
  setOpen: (open: boolean) => void
  menuRef: RefObject<HTMLElement | null>
  triggerRef: RefObject<HTMLElement | null>
  /** Start on the checked radio item (a picker) instead of the first item (a command menu). */
  focusChecked?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    if (!menu) return
    const target = (focusChecked ? menu.querySelector<HTMLElement>('[aria-checked="true"]') : null) ?? menu.querySelector<HTMLElement>(ITEM)
    target?.focus({ preventScroll: true })
  }, [open, menuRef, focusChecked])

  const onMenuKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
      return
    }
    if (e.key === "Tab") {
      setOpen(false)
      return
    }
    rovingKeyDown(e, ITEM, { orientation: "both" })
  }

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !open) {
      e.preventDefault()
      setOpen(true)
    }
  }

  return { onMenuKeyDown, onTriggerKeyDown }
}
