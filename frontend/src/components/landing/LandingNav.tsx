import { Link, useLocation } from "react-router-dom";
import { useLandingHref } from "./useLandingHref";

/**
 * Public chrome bar for the reading pages (/docs, /privacy, /terms). Same
 * treatment as the landing's shell bar (.fl-bar in forge-landing.css): a 52px
 * strip on the canvas with a hairline under it, the mark on the left, tabs in
 * the middle, Sign in (quiet) and Start building (solid accent) on the right.
 * Built on the app tokens, so it follows the light theme too.
 */
const LINKS = [
  { label: "Product", href: "#product" },
  { label: "Agents", href: "#platform" },
  { label: "Skills", href: "#skills", wideOnly: true },
  { label: "Pricing", href: "#pricing" },
  { label: "Docs", href: "/docs" },
];

const focusCls = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function Wordmark() {
  return (
    <Link
      to="/home"
      className={`inline-flex shrink-0 items-center gap-[0.55rem] rounded-md text-[0.9rem] font-semibold tracking-[-0.01em] text-ink ${focusCls}`}
      aria-label="Forge AI home"
    >
      <img src="/forge.svg" alt="" className="h-[18px] w-[18px]" />
      <span className="hidden sm:inline">Forge AI</span>
    </Link>
  );
}

const tabCls = `whitespace-nowrap rounded-[7px] px-[0.55rem] py-[0.4rem] text-[0.8rem] transition-colors duration-150 ease-spring hover:bg-ink/[0.06] hover:text-ink md:px-3 md:text-[0.85rem] ${focusCls}`;

function NavAnchor({ label, href, wideOnly }: (typeof LINKS)[number]) {
  const { pathname } = useLocation();
  const toHref = useLandingHref();
  const resolved = toHref(href);
  const cls = `${tabCls} ${wideOnly ? "hidden md:inline-block" : ""}`;
  if (!resolved.startsWith("/")) {
    return (
      <a href={resolved} className={`${cls} text-muted`}>
        {label}
      </a>
    );
  }
  // Off the landing page a section link is a route change; the landing page
  // scrolls to the hash once it mounts.
  const active = !resolved.includes("#") && (pathname === resolved || pathname.startsWith(`${resolved}/`));
  return (
    <Link
      to={resolved}
      aria-current={active ? "page" : undefined}
      className={`${cls} ${active ? "bg-ink/[0.06] text-ink" : "text-muted"}`}
    >
      {label}
    </Link>
  );
}

const btnCls = `inline-flex h-[2.15rem] items-center justify-center whitespace-nowrap rounded-md border px-[0.95rem] text-[0.85rem] font-semibold transition-colors duration-150 active:scale-[0.97] ${focusCls}`;

export function LandingNav() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 h-[3.25rem] border-b border-border bg-base/[0.94]">
      <div className="grid h-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 sm:px-[clamp(0.75rem,2.4vw,1.5rem)] md:gap-4">
        <Wordmark />
        <nav aria-label="Primary" className="flex gap-[0.15rem] overflow-x-auto scrollbar-none md:justify-center">
          {LINKS.map((l) => (
            <NavAnchor key={l.label} {...l} />
          ))}
        </nav>
        <div className="flex items-center gap-[0.4rem]">
          <Link to="/login" className={`${btnCls} hidden border-border-strong text-ink hover:bg-ink/[0.07] md:inline-flex`}>
            Sign in
          </Link>
          <Link to="/signup" className={`${btnCls} border-transparent bg-accent text-on-accent hover:bg-ember-glow`}>
            Start building
          </Link>
        </div>
      </div>
    </header>
  );
}
