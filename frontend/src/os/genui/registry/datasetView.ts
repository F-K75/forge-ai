/**
 * Client-side filtering for data.analyze surfaces (`data.analyze.filter` is a
 * client-side action). The server's data model carries:
 *
 *   /rows                      embedded dataset rows (the DataTable source)
 *   /chart                     rows aggregated per category (the Chart source)
 *   /filters/{search,f_1,…}    FilterBar values
 *   /meta/filter_columns       {f_1: "region", …}: select filter -> column
 *   /meta/x, /meta/series      chart axes; /meta/chart_agg: sum | count | rows
 *
 * With no filter set (or no metadata) everything passes through unchanged.
 */

export type Row = Record<string, unknown>

export interface DatasetMeta {
  filter_columns?: Record<string, string>
  x?: string
  series?: string[]
  chart_agg?: "sum" | "count" | "rows"
}

export type FilterValues = Record<string, unknown>

function active(filters: FilterValues | null | undefined, meta: DatasetMeta | null | undefined): boolean {
  if (!filters || !meta?.filter_columns) return false
  if (typeof filters.search === "string" && filters.search.trim()) return true
  return Object.keys(meta.filter_columns).some((id) => typeof filters[id] === "string" && filters[id] !== "")
}

export function hasActiveFilters(filters: FilterValues | null | undefined, meta: DatasetMeta | null | undefined): boolean {
  return active(filters, meta)
}

export function filterRows(rows: Row[], filters: FilterValues | null | undefined, meta: DatasetMeta | null | undefined): Row[] {
  if (!active(filters, meta)) return rows
  const search = typeof filters!.search === "string" ? filters!.search.trim().toLowerCase() : ""
  const selects = Object.entries(meta!.filter_columns!)
    .map(([id, col]) => [col, filters![id]] as const)
    .filter((e): e is readonly [string, string] => typeof e[1] === "string" && e[1] !== "")
  return rows.filter((row) => {
    for (const [col, want] of selects) {
      const v = row[col]
      if ((v === null || v === undefined ? "" : String(v)) !== want) return false
    }
    if (search) {
      return Object.values(row).some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(search))
    }
    return true
  })
}

/** Re-aggregate chart rows from filtered rows, keeping the server's category order. */
export function aggregateChart(serverChart: Row[], rows: Row[], meta: DatasetMeta): Row[] {
  const x = meta.x
  if (!x) return serverChart
  const series = meta.series ?? []
  if (meta.chart_agg === "rows") {
    return rows.map((r, i) => ({ [x]: i + 1, ...Object.fromEntries(series.map((s) => [s, r[s]])) }))
  }
  const buckets = new Map<unknown, Row>()
  for (const row of rows) {
    const cat = row[x]
    if (cat === null || cat === undefined || cat === "") continue
    let b = buckets.get(cat)
    if (!b) {
      b = { [x]: cat }
      if (meta.chart_agg === "count") b.count = 0
      else for (const s of series) b[s] = 0
      buckets.set(cat, b)
    }
    if (meta.chart_agg === "count") b.count = (b.count as number) + 1
    else
      for (const s of series) {
        const v = row[s]
        if (typeof v === "number" && Number.isFinite(v)) b[s] = (b[s] as number) + v
      }
  }
  const order = serverChart.map((r) => r[x])
  const out: Row[] = []
  for (const cat of order) {
    const b = buckets.get(cat)
    if (b) {
      out.push(b)
      buckets.delete(cat)
    }
  }
  return [...out, ...buckets.values()]
}
