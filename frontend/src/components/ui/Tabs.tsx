import { useEffect, useRef, type ReactNode } from 'react'
import clsx from 'clsx'
import { twMerge } from 'tailwind-merge'
import { rovingKeyDown } from '../../lib/rovingFocus'

interface TabsProps {
  value: string
  onChange: (value: string) => void
  items: { value: string; label: string; icon?: ReactNode; disabled?: boolean }[]
  className?: string
  /** Accessible name for the tab list. */
  label?: string
}

// A tab chosen with the keyboard whose list may remount (tabs that navigate):
// the next render of a list with the same label focuses the selected tab.
let pendingFocus: string | null = null

/**
 * WAI-ARIA tabs (automatic activation): one tab stop, arrow keys / Home / End
 * move between tabs and select them.
 */
export function Tabs({ value, onChange, items, className, label }: TabsProps) {
  const hasActive = items.some((i) => i.value === value && !i.disabled)
  const firstEnabled = items.find((i) => !i.disabled)?.value
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!pendingFocus || pendingFocus !== (label ?? '') + ':' + value) return
    pendingFocus = null
    const list = listRef.current
    if (list && !list.contains(document.activeElement)) list.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
  }, [label, value])
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => {
        if (!rovingKeyDown(e, '[role="tab"]', { activate: true, orientation: 'horizontal' })) return
        const v = (document.activeElement as HTMLElement | null)?.dataset.value
        if (v) pendingFocus = (label ?? '') + ':' + v
      }}
      className={twMerge(
        clsx(
          'inline-flex items-center gap-1 overflow-x-auto rounded-lg border border-border bg-panel-alt p-1',
          className
        )
      )}
    >
      {items.map((item) => {
        const isActive = item.value === value
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            data-value={item.value}
            aria-selected={isActive}
            tabIndex={isActive || (!hasActive && item.value === firstEnabled) ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
            className={twMerge(
              clsx(
                'relative inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-fast select-none',
                isActive
                  ? 'bg-panel text-ink shadow-xs border border-border'
                  : 'border border-transparent bg-transparent text-muted hover:text-ink',
                item.disabled && 'cursor-not-allowed opacity-50'
              )
            )}
          >
            {item.icon && (
              <span className="h-3.5 w-3.5" aria-hidden="true">
                {item.icon}
              </span>
            )}
            <span>{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}
