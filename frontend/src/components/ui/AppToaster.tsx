import { X } from "lucide-react"
import { Toaster, ToastBar, toast, useToaster } from "react-hot-toast"

/**
 * The app's toast host (react-hot-toast), with the accessibility the library
 * leaves to the app:
 * - every toast is a polite `role=status` live region; errors are
 *   `role=alert` (assertive), so failures are not missed;
 * - toasts never take focus;
 * - each one (except a pending "loading" toast) has a Dismiss button, so it
 *   can be closed from the keyboard; Escape on that button dismisses too;
 * - timers pause while the pointer is over the stack (library default) and
 *   while keyboard focus is inside it, and stay up long enough to read
 *   (success 5 s, error 8 s).
 */
export function AppToaster() {
  const { handlers } = useToaster()
  return (
    <div onFocusCapture={handlers.startPause} onBlurCapture={handlers.endPause}>
      <Toaster
        position="bottom-right"
        toastOptions={{
          duration: 5000,
          success: { duration: 5000 },
          error: { duration: 8000 },
          style: {
            background: "#0F172A",
            color: "#F8FAFC",
            border: "1px solid #1E293B",
            fontSize: "13px",
            borderRadius: "10px",
            boxShadow: "0 12px 32px rgba(15, 23, 42, 0.28)",
            maxWidth: "min(380px, calc(100vw - 32px))",
            overflowWrap: "anywhere",
          },
        }}
      >
        {(t) => (
          // The library sets role=status on every toast at creation (its
          // per-type options cannot override it); errors are alerts here.
          <ToastBar toast={t.type === "error" ? { ...t, ariaProps: { role: "alert", "aria-live": "assertive" } } : t}>
            {({ icon, message }) => (
              <>
                {icon}
                {message}
                {t.type !== "loading" && (
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={() => toast.dismiss(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation()
                        toast.dismiss(t.id)
                      }
                    }}
                    className="-mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-400"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </>
            )}
          </ToastBar>
        )}
      </Toaster>
    </div>
  )
}

export default AppToaster
