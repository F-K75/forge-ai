import { useEffect, useState } from "react";

/**
 * The one map from landing planes to real product captures.
 *
 * Captures live in public/brand/capture/ and are listed in its manifest.json
 * (see its README.md): real alpha planes with a transparent margin and no baked
 * shadow, so the page adds `filter: drop-shadow` itself. A plane is used once the
 * manifest lists its file; until then (or if the manifest fails to load) it
 * renders the live fallback, the same window drawn by Forge's own A2UI catalog.
 * Swapping changes pixels, never layout.
 */
export type CaptureKey =
  | "os-home" // far plane of the hero: tiled windows, the workspace at rest
  | "window-agents" // mid plane, left: Run 42 progress panel
  | "window-tasks" // mid plane, right: model comparison window
  | "window-diff" // mid plane, low left: chart surface
  | "window-approval"; // near plane: the approval card

export const CAPTURE_DIR = "/brand/capture";

export const CAPTURES: Record<CaptureKey, { file: string; alt: string }> = {
  "os-home": { file: "stills/desktop-tiled-windows-dark.webp", alt: "Three Forge OS windows tiled" },
  "window-agents": { file: "planes/window-run-42-dark.webp", alt: "Forge run progress panel" },
  "window-tasks": { file: "planes/window-model-comparison-dark.webp", alt: "Forge model comparison window" },
  "window-diff": { file: "planes/chart-surface-dark.webp", alt: "A chart surface Forge generated from a CSV" },
  "window-approval": { file: "planes/approval-card-high-risk-dark.webp", alt: "Forge approval card for a high-risk gate" },
};

const norm = (f: string) => f.replace(/^\/?(brand\/capture\/)?/, "");

/** Accepts `[...]` or `{assets: [...]}` (or `files`), entries carrying file/path/src. */
export function parseManifest(json: unknown): Partial<Record<CaptureKey, string>> {
  const list: unknown = Array.isArray(json)
    ? json
    : json && typeof json === "object"
      ? ((json as Record<string, unknown>).assets ?? (json as Record<string, unknown>).files)
      : null;
  if (!Array.isArray(list)) return {};
  const listed = new Set<string>();
  for (const raw of list as Record<string, unknown>[]) {
    const file = raw && typeof raw === "object" ? [raw.file, raw.path, raw.src].find((v) => typeof v === "string") : undefined;
    if (typeof file === "string") listed.add(norm(file));
  }
  const out: Partial<Record<CaptureKey, string>> = {};
  for (const [key, c] of Object.entries(CAPTURES) as [CaptureKey, { file: string }][]) {
    if (listed.has(c.file)) out[key] = `${CAPTURE_DIR}/${c.file}`;
  }
  return out;
}

/** Which captures exist. Empty until the manifest loads, and on any failure. */
export function useCaptures(): Partial<Record<CaptureKey, string>> {
  const [found, setFound] = useState<Partial<Record<CaptureKey, string>>>({});
  useEffect(() => {
    if (typeof fetch !== "function") return;
    let live = true;
    fetch(`${CAPTURE_DIR}/manifest.json`, { headers: { accept: "application/json" } })
      .then((r) => (r.ok && (r.headers.get("content-type") ?? "").includes("json") ? r.json() : null))
      .then((j) => live && j && setFound(parseManifest(j)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return found;
}
