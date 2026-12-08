import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  A2UI_CATALOG,
  CLOUD_PROVIDERS,
  FAQS,
  INTENTS,
  PLANS,
  PROTOCOLS_LIVE,
  SELF_HOSTED,
  SKILL_DOMAINS,
} from "../components/landing/landingContent";
import { useScrollToHash } from "../components/landing/useLandingHref";
import { A2UISurface } from "../components/landing/scroll/A2UIPane";
import { ConfirmDialogHost, requestConfirm } from "../os/shell/ConfirmDialog";
import type { DispatchHint } from "../os/genui/registry/types";
import { useCaptures, type CaptureKey } from "../components/landing/scroll/captureAssets";
import {
  agentsPane,
  diffPane,
  gateComponents,
  planPane,
  tasksPane,
  type GateState,
  type Pane,
} from "../components/landing/scroll/sampleSession";
import { useScrollCraft } from "../components/landing/scroll/useScrollCraft";
import { useDockFit, useSignature } from "../components/landing/scroll/signature";
import "../components/landing/scroll/forge-landing.css";

/**
 * Public landing page (/home, and / for logged-out visitors).
 *
 * A scrollcraft "live surface": the page is operated with Forge's real parts.
 * Windows are rendered by the A2UI catalog registry from a labelled sample
 * session; the approval gate is the real ApprovalCard. Brief, score and tokens:
 * design/scrollcraft/builds/forge-ai/.
 */

const TABS = [
  { label: "Product", href: "#product" },
  { label: "Agents", href: "#platform" },
  { label: "Skills", href: "#skills" },
  { label: "Pricing", href: "#pricing" },
];

const FOCUSABLE = "a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]";

/** Takes every focusable descendant out of the tab order (the fallback for engines without `inert`). */
function unfocus(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>(FOCUSABLE).forEach((n) => {
    if (n.getAttribute("tabindex") !== "-1") n.setAttribute("tabindex", "-1");
  });
}

/**
 * Decorative copies of product windows: hidden from assistive tech and never
 * focusable. `inert` does both where supported, but correctness does not depend
 * on it: aria-hidden hides the subtree, and every focusable descendant gets
 * tabindex=-1 (kept up to date if the copy re-renders).
 */
function Inert({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.setAttribute("inert", "");
    unfocus(el);
    if (typeof MutationObserver !== "function") return;
    const mo = new MutationObserver(() => unfocus(el));
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return (
    <div ref={ref} className={className} aria-hidden="true">
      {children}
    </div>
  );
}

function Window({ title, intent, children }: { title: string; intent?: string; children: ReactNode }) {
  return (
    <div className="fl-win">
      <div className="fl-win__bar">
        <span className="fl-win__title">{title}</span>
        {intent && <span className="fl-win__for">{intent}</span>}
      </div>
      <div className="fl-win__body">{children}</div>
    </div>
  );
}

/** A plane that shows a real capture once it exists, else the live catalog render. */
function Plane({ capture, src, fallback }: { capture: CaptureKey; src?: string; fallback: ReactNode }) {
  if (src) return <img className="fl-capture" src={src} alt="" loading="lazy" decoding="async" data-capture={capture} />;
  return <>{fallback}</>;
}

function PaneWindow({ pane, intent }: { pane: Pane; intent?: string }) {
  return (
    <Window title={pane.title} intent={intent}>
      <A2UISurface surfaceId={`landing-${pane.id}`} components={pane.components} />
    </Window>
  );
}

export default function LandingPage() {
  useScrollToHash();
  const navigate = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  const captures = useCaptures();
  const [intent, setIntent] = useState<string>(INTENTS[0]);
  const [step, setStep] = useState(0);
  const [docked, setDocked] = useState(0);
  const [gate, setGate] = useState<GateState>("waiting");
  const [decidedAt, setDecidedAt] = useState<string | null>(null);
  const [yearly, setYearly] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const faqId = useId();

  useScrollCraft(root);
  useSignature(root, { onStep: setStep, onDocked: setDocked });

  const shortIntent = intent.trim() || "Describe what to build";
  useDockFit(root, [shortIntent]);
  const agents = useMemo(() => agentsPane(), []);
  const tasks = useMemo(() => tasksPane(shortIntent), [shortIntent]);
  const diff = useMemo(() => diffPane(), []);
  const plan = useMemo(() => planPane(step), [step]);
  const gateUi = useMemo(() => gateComponents(gate, decidedAt), [gate, decidedAt]);

  useLayoutEffect(() => {
    // Scopes the engine tokens to this page. A class rather than :root:has(.fl),
    // so engines without :has() (Safari < 15.4, Firefox < 121) get them too.
    const html = document.documentElement;
    html.classList.add("fl-root");
    return () => html.classList.remove("fl-root");
  }, []);

  useEffect(() => {
    // Leaving the page should not leave the engine's ground on <body>.
    const prev = document.body.style.background;
    return () => {
      document.body.style.background = prev;
    };
  }, []);

  const onGate = async (name: string, hint?: DispatchHint) => {
    if (name !== "approve_gate" && name !== "reject_gate") return;
    // The shell's own rule (os/genui/actions.ts): high or critical risk, or a
    // destructive action, goes through its confirm dialog first.
    const risk = hint?.riskLevel ?? null;
    if (hint?.destructive || risk === "high" || risk === "critical") {
      const ok = await requestConfirm({
        surfaceId: "landing-gate",
        componentId: "gate",
        actionName: name,
        label: hint?.label ?? null,
        riskLevel: risk,
        context: {},
      });
      if (!ok) return;
    }
    setGate(name === "approve_gate" ? "approved" : "rejected");
    setDecidedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  };

  // Deciding removes the Approve / Reject buttons, so focus would fall back to
  // <body>. Hand it to the gate window, whose log now holds the decision.
  const gateRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gate !== "waiting") gateRef.current?.focus({ preventScroll: true });
  }, [gate]);

  const goAssemble = () => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("product")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    // Keyboard and screen reader users follow the scroll to the assembled workspace.
    document.getElementById("fl-assemble-h")?.focus({ preventScroll: true });
  };

  const onBillingKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // Radio group pattern: arrows move the choice, one tab stop for the group.
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === "Home" ? false : e.key === "End" ? true : !yearly;
    setYearly(next);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next ? 1 : 0]?.focus();
  };

  const start = (e: FormEvent) => {
    e.preventDefault();
    navigate("/signup");
  };

  return (
    <div ref={root} className="fl">
      <a href="#main" className="fl-skip">
        Skip to content
      </a>

      <header className="fl-bar">
        <Link to="/home" className="fl-bar__mark" aria-label="Forge AI home">
          <img src="/forge.svg" alt="" width="18" height="18" />
          <span>Forge AI</span>
        </Link>
        <nav aria-label="Primary" className="fl-bar__tabs">
          {TABS.map((t) => (
            <a key={t.href} href={t.href} className="fl-tab">
              {t.label}
            </a>
          ))}
          <Link to="/docs" className="fl-tab">
            Docs
          </Link>
        </nav>
        <div className="fl-bar__account">
          <Link to="/login" className="fl-btn fl-btn--quiet">
            Sign in
          </Link>
          <Link to="/signup" className="fl-btn fl-btn--accent">
            Start building
          </Link>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        {/* 1 · INTENT: natural-flow hero, independent planes at depth */}
        <section className="fl-hero" data-sc-act="flow" data-fl-hero aria-labelledby="fl-h1">
          <div className="fl-hero__planes">
            <div className="fl-plane fl-plane--far" data-sc-parallax="-1.6">
              <Inert className="fl-plane__in fl-far">
                <Plane
                  capture="os-home"
                  src={captures["os-home"]}
                  fallback={
                    <div className="fl-far__grid">
                      {Array.from({ length: 6 }, (_, i) => (
                        <span key={i} />
                      ))}
                    </div>
                  }
                />
              </Inert>
            </div>
            <div className="fl-plane fl-plane--a" data-sc-parallax="-0.9">
              <Inert className="fl-plane__in fl-depth-2">
                <Plane capture="window-agents" src={captures["window-agents"]} fallback={<PaneWindow pane={agents} />} />
              </Inert>
            </div>
            <div className="fl-plane fl-plane--b" data-sc-parallax="-0.6">
              <Inert className="fl-plane__in fl-depth-3">
                <Plane capture="window-tasks" src={captures["window-tasks"]} fallback={<PaneWindow pane={tasks} />} />
              </Inert>
            </div>
            <div className="fl-plane fl-plane--c" data-sc-parallax="-1.1">
              <Inert className="fl-plane__in fl-depth-2">
                <Plane capture="window-diff" src={captures["window-diff"]} fallback={<PaneWindow pane={diff} />} />
              </Inert>
            </div>
            <div className="fl-plane fl-plane--near" data-sc-parallax="0.8">
              <Inert className="fl-plane__in fl-depth-near">
                <Plane
                  capture="window-approval"
                  src={captures["window-approval"]}
                  fallback={
                    <Window title="Gate">
                      <A2UISurface surfaceId="landing-hero-gate" components={gateComponents("waiting", null).slice(0, 2)} />
                    </Window>
                  }
                />
              </Inert>
            </div>
          </div>

          <div className="fl-hero__focal">
            <h1 id="fl-h1" className="fl-h1">
              Forge AI, the agentic software engineering OS.
            </h1>
            <p className="fl-lede">
              Say what to build. Forge assembles the interface, runs a governed agent team, and can wait for your sign-off.
            </p>
            <form
              className="fl-composer"
              onSubmit={(e) => {
                e.preventDefault();
                goAssemble();
              }}
            >
              <label htmlFor="fl-intent" className="sr-only">
                What should we build?
              </label>
              <textarea
                id="fl-intent"
                className="fl-composer__input"
                rows={2}
                maxLength={160}
                value={intent}
                onChange={(e) => setIntent(e.target.value)}
                placeholder="Ask anything, or describe what to build"
              />
              <div className="fl-composer__row">
                <span className="fl-composer__hint">Sample prompt. Edit it, then assemble.</span>
                <button type="submit" className="fl-btn fl-btn--accent">
                  Assemble
                </button>
              </div>
            </form>
            <ul className="fl-chips" aria-label="Sample prompts">
              {INTENTS.map((s) => (
                <li key={s}>
                  <button type="button" className="fl-chip" aria-pressed={intent === s} onClick={() => setIntent(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 2 · ASSEMBLE (peak): authored silence, then every window docks around the sentence */}
        <section id="product" data-sc-act="pin" data-sc-span="3.2" data-fl-assemble aria-labelledby="fl-assemble-h">
          <div data-sc-stage className="fl-assemble">
            <div className="fl-status" data-sc-cue="0.14 1 0.08 0">
              <div>
                <h2 id="fl-assemble-h" className="fl-status__h" tabIndex={-1}>
                  Windows assembled around your prompt
                </h2>
                {/* Not a live region: the count follows the scroll and would chatter. */}
                <p className="fl-status__meta">
                  <span className="fl-mono">{docked} of 4</span> · Sample session · {A2UI_CATALOG.version} · catalog of{" "}
                  {A2UI_CATALOG.components} components
                </p>
              </div>
              <aside className="fl-help" data-sc-cue="0.62 1 0.1 0">
                <p>
                  Forge OS is prompt-first. You say the outcome and the shell opens windows around it. Each window is an {A2UI_CATALOG.version}{" "}
                  surface drawn from a closed catalog of {A2UI_CATALOG.components} components; the ones here are rendered by that catalog.
                </p>
              </aside>
            </div>
            <div className="fl-dockgrid">
              {[plan, agents, tasks, diff].map((pane, i) => (
                <div key={pane.id} className={`fl-dock fl-dock--${pane.id}`} data-fl-pane={i}>
                  <PaneWindow pane={pane} intent={i === 0 ? shortIntent : undefined} />
                </div>
              ))}
            </div>
            <div className="fl-dockcomposer" data-fl-dock>
              <p className="fl-dockcomposer__text">
                <span className="fl-mono fl-dockcomposer__you">You</span> {shortIntent}
              </p>
            </div>
          </div>
        </section>

        {/* 3 · GOVERN: the run walks its steps and stops at a gate */}
        <section id="platform" className="fl-govern" data-sc-act="flow" data-fl-govern aria-labelledby="fl-govern-h">
          <div className="fl-govern__copy" data-sc-in>
            <h2 id="fl-govern-h" className="fl-h2">
              The org runs it. You hold the gate.
            </h2>
            <p className="fl-body">
              The Product Lead and Architect plan, engineers build in isolated workspaces, and QA and Security check every change. Turn on the
              delivery gate and the release waits for you. Your decision is written to the audit log. Agents never push to your repository on
              their own.
            </p>
            <p className="fl-note">Sample run. Approve or Reject changes this page only.</p>
          </div>
          <div className="fl-govern__run">
            <Window title={plan.title} intent={shortIntent}>
              <A2UISurface surfaceId="landing-run" components={plan.components} />
            </Window>
          </div>
          <div className="fl-govern__gate" data-sc-reveal="up" data-sc-reveal-at="0.4 0.56">
            <div ref={gateRef} tabIndex={-1} role="group" aria-label="Sample delivery gate and audit log" className="fl-gate">
              <Window title={gate === "waiting" ? "Gate: waiting" : `Gate: ${gate}`}>
                <A2UISurface surfaceId="landing-gate" components={gateUi} onAction={(name, hint) => void onGate(name, hint)} />
              </Window>
            </div>
            {/* Announces the audit log's new entry; empty until a decision, so nothing is read on load. */}
            <p role="status" className="sr-only" data-testid="gate-status">
              {gate === "waiting" ? "" : `${gate === "approved" ? "Approved" : "Rejected"}. Written to the sample audit log at ${decidedAt}.`}
            </p>
          </div>
        </section>

        {/* 4 · SKILLS: lateral travel through nine domains */}
        <section id="skills" data-sc-act="pan" data-sc-span="2.4" aria-labelledby="fl-skills-h">
          <div data-sc-stage className="fl-skills">
            <div className="fl-rail" data-sc-pan="0.04">
              <div className="fl-rail__lead">
                <h2 id="fl-skills-h" className="fl-h2">
                  104 skills in 9 domains
                </h2>
                <p className="fl-body">Agents pull skills from the engine by task, and every skill's permissions are checked.</p>
              </div>
              {SKILL_DOMAINS.map((d, i) => (
                <article key={d.name} className="fl-domain" style={{ "--i": i } as CSSProperties}>
                  <p className="fl-domain__count fl-mono">{d.count}</p>
                  <h3 className="fl-domain__name">{d.name}</h3>
                  <ul className="fl-domain__skills">
                    {d.examples.map((s) => (
                      <li key={s} className="fl-mono">
                        {s}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
              <div className="fl-rail__end">
                <p className="fl-body">
                  Each skill is a SKILL.md the engine routes to. Read them in the{" "}
                  <Link to="/docs" className="fl-link">
                    docs
                  </Link>
                  .
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 5 · GATEWAY: one request walks through protocols to models */}
        <section id="gateway" data-sc-act="pin" data-sc-span="1.6" data-fl-gateway aria-labelledby="fl-gw-h">
          <div data-sc-stage className="fl-gateway">
            <div className="fl-gateway__head">
              <h2 id="fl-gw-h" className="fl-h2">
                Speaks the protocols. Routes the models.
              </h2>
              <p className="fl-body">
                Adapters for six protocols, with thirteen in scope. Eight cloud providers plus self-hosted models, behind budgets, rate limits
                and circuit breakers.
              </p>
            </div>
            <div className="fl-route">
              <div className="fl-route__col" data-col="1">
                <h3 className="fl-route__h fl-mono">Protocol gateway</h3>
                <ul>
                  {PROTOCOLS_LIVE.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <p className="fl-note">MCP Apps and A2UI adapters are partial.</p>
              </div>
              <svg className="fl-route__line" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0 20 C 60 20, 60 6, 100 6 S 140 34, 200 20" pathLength={1} />
              </svg>
              <div className="fl-route__col" data-col="2">
                <h3 className="fl-route__h fl-mono">Model gateway</h3>
                <ul>
                  {CLOUD_PROVIDERS.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <p className="fl-note">Self-hosted: {SELF_HOSTED.join(", ")}.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 6 · PLANS + HELP: administrative, compressed */}
        <section id="pricing" className="fl-plans" data-sc-act="flow" aria-labelledby="fl-plans-h">
          <div className="fl-plans__head" data-sc-in>
            <h2 id="fl-plans-h" className="fl-h2">
              Credits, not seats.
            </h2>
            <p className="fl-body">Agent runs consume credits. No credit card to start. Yearly billing costs ten months.</p>
            <div className="fl-toggle" role="radiogroup" aria-label="Billing period" onKeyDown={onBillingKey}>
              <button type="button" role="radio" aria-checked={!yearly} tabIndex={yearly ? -1 : 0} onClick={() => setYearly(false)}>
                Monthly
              </button>
              <button type="button" role="radio" aria-checked={yearly} tabIndex={yearly ? 0 : -1} onClick={() => setYearly(true)}>
                Yearly
              </button>
            </div>
          </div>
          <div className="fl-planlist" data-sc-stagger="60">
            {PLANS.map((p) => (
              <article key={p.tier} className={`fl-plan${p.featured ? " fl-plan--featured" : ""}`} data-sc-in>
                <h3 className="fl-plan__name">{p.name}</h3>
                <p className="fl-plan__price" data-testid={`price-${p.tier}`}>
                  <span className="fl-mono">${yearly ? p.yearly : p.monthly}</span>
                  <span className="fl-plan__per">{p.monthly === 0 ? "forever" : yearly ? "/ year" : "/ month"}</span>
                </p>
                <p className="fl-plan__blurb">{p.blurb}</p>
                <ul className="fl-plan__features">
                  {p.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <div id="faq" className="fl-faq" aria-labelledby="fl-faq-h">
            <h2 id="fl-faq-h" className="fl-h3">
              Questions
            </h2>
            {FAQS.map((f, i) => {
              const open = openFaq === i;
              return (
                <div key={f.q} className="fl-faq__item">
                  <h3 className="fl-faq__q">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`${faqId}-a${i}`}
                      id={`${faqId}-q${i}`}
                      onClick={() => setOpenFaq(open ? -1 : i)}
                    >
                      {f.q}
                    </button>
                  </h3>
                  <div id={`${faqId}-a${i}`} role="region" aria-labelledby={`${faqId}-q${i}`} hidden={!open} className="fl-faq__a">
                    <p>{f.a}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 7 · CLOSE: the composer again, the sentence still in it */}
        <section id="start" data-sc-act="pin" data-sc-span="1.2" aria-labelledby="fl-close-h">
          <div data-sc-stage className="fl-close">
            <div className="fl-close__inner" data-sc-cue="0 1 0 0">
              <h2 id="fl-close-h" className="fl-close__h">
                What should we make?
              </h2>
              <form className="fl-composer fl-composer--close" onSubmit={start}>
                <label htmlFor="fl-intent-close" className="sr-only">
                  Describe what to build
                </label>
                <textarea
                  id="fl-intent-close"
                  className="fl-composer__input"
                  rows={2}
                  maxLength={160}
                  value={intent}
                  onChange={(e) => setIntent(e.target.value)}
                  placeholder="Ask anything, or describe what to build"
                />
                <div className="fl-composer__row">
                  <span className="fl-composer__hint">10 free credits. Your first build is free.</span>
                  <button type="submit" className="fl-btn fl-btn--accent">
                    Start building
                  </button>
                </div>
              </form>
              <p className="fl-close__alt">
                Have an account?{" "}
                <Link to="/login" className="fl-link">
                  Sign in
                </Link>
              </p>
            </div>
            <footer className="fl-foot">
              <span>© {new Date().getFullYear()} Forge AI</span>
              <nav aria-label="Legal" className="fl-foot__nav">
                <Link to="/docs">Docs</Link>
                <Link to="/privacy">Privacy</Link>
                <Link to="/terms">Terms</Link>
              </nav>
            </footer>
          </div>
        </section>
      </main>
      {/* The shell's confirm dialog, for the high-risk sample gate. */}
      <ConfirmDialogHost />
    </div>
  );
}
