/**
 * Number formatting for generated surfaces (tables, charts, comparisons).
 *
 * The catalog carries format hints where it has them (`DataTable.columns[].type`
 * = number | currency); everything else gets a sensible default inferred from
 * the column / row / series label. Output is plain text, never markup.
 */

const LOCALE = "en-US"

export type NumberKind = "number" | "currency"

const CURRENCY_HINT = /(\$|\busd\b|price|cost|spend|budget|amount|fee|revenue \(\$\)|\bmrr\b|\barr\b)/i

/** Infer currency from a label like "Input $ / 1M tokens" or "Cost (USD)". */
export function inferNumberKind(...labels: (string | null | undefined)[]): NumberKind {
  return labels.some((l) => typeof l === "string" && CURRENCY_HINT.test(l)) ? "currency" : "number"
}

/** 1600000 -> "1,600,000"; 0.123456 -> "0.1235"; 7222750.5 -> "7,222,750.5". */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—"
  const abs = Math.abs(value)
  return value.toLocaleString(LOCALE, { maximumFractionDigits: abs > 0 && abs < 1 ? 4 : 2 })
}

/** 1520000 -> "$1,520,000"; 3 -> "$3.00"; 0.15 -> "$0.15"; 0.0004 -> "$0.0004". */
export function formatCurrency(value: number, currency = "USD"): string {
  if (!Number.isFinite(value)) return "—"
  const abs = Math.abs(value)
  const whole = Number.isInteger(value) && abs >= 1000
  return value.toLocaleString(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : abs > 0 && abs < 1 ? 4 : 2,
  })
}

/** Axis ticks: 1600000 -> "1.6M", with "$" for currency. */
export function formatCompact(value: number, kind: NumberKind = "number"): string {
  if (!Number.isFinite(value)) return ""
  return value.toLocaleString(LOCALE, {
    notation: "compact",
    maximumFractionDigits: 1,
    ...(kind === "currency" ? { style: "currency", currency: "USD" } : {}),
  })
}

export function formatValue(value: number, kind: NumberKind): string {
  return kind === "currency" ? formatCurrency(value) : formatNumber(value)
}
