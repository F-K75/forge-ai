import { afterEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { FORGE_CATALOG_ID, type A2UIServerMessage } from "../../contracts"
import { GenUIProvider } from "../GenUIProvider"
import { SurfaceView } from "../SurfaceView"
import { createSurfaceStore } from "../surfaceStore"
import { aggregateChart, filterRows } from "./datasetView"

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

afterEach(cleanup)

const ROWS = [
  { region: "NA", quarter: "Q1", revenue: 100 },
  { region: "NA", quarter: "Q2", revenue: 50 },
  { region: "EU", quarter: "Q1", revenue: 70 },
  { region: "APAC", quarter: "Q2", revenue: 20 },
]
const META = { filter_columns: { f_1: "region", f_2: "quarter" }, x: "region", series: ["revenue"], chart_agg: "sum" as const }

// QA S-4: data.analyze filters wrote /filters/* but nothing read them.
describe("datasetView", () => {
  it("passes everything through with no active filter", () => {
    expect(filterRows(ROWS, { search: "", f_1: "", f_2: "" }, META)).toBe(ROWS)
  })

  it("applies selects and search", () => {
    expect(filterRows(ROWS, { search: "", f_1: "NA", f_2: "" }, META)).toHaveLength(2)
    expect(filterRows(ROWS, { search: "", f_1: "NA", f_2: "Q2" }, META)).toEqual([ROWS[1]])
    expect(filterRows(ROWS, { search: "apa", f_1: "", f_2: "" }, META)).toEqual([ROWS[3]])
  })

  it("re-aggregates the chart in the server's category order", () => {
    const server = [{ region: "NA", revenue: 150 }, { region: "EU", revenue: 70 }, { region: "APAC", revenue: 20 }]
    expect(aggregateChart(server, filterRows(ROWS, { f_2: "Q2" }, META), META)).toEqual([
      { region: "NA", revenue: 50 },
      { region: "APAC", revenue: 20 },
    ])
    expect(aggregateChart(server, ROWS, { ...META, chart_agg: "count" })).toEqual([
      { region: "NA", count: 2 },
      { region: "EU", count: 1 },
      { region: "APAC", count: 1 },
    ])
  })

  it("a FilterBar select narrows the DataTable and the chart's data in a rendered surface", () => {
    const store = createSurfaceStore()
    const msg = {
      version: "1.0",
      createSurface: {
        surfaceId: "srf_ds",
        catalogId: FORGE_CATALOG_ID,
        components: [
          { id: "root", component: "Column", children: ["filters", "chart", "table"] },
          {
            id: "filters", component: "FilterBar",
            filters: [{ id: "f_1", label: "region", kind: "select", value: { "@path": "/filters/f_1" }, options: [{ value: "NA", label: "NA" }, { value: "EU", label: "EU" }] }],
          },
          { id: "chart", component: "Chart", kind: "bar", title: "Revenue", data: { "@path": "/chart" }, x: "region", series: [{ key: "revenue" }] },
          { id: "table", component: "DataTable", columns: [{ key: "region", label: "Region" }, { key: "revenue", label: "Revenue", type: "number" }], rows: { "@path": "/rows" } },
        ],
        dataModel: {
          rows: ROWS,
          chart: [{ region: "NA", revenue: 150 }, { region: "EU", revenue: 70 }, { region: "APAC", revenue: 20 }],
          filters: { search: "", f_1: "" },
          meta: META,
        },
      },
    } as unknown as A2UIServerMessage
    store.getState().applyMessage(msg)
    render(
      <GenUIProvider sessionId="ses_1" store={store}>
        <SurfaceView surfaceId="srf_ds" />
      </GenUIProvider>,
    )
    const table = () => screen.getByRole("region", { name: /Table with/ })
    expect(within(table()).getAllByRole("row")).toHaveLength(1 + 4)
    fireEvent.change(screen.getByLabelText("region"), { target: { value: "NA" } })
    expect(within(table()).getAllByRole("row")).toHaveLength(1 + 2)
    // The chart's accessible table mirrors the re-aggregated data.
    const chartTable = screen.getByRole("table", { name: "Revenue" })
    expect(within(chartTable).getAllByRole("row")).toHaveLength(1 + 1)
    expect(within(chartTable).getByText("150")).toBeInTheDocument()
  })

  it("a select filter lists \"All\" once, even when the options also carry an empty value", () => {
    const store = createSurfaceStore()
    store.getState().applyMessage({
      version: "1.0",
      createSurface: {
        surfaceId: "srf_all",
        catalogId: FORGE_CATALOG_ID,
        components: [
          {
            id: "root", component: "FilterBar",
            // Surfaces stored before the builder fix still carry their own "All".
            filters: [{ id: "f_1", label: "region", kind: "select", value: { "@path": "/filters/f_1" }, options: [{ value: "", label: "All" }, { value: "NA", label: "NA" }, { value: "EU", label: "EU" }] }],
          },
        ],
        dataModel: { filters: { f_1: "" } },
      },
    } as unknown as A2UIServerMessage)
    render(
      <GenUIProvider sessionId="ses_1" store={store}>
        <SurfaceView surfaceId="srf_all" />
      </GenUIProvider>,
    )
    const options = within(screen.getByLabelText("region")).getAllByRole("option")
    expect(options.map((o) => o.textContent)).toEqual(["All", "NA", "EU"])
  })
})
