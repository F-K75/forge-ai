import { cloneElement, type ReactElement } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>()
  return {
    ...actual,
    // jsdom has no layout: give the chart a fixed size.
    ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 600, height: 300 }),
  }
})

import ChartCanvas from "./ChartCanvas"

afterEach(cleanup)

const data = [
  { month: "Jan", revenue: 120000, deals: 12 },
  { month: "Feb", revenue: 150000, deals: 15 },
]

describe("ChartCanvas secondary axis", () => {
  it.each(["line", "bar", "area"])("draws a right axis for axis: right series (%s)", (kind) => {
    const { container } = render(
      <ChartCanvas kind={kind} data={data} x="month" series={[{ key: "revenue" }, { key: "deals", axis: "right" }]} />,
    )
    expect(container.querySelectorAll(".recharts-yAxis")).toHaveLength(2)
  })

  it("keeps one axis when no series asks for the right one", () => {
    const { container } = render(<ChartCanvas kind="line" data={data} x="month" series={[{ key: "revenue" }, { key: "deals" }]} />)
    expect(container.querySelectorAll(".recharts-yAxis")).toHaveLength(1)
  })
})
