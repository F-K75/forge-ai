import { afterEach, describe, expect, it, vi } from "vitest";
import { subscribeAguiStream, type AGUIEvent } from "./kernelApi";

function sseBody(events: Array<Partial<AGUIEvent>>): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const text = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
  return new ReadableStream({
    start(controller) {
      controller.enqueue(enc.encode(text));
      controller.close();
    },
  });
}

function ev(event_id: number, kernel_event: string, fallback_id?: string): Partial<AGUIEvent> {
  return {
    event_id,
    agui_type: "CUSTOM",
    kernel_event,
    project_id: "p1",
    run_id: "r1",
    payload: {},
    timestamp: "2026-12-07T00:00:00Z",
    ...(fallback_id ? { fallback_id } : {}),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("subscribeAguiStream outage events", () => {
  it("delivers fallback events, dedupes them by fallback_id, and keeps later real events", async () => {
    const body = sseBody([
      ev(1, "a"),
      ev(1, "outage-1", "fb:w1:1"),
      ev(1, "outage-1-dup", "fb:w1:1"),
      ev(1, "outage-2", "fb:w1:2"),
      ev(1, "stale"),
      ev(2, "b"),
    ]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200 })));

    const seen: string[] = [];
    const stop = subscribeAguiStream("p1", "r1", (e) => seen.push(e.kernel_event));
    await vi.waitFor(() => expect(seen).toContain("b"));
    stop();

    expect(seen).toEqual(["a", "outage-1", "outage-2", "b"]);
  });
});
