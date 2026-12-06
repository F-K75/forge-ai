import { useEffect, useState } from "react";

/**
 * The one map from landing planes to real product captures.
 *
 * Captures (stills, alpha UI planes, screen recordings) live in
 * public/brand/capture/ and are listed in public/brand/capture/manifest.json.
 * Until a capture is listed there, its plane renders the live fallback: the
 * same window drawn by Forge's own A2UI catalog from sample data. Swapping in
 * a capture changes pixels, never layout, so every plane keeps the same box.
 */
export type CaptureKey =
  | "os-home" // far plane of the hero: the shell at rest
  | "window-agents" // mid plane: the agent org window
  | "window-tasks" // mid plane: task list
  | "window-diff" // mid plane: a change under review
  | "window-approval" // near plane: the approval gate
  | "assembly"; // optional screen recording of windows opening around a prompt

export const CAPTURE_DIR = "/brand/capture";

export const CAPTURES: Record<CaptureKey, { file: string; alt: string }> = {
  "os-home": { file: `${CAPTURE_DIR}/os-home.webp`, alt: "The Forge OS shell with its composer" },
  "window-agents": { file: `${CAPTURE_DIR}/window-agents.webp`, alt: "Forge agent org window" },
  "window-tasks": { file: `${CAPTURE_DIR}/window-tasks.webp`, alt: "Forge task list window" },
  "window-diff": { file: `${CAPTURE_DIR}/window-diff.webp`, alt: "A change under review in Forge" },
  "window-approval": { file: `${CAPTURE_DIR}/window-approval.webp`, alt: "Forge approval gate" },
  assembly: { file: `${CAPTURE_DIR}/assembly.mp4`, alt: "Windows opening around a prompt in Forge OS" },
};

type ManifestEntry = Record<string, unknown>;

/** Accepts `[...]`, `{assets: [...]}` or `{files: [...]}`, entries keyed by id/key/name or by file name. */
export function parseManifest(json: unknown): Partial<Record<CaptureKey, string>> {
  const list: unknown = Array.isArray(json)
    ? json
    : json && typeof json === "object"
      ? ((json as Record<string, unknown>).assets ?? (json as Record<string, unknown>).files)
      : null;
  if (!Array.isArray(list)) return {};
  const keys = Object.keys(CAPTURES) as CaptureKey[];
  const out: Partial<Record<CaptureKey, string>> = {};
  for (const raw of list as ManifestEntry[]) {
    if (!raw || typeof raw !== "object") continue;
    const file = [raw.file, raw.path, raw.src, raw.url].find((v) => typeof v === "string") as string | undefined;
    const id = [raw.id, raw.key, raw.name].find((v) => typeof v === "string") as string | undefined;
    const base = file ? file.split("/").pop()!.replace(/\.[a-z0-9]+$/i, "") : undefined;
    const key = keys.find((k) => k === id || k === base);
    if (!key || !file) continue;
    out[key] = file.startsWith("/") || /^https?:/.test(file) ? file : `${CAPTURE_DIR}/${file}`;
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
