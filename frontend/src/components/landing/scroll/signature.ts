import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * The signature move: the workspace assembles around the visitor's sentence.
 *
 * Page-local code, never the engine. It reads the `--sc-p` the engine writes on
 * each act and turns it into the values the CSS paints with:
 *   hero      --sink (windows fall back into the dark), --mx/--my (pointer depth)
 *   assemble  --e on every window (0 far away, 1 docked), --dock on the composer
 *   gateway   data-hop on the route (which protocol / provider is lit)
 *   govern    the run's current step, handed back to React (4 states only)
 * Each fixed stage publishes `data-sc-verify-state` with the rounded values that
 * actually paint, so the verification harness can see dead scroll.
 */

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const readP = (el: Element | null) => (el ? parseFloat((el as HTMLElement).style.getPropertyValue("--sc-p")) || 0 : 0);

/** Window docking schedule inside the assemble act: [start, end] in act progress. */
export const DOCK_WINDOWS: [number, number][] = [
  [0.2, 0.5],
  [0.28, 0.58],
  [0.36, 0.66],
  [0.44, 0.74],
];
export const SILENCE_END = 0.2;

export function assembleState(p: number) {
  const e = DOCK_WINDOWS.map(([a, b]) => easeOut((p - a) / (b - a)));
  const dock = easeOut((p - 0.16) / 0.42);
  const docked = e.filter((v) => v > 0.98).length;
  return { e, dock, docked };
}

export function runStep(p: number) {
  // Flow act progress: 0 when the section's top meets the viewport bottom.
  return p < 0.36 ? 0 : p < 0.46 ? 1 : p < 0.56 ? 2 : 3;
}

/** Smallest zoom the assembled workspace may use before overflow fades instead. */
export const MIN_DOCK_ZOOM = 0.7;

/** Zoom that fits content of natural height `need` into `avail` (both CSS px). */
export function dockZoom(avail: number, need: number, min = MIN_DOCK_ZOOM) {
  if (!(avail > 0) || !(need > 0)) return 1;
  return Math.max(min, Math.min(1, Math.floor((avail / need) * 100) / 100));
}

/**
 * Fits the assembled workspace into whatever stage the viewport leaves it.
 *
 * The windows' contents are real catalog components with fixed type sizes, so
 * on a short or narrow viewport (1366x768, 1280x800, a landscape tablet) they
 * are taller than their grid cells. Rather than cut them, the grid is measured
 * at its natural height once per resize and zoomed to fit. Zoom (not a
 * transform) so the grid lays out at the zoomed size and the fly-in
 * transforms keep working. Engines without `zoom` fall back to the fade mask.
 */
export function useDockFit(root: RefObject<HTMLElement | null>, deps: readonly unknown[]) {
  useLayoutEffect(() => {
    const grid = root.current?.querySelector<HTMLElement>(".fl-dockgrid");
    if (!grid || typeof window.matchMedia !== "function") return;
    const phone = window.matchMedia("(max-width: 600px)");
    const fit = () => {
      grid.style.setProperty("--fl-z", "1");
      grid.classList.add("fl-measure");
      // A few px of slack so the last line never sits in the fade mask.
      const need = grid.getBoundingClientRect().height + 6;
      grid.classList.remove("fl-measure");
      const avail = grid.getBoundingClientRect().height;
      const z = dockZoom(avail, need, phone.matches ? 0.86 : MIN_DOCK_ZOOM);
      grid.style.setProperty("--fl-z", String(z));
      grid.setAttribute("data-fl-zoom", String(z));
    };
    fit();
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fit);
    };
    // The engine sizes the pinned stage after mount; refit when the stage (not
    // the grid, which the measurement itself resizes) changes size.
    const stage = grid.parentElement;
    let lastW = -1;
    let lastH = -1;
    const ro =
      typeof ResizeObserver === "function" && stage
        ? new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            if (Math.abs(width - lastW) < 1 && Math.abs(height - lastH) < 1) return;
            lastW = width;
            lastH = height;
            onResize();
          })
        : null;
    if (stage) ro?.observe(stage);
    window.addEventListener("resize", onResize);
    document.fonts?.ready.then(onResize);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, ...deps]);
}

export function useSignature(
  root: RefObject<HTMLElement | null>,
  { onStep, onDocked }: { onStep: (step: number) => void; onDocked: (n: number) => void },
) {
  const cb = useRef({ onStep, onDocked });
  cb.current = { onStep, onDocked };

  useEffect(() => {
    const el = root.current;
    if (!el || typeof window.matchMedia !== "function") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const q = (s: string) => el.querySelector<HTMLElement>(s);
    const hero = q("[data-fl-hero]");
    const assemble = q("[data-fl-assemble]");
    const assembleStage = q("[data-fl-assemble] [data-sc-stage]");
    const panes = Array.from(el.querySelectorAll<HTMLElement>("[data-fl-pane]"));
    const composer = q("[data-fl-dock]");
    const govern = q("[data-fl-govern]");
    const gateway = q("[data-fl-gateway]");
    const gatewayStage = q("[data-fl-gateway] [data-sc-stage]");

    if (reduce) {
      // Static and still dimensional: the workspace is shown already assembled.
      panes.forEach((p) => p.style.setProperty("--e", "1"));
      composer?.style.setProperty("--dock", "1");
      assembleStage?.setAttribute("data-sc-verify-hold", "true");
      gateway?.setAttribute("data-hop", "all");
      cb.current.onStep(3);
      cb.current.onDocked(panes.length);
      return;
    }

    let mx = 0,
      my = 0,
      tx = 0,
      ty = 0;
    const onMove = (ev: PointerEvent) => {
      tx = (ev.clientX / window.innerWidth - 0.5) * 2;
      ty = (ev.clientY / window.innerHeight - 0.5) * 2;
    };
    if (fine) window.addEventListener("pointermove", onMove, { passive: true });

    let frame = 0;
    let lastStep = -1;
    let lastDocked = -1;
    let lastHop = "";
    const tick = () => {
      frame = requestAnimationFrame(tick);

      if (hero) {
        // Natural-flow hero: p is ~0.47 at load, 1 when it has left the top.
        const sink = easeOut((readP(hero) - 0.5) / 0.36);
        hero.style.setProperty("--sink", sink.toFixed(3));
        if (fine) {
          mx += (tx - mx) * 0.08;
          my += (ty - my) * 0.08;
          hero.style.setProperty("--mx", mx.toFixed(3));
          hero.style.setProperty("--my", my.toFixed(3));
        }
      }

      if (assemble) {
        const s = assembleState(readP(assemble));
        panes.forEach((pane, i) => pane.style.setProperty("--e", (s.e[i] ?? 1).toFixed(3)));
        composer?.style.setProperty("--dock", s.dock.toFixed(3));
        assembleStage?.setAttribute("data-sc-verify-state", `${s.dock.toFixed(2)}|${s.e.map((v) => v.toFixed(2)).join(",")}`);
        if (s.docked !== lastDocked) {
          lastDocked = s.docked;
          cb.current.onDocked(s.docked);
        }
      }

      if (govern) {
        const step = runStep(readP(govern));
        if (step !== lastStep) {
          lastStep = step;
          cb.current.onStep(step);
        }
      }

      if (gateway) {
        const p = readP(gateway);
        const hop = p < 0.12 ? "0" : p < 0.4 ? "1" : p < 0.7 ? "2" : "3";
        if (hop !== lastHop) {
          lastHop = hop;
          gateway.setAttribute("data-hop", hop);
        }
        gatewayStage?.setAttribute("data-sc-verify-state", `${hop}|${p.toFixed(2)}`);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, [root]);
}
