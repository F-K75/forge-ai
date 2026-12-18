/**
 * The side panel: surfaces and capabilities with `presentation: "panel"`
 * (run timelines, the library, settings sections). Several panels share the
 * dock as tabs; the most recently focused one is in front.
 *
 * On phones the same panels render as a bottom sheet. `presentation` stays the
 * user's intent (it is never rewritten here), so a desktop shows the side panel
 * again. The sheet is device-local: a restored workspace starts collapsed to a
 * peek bar; opening, focusing or tapping a panel expands it.
 */
import { rovingKeyDown } from "../../lib/rovingFocus"
import { useMemo } from "react"
import { ChevronDown, ChevronUp, X } from "lucide-react"
import { useIsMobile } from "./hooks"
import { useWindowHistory } from "./LegacyRouteWindow"
import { PresentationButtons } from "./WindowManager"
import { WindowContent } from "./WindowContent"
import { isWindowVisible, useWindowStore } from "./windowStore"
import type { WindowState } from "../contracts"

const iconBtn =
  "flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"

function PanelBody({ win }: { win: WindowState }) {
  const setRoute = useWindowStore((s) => s.setRoute)
  const history = useWindowHistory(win.route ?? "/", (r) => setRoute(win.id, r))
  return <WindowContent win={win} history={win.kind === "legacy_route" ? history : null} />
}

export function PanelDock() {
  const workspace = useWindowStore((s) => s.workspace)
  const focus = useWindowStore((s) => s.focus)
  const close = useWindowStore((s) => s.close)
  const sheet = useWindowStore((s) => s.panelSheet)
  const setSheet = useWindowStore((s) => s.setPanelSheet)
  const mobile = useIsMobile()
  const panels = useMemo(
    () =>
      workspace.windows
        .filter((w) => w.presentation === "panel" && w.state !== "minimized" && isWindowVisible(w, workspace.active_session_id))
        .sort((a, b) => a.z - b.z),
    [workspace.windows, workspace.active_session_id],
  )
  if (!panels.length) return null
  const front = panels[panels.length - 1]!
  const peek = mobile && sheet === "peek"

  return (
    <aside
      aria-label="Side panel"
      data-testid="os-panel-dock"
      data-sheet={mobile ? sheet : undefined}
      className={
        !mobile
          ? "relative z-20 m-2 ml-0 flex w-[400px] shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-panel shadow-brutal-md animate-fade-in-up motion-reduce:animate-none"
          : peek
            ? // In flow under the workspace, so the composer stays above it.
              "relative z-[70] flex shrink-0 flex-col rounded-t-xl border border-b-0 border-border bg-panel shadow-brutal-md"
            : "fixed inset-x-0 bottom-0 top-12 z-[70] flex flex-col rounded-t-xl border border-border bg-panel shadow-brutal-xl animate-fade-in-up motion-reduce:animate-none"
      }
    >
      {mobile && (
        <button
          type="button"
          onClick={() => setSheet(peek ? "expanded" : "peek")}
          aria-expanded={!peek}
          aria-controls={`panel-${front.id}`}
          aria-label={peek ? `Expand ${front.title}` : `Collapse ${front.title}`}
          data-testid="os-panel-sheet-toggle"
          className="flex h-6 w-full shrink-0 items-center justify-center gap-1.5 rounded-t-xl text-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span aria-hidden="true" className="h-1 w-9 rounded-pill bg-ink/20" />
          {peek ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
        </button>
      )}
      <div
        className={`flex h-10 shrink-0 items-center gap-1 px-2 ${peek ? "" : "border-b border-border-soft"} ${
          mobile ? "" : "bg-panel-alt/70"
        }`}
      >
        <div
          role="tablist"
          aria-label="Open panels"
          onKeyDown={(e) => rovingKeyDown(e, '[role="tab"]', { orientation: "horizontal" })}
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {panels.map((p) => {
            const selected = p.id === front.id
            return (
              <button
                key={p.id}
                role="tab"
                type="button"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                aria-controls={`panel-${p.id}`}
                onClick={() => (selected && peek ? setSheet("expanded") : focus(p.id))}
                className={`h-7 max-w-[180px] shrink-0 truncate rounded-md px-2.5 text-caption transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  selected ? "bg-ink/[0.07] font-medium text-ink" : "text-muted hover:text-ink"
                }`}
              >
                {p.title}
              </button>
            )
          })}
        </div>
        {!mobile && <PresentationButtons win={front} />}
        <button type="button" onClick={() => close(front.id)} aria-label={`Close ${front.title}`} className={iconBtn}>
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      {panels.map((p) => (
        <div
          key={p.id}
          id={`panel-${p.id}`}
          role="tabpanel"
          aria-label={p.title}
          // Focusable (ARIA tabs pattern) so a panel whose content has no
          // focusable element, like a run status, can still be scrolled.
          tabIndex={0}
          // Collapsed panels stay mounted (hidden) so their state survives.
          className={p.id === front.id && !peek ? "min-h-0 flex-1 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent" : "hidden"}
        >
          <h2 className="sr-only">{p.title}</h2>
          <PanelBody win={p} />
        </div>
      ))}
    </aside>
  )
}
