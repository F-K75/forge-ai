import { Link } from "react-router-dom";
import { Wordmark } from "./LandingNav";
import { useLandingHref } from "./useLandingHref";
import { footerColumns } from "./footerLinks";
import { LIVE_MODE } from "../../lib/env";

/**
 * Footer for the public reading pages, in the landing's footer treatment
 * (.fl-foot): small soft-ink type on the canvas under one hairline, column
 * labels in the landing's small uppercase label style.
 */
const linkCls =
  "rounded-sm text-[0.85rem] text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function LandingFooter() {
  const toHref = useLandingHref();
  return (
    <footer className="border-t border-border px-[clamp(1.25rem,5vw,5.5rem)] pb-6 pt-12">
      <div className="mx-auto grid max-w-[82rem] grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[1.6fr_repeat(4,1fr)]">
        <div className="col-span-2 md:col-span-1">
          <Wordmark />
          <p className="mt-3 max-w-[17rem] text-[0.85rem] leading-[1.55] text-muted">
            The Agentic Software Engineering OS. From imagination to autonomous execution.
          </p>
        </div>
        {footerColumns(LIVE_MODE).map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <h2 className="text-[0.75rem] font-medium uppercase tracking-[0.08em] text-muted">{col.title}</h2>
            <ul className="mt-3 space-y-2">
              {col.links.map((l) => {
                const href = toHref(l.to);
                return (
                  <li key={l.label}>
                    {href.startsWith("/") ? (
                      <Link to={href} className={linkCls}>
                        {l.label}
                      </Link>
                    ) : (
                      <a href={href} className={linkCls}>
                        {l.label}
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        ))}
      </div>
      <div className="mx-auto mt-12 flex max-w-[82rem] flex-wrap items-center justify-between gap-4 border-t border-border pt-5 text-[0.8rem] text-muted">
        <span>© {new Date().getFullYear()} Forge AI</span>
        <span className="font-mono">Built by agents, approved by people.</span>
      </div>
    </footer>
  );
}
