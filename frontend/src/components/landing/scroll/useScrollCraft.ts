import { useEffect, useLayoutEffect, type RefObject } from "react";
import engineCss from "../../../vendor/scrollcraft/scrollcraft.css?inline";

interface ScrollCraftInstance {
  destroy: () => void;
  layout: () => void;
}
declare global {
  interface Window {
    ScrollCraft?: { mount: (root: Element) => ScrollCraftInstance; instances: ScrollCraftInstance[] };
  }
}

const STYLE_ID = "scrollcraft-engine-css";

/**
 * Loads the unmodified scrollcraft engine for the lifetime of the landing page.
 * Its stylesheet themes global browser surfaces (body, selection, scrollbar), so
 * it is injected while the page is mounted and removed when the visitor moves
 * on to the app, rather than imported globally.
 */
export function useScrollCraft(root: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = engineCss;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);

  useEffect(() => {
    // The engine reads matchMedia at load; environments without it (jsdom) get
    // the static page, which is also the reduced-motion composition.
    if (typeof window.matchMedia !== "function" || typeof window.IntersectionObserver !== "function") return;
    let instance: ScrollCraftInstance | null = null;
    let cancelled = false;
    import("../../../vendor/scrollcraft/scrollcraft.js")
      .then(() => {
        if (cancelled || !root.current || !window.ScrollCraft) return;
        instance = window.ScrollCraft.mount(root.current);
        // Fonts change line boxes; re-measure once they are in.
        document.fonts?.ready.then(() => instance?.layout());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      instance?.destroy();
      document.documentElement.classList.remove("sc-ready");
    };
  }, [root]);
}
