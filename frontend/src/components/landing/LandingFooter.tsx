import { Link } from "react-router-dom";
import { Wordmark } from "./LandingNav";
import { useLandingHref } from "./useLandingHref";
import { footerColumns } from "./footerLinks";
import { LIVE_MODE } from "../../lib/env";

const linkCls =
  "rounded-sm text-[14px] text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function LandingFooter() {
  const toHref = useLandingHref();
  return (
    <footer className="border-t border-border-soft px-5 pb-10 pt-16 sm:px-8">
      <div className="mx-auto grid max-w-[1120px] grid-cols-2 gap-x-6 gap-y-12 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="col-span-2 md:col-span-1">
          <Wordmark />
          <p className="mt-4 max-w-[260px] text-[14px] leading-[1.55] text-muted">
            The Agentic Software Engineering OS. From imagination to autonomous execution.
          </p>
        </div>
        {footerColumns(LIVE_MODE).map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <h2 className="text-[13px] font-medium text-ink">{col.title}</h2>
            <ul className="mt-4 space-y-3">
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
      <div className="mx-auto mt-16 flex max-w-[1120px] flex-wrap items-center justify-between gap-4 border-t border-border-soft pt-6 text-[13px] text-muted">
        <span>© {new Date().getFullYear()} Forge AI</span>
        <span className="font-mono">Built by agents, approved by people.</span>
      </div>
    </footer>
  );
}
