import { describe, expect, it } from "vitest"
import { render, screen, within } from "@testing-library/react"
import { ComparisonTable, DataTable, chartValueKind } from "./data"
import { formatCompact, formatCurrency, formatNumber, inferNumberKind } from "./format"
import { cellText, formatUsd } from "./styles"
import type { CoreComponentProps } from "./types"

// QA polish: generated tables/charts showed raw numbers ("1600000", "$1520000.00").
describe("number formatting", () => {
  it("groups plain numbers and trims fractions", () => {
    expect(formatNumber(1600000)).toBe("1,600,000")
    expect(formatNumber(7222750.5)).toBe("7,222,750.5")
    expect(formatNumber(0.123456)).toBe("0.1235")
    expect(cellText(1600000)).toBe("1,600,000")
  })

  it("formats currency with grouping, no cents on large whole amounts", () => {
    expect(formatCurrency(1520000)).toBe("$1,520,000")
    expect(formatCurrency(3)).toBe("$3.00")
    expect(formatCurrency(0.15)).toBe("$0.15")
    expect(formatCurrency(-42.5)).toBe("-$42.50")
    expect(formatUsd(1520000)).toBe("$1,520,000.00")
  })

  it("compacts axis ticks", () => {
    expect(formatCompact(1600000)).toBe("1.6M")
    expect(formatCompact(2400000, "currency")).toBe("$2.4M")
    expect(formatCompact(800)).toBe("800")
  })

  it("infers currency from labels", () => {
    expect(inferNumberKind("Input $ / 1M tokens")).toBe("currency")
    expect(inferNumberKind("Cost (USD)")).toBe("currency")
    expect(inferNumberKind("deals")).toBe("number")
    expect(chartValueKind([{ key: "cost_usd", label: "Spend" }], "")).toBe("currency")
    expect(chartValueKind([{ key: "revenue" }, { key: "deals" }], "")).toBe("number")
  })
})

function ctxFor(data: Record<string, unknown>): CoreComponentProps["ctx"] {
  const read = (v: unknown) => (v && typeof v === "object" && "@path" in (v as object) ? data[String((v as { "@path": string })["@path"]).slice(1)] : v)
  return {
    str: (v: unknown) => String(read(v) ?? ""),
    list: (v: unknown) => (Array.isArray(read(v)) ? (read(v) as unknown[]) : []),
    read,
  } as unknown as CoreComponentProps["ctx"]
}

describe("components use the formats", () => {
  it("DataTable formats number, currency and untyped numeric cells", () => {
    const node = {
      id: "t",
      component: "DataTable",
      columns: [
        { key: "region", label: "Region" },
        { key: "revenue", label: "Revenue", type: "number" },
        { key: "arr", label: "ARR", type: "currency" },
        { key: "deals", label: "Deals" },
      ],
      rows: { "@path": "/rows" },
    }
    render(<DataTable node={node as never} ctx={ctxFor({ rows: [{ region: "NA", revenue: 1600000, arr: 1520000, deals: 4200 }] })} />)
    const row = screen.getAllByRole("row")[1]!
    expect(within(row).getByText("1,600,000")).toBeInTheDocument()
    expect(within(row).getByText("$1,520,000")).toBeInTheDocument()
    expect(within(row).getByText("4,200")).toBeInTheDocument()
  })

  it("ComparisonTable formats price rows as currency", () => {
    const node = {
      id: "c",
      component: "ComparisonTable",
      subjects: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      rows: [
        { label: "Input $ / 1M tokens", values: [3, 0.15], better: "lower" },
        { label: "Context", values: [200000, 128000] },
      ],
    }
    render(<ComparisonTable node={node as never} ctx={ctxFor({})} />)
    expect(screen.getByText("$3.00")).toBeInTheDocument()
    expect(screen.getByText("$0.15")).toBeInTheDocument()
    expect(screen.getByText("200,000")).toBeInTheDocument()
  })
})
