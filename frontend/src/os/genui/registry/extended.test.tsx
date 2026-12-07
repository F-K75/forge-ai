/**
 * Behaviour tests for the 22 core components added to the catalog (31 → 53
 * core). Rendering, a11y and catalog validity of every sample are covered by
 * registry.test.tsx; this file checks interaction, two-way binding and
 * escaping.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { useState, type ReactNode } from "react"
import type { A2UIComponent, AttachmentRef, JsonObject } from "../../contracts"
import { validateComponent } from "../../validate"
import { setAt } from "../binding"
import { DEFAULT_GENUI_CONTEXT, GenUIContext } from "../context"
import { createRenderContext } from "../renderContext"
import { surfaceToText } from "../surfaceText"
import { resolveComponent } from "./index"
import { CORE_SAMPLES, type ComponentSample } from "./samples"

afterEach(cleanup)

function Harness({
  sample,
  onDispatch,
  upload,
}: {
  sample: ComponentSample
  onDispatch?: (...args: unknown[]) => void
  upload?: (file: File) => Promise<AttachmentRef>
}) {
  const [model, setModel] = useState<JsonObject>(sample.dataModel ?? {})
  const byId = Object.fromEntries(sample.components.map((c) => [c.id, c]))
  const renderNode = (id: string, scope: string | null, key: string): ReactNode => {
    const node = byId[id] as A2UIComponent | undefined
    const entry = node ? resolveComponent(node.component) : null
    if (!node || !entry || entry.kind !== "core") return null
    const ctx = createRenderContext({
      surfaceId: "s",
      dataModel: model,
      scope,
      renderChild: renderNode,
      dispatch: (action, binding, extra, hint) => onDispatch?.(action, binding, extra, hint),
      write: (pointer, value) => setModel((m) => setAt(m, pointer, value)),
    })
    return <entry.Component key={key} node={node} ctx={ctx} />
  }
  return (
    <GenUIContext.Provider value={{ ...DEFAULT_GENUI_CONTEXT, uploadAttachment: upload }}>
      <main>
        {renderNode("root", null, "root")}
        <output data-testid="model">{JSON.stringify(model)}</output>
      </main>
    </GenUIContext.Provider>
  )
}

const one = (component: A2UIComponent, dataModel?: JsonObject): ComponentSample => ({ components: [component], dataModel })
const show = (name: string, extra: Partial<Parameters<typeof Harness>[0]> = {}) =>
  render(<Harness sample={CORE_SAMPLES[name]} {...extra} />)
const model = () => JSON.parse(screen.getByTestId("model").textContent ?? "{}")

describe("layout and display", () => {
  it("Accordion toggles sections and only renders open children", () => {
    show("Accordion")
    const details = screen.getByRole("button", { name: "Details" })
    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-expanded", "true")
    expect(details).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("Details panel")).toBeNull()
    fireEvent.click(details)
    expect(details).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("region", { name: "Details" })).toHaveTextContent("Details panel")
  })

  it("Stepper marks the current step and announces statuses", () => {
    show("Stepper")
    const items = screen.getAllByRole("listitem")
    expect(items[1]).toHaveAttribute("aria-current", "step")
    expect(items[0]).toHaveTextContent("Completed")
    expect(items[2]).toHaveTextContent("Not started")
  })

  it("KeyValueGrid renders bound items and drops malformed ones", () => {
    render(
      <Harness
        sample={one({ id: "root", component: "KeyValueGrid", items: { "@path": "/f" } }, { f: [{ key: "A", value: "1" }, "junk", null, { key: "B", value: "2" }] })}
      />
    )
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["A", "B"])
  })

  it("StatCard shows value, trend and a labelled sparkline", () => {
    show("StatCard")
    expect(screen.getByText("12,480")).toBeInTheDocument()
    expect(screen.getByText("Up")).toHaveClass("sr-only")
    expect(screen.getByRole("img", { name: /Weekly active users trend: 7 points, low 3, high 12, latest 12/ })).toBeInTheDocument()
  })

  it("ProgressRing and Gauge expose their values", () => {
    show("ProgressRing")
    expect(screen.getByRole("progressbar", { name: "Tests passing" })).toHaveAttribute("aria-valuenow", "42")
    expect(screen.getByText("84%")).toBeInTheDocument()
    cleanup()
    show("Gauge")
    const meter = screen.getByRole("meter", { name: "CPU" })
    expect(meter).toHaveAttribute("aria-valuenow", "76")
    expect(meter).toHaveAttribute("aria-valuetext", "76 %")
    expect(within(meter).getByText("76 %")).toHaveClass("text-warn")
  })

  it("Gauge clamps out-of-range values and flips thresholds when lower is worse", () => {
    render(
      <Harness
        sample={one({ id: "root", component: "Gauge", label: "Battery", value: 5, min: 0, max: 100, warning: 30, critical: 10, higherIsWorse: false })}
      />
    )
    expect(screen.getByText("5")).toHaveClass("text-error")
    cleanup()
    render(<Harness sample={one({ id: "root", component: "Gauge", label: "Load", value: 500, min: 0, max: 100 })} />)
    expect(screen.getByRole("meter", { name: "Load" })).toHaveAttribute("aria-valuenow", "100")
  })

  it("AvatarGroup shows initials, presence and an overflow count", () => {
    show("AvatarGroup")
    expect(screen.getByText("AL")).toBeInTheDocument()
    expect(screen.getByText("Ada Lovelace, Architect, online")).toBeInTheDocument()
    expect(screen.getByText("+1")).toBeInTheDocument()
    expect(screen.queryByText("Linus")).toBeNull()
  })

  it("EmptyState dispatches its action", () => {
    const onDispatch = vi.fn()
    show("EmptyState", { onDispatch })
    fireEvent.click(screen.getByRole("button", { name: "Start run" }))
    expect(onDispatch).toHaveBeenCalledWith({ event: { name: "run.start" } }, expect.anything(), undefined, { label: "Start run" })
  })

  it("Kanban renders labelled columns with card counts", () => {
    show("Kanban")
    const todo = screen.getByRole("group", { name: "To do" })
    expect(within(todo).getByText("Write spec")).toBeInTheDocument()
    expect(within(todo).getByText("1")).toBeInTheDocument()
    expect(within(screen.getByRole("group", { name: "Done" })).getByText("GitHub Actions")).toBeInTheDocument()
  })

  it("Tree nests by depth and collapses folders", () => {
    show("Tree")
    const src = screen.getByRole("button", { name: /src/ })
    expect(src).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("app.ts")).toBeInTheDocument()
    fireEvent.click(src)
    expect(screen.queryByText("app.ts")).toBeNull()
    expect(screen.getByText("README.md")).toBeInTheDocument()
  })

  it("Calendar lays out the month and writes the selected day", () => {
    show("Calendar")
    expect(screen.getByRole("table", { name: "March 2026" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Tuesday, March 10, 2026, 1 event" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByText("Launch")).toBeInTheDocument()
    // March 2026 starts on a Sunday and has 31 days.
    expect(screen.getAllByRole("button")).toHaveLength(31)
    fireEvent.click(screen.getByRole("button", { name: "Saturday, March 21, 2026" }))
    expect(model().day).toBe("2026-03-21")
  })

  it("Calendar is one tab stop with arrow-key movement between days", () => {
    show("Calendar")
    const tabbable = screen.getAllByRole("button").filter((b) => b.tabIndex === 0)
    expect(tabbable).toHaveLength(1)
    expect(tabbable[0]).toHaveAccessibleName("Tuesday, March 10, 2026, 1 event")
    tabbable[0].focus()
    fireEvent.keyDown(tabbable[0], { key: "ArrowRight" })
    expect(document.activeElement).toHaveAccessibleName(/^Wednesday, March 11, 2026/)
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    expect(document.activeElement).toHaveAccessibleName(/^Wednesday, March 18, 2026/)
    fireEvent.keyDown(document.activeElement!, { key: "Home" })
    expect(document.activeElement).toHaveAccessibleName(/^Sunday, March 15, 2026/)
  })
})

describe("visualisation", () => {
  it("Heatmap renders a labelled table with empty cells as dashes", () => {
    show("Heatmap")
    const table = screen.getByRole("table", { name: "Errors by hour" })
    expect(within(table).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["09", "10", "11"])
    expect(within(table).getByRole("rowheader", { name: "Tue" })).toBeInTheDocument()
    expect(within(table).getByText("9")).toBeInTheDocument()
    expect(within(table).getByText("—")).toBeInTheDocument()
  })

  it("Treemap sizes tiles by share", () => {
    show("Treemap")
    const tiles = within(screen.getByRole("list", { name: "Spend by team" })).getAllByRole("listitem")
    expect(tiles).toHaveLength(3)
    expect(tiles[0]).toHaveAttribute("title", "Platform: 50 (50%)")
    expect(tiles[0].style.width).toBe("50%")
  })

  it("Funnel shows stage-to-stage conversion", () => {
    show("Funnel")
    expect(screen.getByText("(25%)")).toBeInTheDocument()
    expect(screen.getByText("(40%)")).toBeInTheDocument()
  })

  it("DiffView computes a line diff and renders it as text", () => {
    show("DiffView")
    expect(screen.getByText("- b: 2")).toBeInTheDocument()
    expect(screen.getByText("+ b: 20")).toBeInTheDocument()
    expect(screen.getByText("+ d: 4")).toBeInTheDocument()
    expect(screen.getByText("(2 lines added, 1 removed)", { exact: false })).toBeInTheDocument()
    cleanup()
    const { container } = render(
      <Harness sample={one({ id: "root", component: "DiffView", before: "x", after: '<img src=x onerror="alert(1)">' })} />
    )
    expect(container.querySelector("img")).toBeNull()
    expect(screen.getByText('+ <img src=x onerror="alert(1)">')).toBeInTheDocument()
  })

  it("DiffView collapses long unchanged runs", () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n")
    const after = before.replace("line 15", "line fifteen")
    render(<Harness sample={one({ id: "root", component: "DiffView", before, after, context: 1 })} />)
    expect(screen.getByText("⋯ 14 unchanged lines")).toBeInTheDocument()
    expect(screen.getByText("⋯ 13 unchanged lines")).toBeInTheDocument()
    expect(screen.getByText("+ line fifteen")).toBeInTheDocument()
  })
})

describe("inputs (two-way binding)", () => {
  it("DatePicker writes valid dates only", () => {
    show("DatePicker")
    const input = screen.getByLabelText("Start date")
    expect(input).toHaveValue("2026-02-01")
    expect(input).toHaveAttribute("min", "2026-01-01")
    fireEvent.change(input, { target: { value: "2026-05-04" } })
    expect(model().start).toBe("2026-05-04")
  })

  it("Slider writes numbers and clamps bound values", () => {
    show("Slider")
    const slider = screen.getByRole("slider", { name: "Budget" })
    expect(slider).toHaveAttribute("aria-valuetext", "300 USD")
    fireEvent.change(slider, { target: { value: "650" } })
    expect(model().budget).toBe(650)
    cleanup()
    render(<Harness sample={one({ id: "root", component: "Slider", label: "N", value: { "@path": "/n" }, min: 0, max: 10 }, { n: 99 })} />)
    expect(screen.getByRole("slider", { name: "N" })).toHaveValue("10")
  })

  it("RadioGroup writes the chosen option", () => {
    show("RadioGroup")
    expect(screen.getByRole("group", { name: "Plan" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Free" })).toBeChecked()
    const pro = screen.getByRole("radio", { name: /Pro/ })
    expect(pro).toHaveAccessibleDescription("Team features")
    fireEvent.click(pro)
    expect(model().plan).toBe("pro")
  })

  it("MultiSelect writes an ordered array and enforces maxSelected", () => {
    show("MultiSelect")
    fireEvent.click(screen.getByRole("checkbox", { name: "Push" }))
    expect(model().channels).toEqual(["email", "push"])
    expect(screen.getByRole("checkbox", { name: "SMS" })).toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: "Email" }))
    expect(model().channels).toEqual(["push"])
    expect(screen.getByRole("checkbox", { name: "SMS" })).toBeEnabled()
  })

  it("TagInput adds, de-duplicates, removes and caps tags", () => {
    show("TagInput")
    const input = screen.getByLabelText("Labels")
    fireEvent.change(input, { target: { value: "  infra " } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(model().tags).toEqual(["urgent", "infra"])
    fireEvent.change(input, { target: { value: "urgent," } })
    expect(model().tags).toEqual(["urgent", "infra"])
    fireEvent.click(screen.getByRole("button", { name: "Remove urgent" }))
    expect(model().tags).toEqual(["infra"])
    fireEvent.keyDown(input, { key: "Backspace" })
    expect(model().tags).toEqual([])
    for (const t of ["a", "b", "c", "d"]) {
      fireEvent.change(input, { target: { value: t } })
      fireEvent.keyDown(input, { key: "Enter" })
    }
    expect(model().tags).toEqual(["a", "b", "c"])
    expect(input).toBeDisabled()
  })

  it("Rating writes the chosen score and has a read-only mode", () => {
    show("Rating")
    expect(screen.getByRole("radio", { name: "3 stars" })).toBeChecked()
    fireEvent.click(screen.getByRole("radio", { name: "5 stars" }))
    expect(model().score).toBe(5)
    cleanup()
    render(<Harness sample={one({ id: "root", component: "Rating", label: "Avg", value: { "@path": "/s" }, readOnly: true }, { s: 4 })} />)
    expect(screen.getByRole("img", { name: "4 out of 5" })).toBeInTheDocument()
    expect(screen.queryByRole("radio")).toBeNull()
  })

  it("FileDropzone uploads accepted files through the attachments API and writes the refs", async () => {
    const upload = vi.fn(async (file: File): Promise<AttachmentRef> => ({
      id: `att_${file.name}`,
      name: file.name,
      mime_type: "text/csv",
      size_bytes: file.size,
      kind: "dataset",
    }))
    show("FileDropzone", { upload })
    const input = screen.getByLabelText("Dataset") as HTMLInputElement
    expect(input.accept).toBe(".csv,.tsv,.json")
    const good = new File(["a,b\n1,2"], "sales.csv", { type: "text/csv" })
    const bad = new File(["MZ"], "tool.exe", { type: "application/octet-stream" })
    await act(async () => {
      fireEvent.change(input, { target: { files: [bad, good] } })
    })
    expect(upload).toHaveBeenCalledTimes(1)
    expect(upload.mock.calls[0][0].name).toBe("sales.csv")
    expect(model().files).toEqual([{ id: "att_sales.csv", name: "sales.csv", mime_type: "text/csv", size_bytes: 7, kind: "dataset" }])
    expect(screen.getByRole("alert")).toHaveTextContent("tool.exe: this file type isn't accepted here.")
    expect(screen.getByText("1 file attached")).toHaveAttribute("role", "status")
    fireEvent.click(screen.getByRole("button", { name: "Remove sales.csv" }))
    expect(model().files).toEqual([])
  })

  it("FileDropzone reports failed uploads and respects maxFiles", async () => {
    const upload = vi.fn(async () => {
      throw new Error("boom")
    })
    show("FileDropzone", { upload })
    const input = screen.getByLabelText("Dataset")
    const files = ["a.csv", "b.csv", "c.csv"].map((n) => new File(["x"], n))
    await act(async () => {
      fireEvent.change(input, { target: { files } })
    })
    expect(upload).toHaveBeenCalledTimes(2)
    expect(screen.getByRole("alert")).toHaveTextContent("couldn't be uploaded")
    expect(model().files).toEqual([])
  })
})

describe("catalog strictness and text fallback", () => {
  it("rejects style, URL and unknown props on the new components", () => {
    expect(validateComponent({ id: "x", component: "AvatarGroup", people: [{ name: "A", imageUrl: "https://e.x/a.png" }] }).errors).not.toEqual([])
    expect(validateComponent({ id: "x", component: "Gauge", label: "x", value: 1, min: 0, max: 1, style: "color:red" }).errors).not.toEqual([])
    expect(validateComponent({ id: "x", component: "Calendar", month: "2026-13" }).errors).not.toEqual([])
    expect(validateComponent({ id: "x", component: "FileDropzone", label: "x", value: { "@path": "/f" }, accept: ["exe"] }).errors).not.toEqual([])
    expect(validateComponent({ id: "x", component: "Tree", nodes: [{ label: "a", depth: 13 }] }).errors).not.toEqual([])
  })

  it("surfaceToText walks Accordion sections and summarises the new components", () => {
    const comps = Object.fromEntries(
      [
        { id: "root", component: "Column", children: ["acc", "stat", "steps", "kb"] },
        { id: "acc", component: "Accordion", sections: [{ title: "More", child: "inner" }] },
        { id: "inner", component: "Text", text: "Hidden detail" },
        { id: "stat", component: "StatCard", label: "MAU", value: "12k", delta: "+3%" },
        { id: "steps", component: "Stepper", steps: [{ label: "Plan", status: "complete" }, { label: "Ship", status: "current" }] },
        { id: "kb", component: "Kanban", columns: [{ title: "To do", cards: [{ title: "Spec" }] }] },
      ].map((c) => [c.id, c as A2UIComponent])
    )
    const text = surfaceToText(comps, {})
    expect(text.split("\n")).toEqual(["More", "Hidden detail", "MAU: 12k (+3%)", "[x] Plan", "[>] Ship", "To do: Spec"])
  })
})
