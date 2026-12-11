import { blankKey } from "./data";
import { applyFilters, filterPredicate } from "./filters";
import type { Chart, Filter, Row } from "./types";

/**
 * A cross-filter picked in one chart. `from` is the id of the chart the click
 * came from: that chart keeps its own rows on screen (dimmed) so more values
 * can be picked from it, while every other chart is filtered by it.
 *
 * `filters` is the same pick expressed as a whole filter set — a scorecard set
 * to `own` carries its chips instead of one field value, so clicking it applies
 * that combination everywhere.
 */
export interface Focus {
  field: string;
  values: string[];
  from?: string;
  filters?: Filter[];
  /** Readable summary of `filters`, used by the focus chip. */
  label?: string;
}

export function matchesFocus(row: Row, focus: Focus): boolean {
  if (focus.filters) {
    for (const f of focus.filters) {
      const keep = filterPredicate(f);
      if (keep && !keep(row)) return false;
    }
    return true;
  }
  const value = blankKey(row[focus.field]);
  return focus.values.some((v) => blankKey(v) === value);
}

/**
 * Rows a chart should draw.
 *
 * Every focus applies, except a focus that was picked in this very chart — a
 * table or bar must keep its own values visible, otherwise the second value
 * could never be clicked. Charts that merely share the same dimension are NOT
 * exempt: only the chart the click came from keeps its rows.
 */
export function rowsForChart(rows: Row[], focuses: Focus[], chart: Pick<Chart, "id">): Row[] {
  const applying = focuses.filter((f) => !f.from || f.from !== chart.id);
  if (!applying.length) return rows;
  return rows.filter((row) => applying.every((f) => matchesFocus(row, f)));
}

/** Adds or removes one value; `additive` keeps the values already picked. */
export function toggleFocus(
  prev: Focus[],
  field: string,
  value: string,
  opts: { additive?: boolean; from?: string } = {},
): Focus[] {
  const index = prev.findIndex((f) => f.field === field);
  const current = index >= 0 ? prev[index] : null;
  const from = opts.from ?? current?.from;

  if (!current) return [...prev, { field, values: [value], from }];

  if (!opts.additive) {
    const same = current.values.length === 1 && blankKey(current.values[0]) === blankKey(value);
    if (same) return prev.filter((_, i) => i !== index);
    return prev.map((f, i) => (i === index ? { field, values: [value], from } : f));
  }

  const exists = current.values.some((v) => blankKey(v) === blankKey(value));
  const values = exists
    ? current.values.filter((v) => blankKey(v) !== blankKey(value))
    : [...current.values, value];
  if (!values.length) return prev.filter((_, i) => i !== index);
  return prev.map((f, i) => (i === index ? { field, values, from } : f));
}

/** Field key a card's own filter set uses in the focus list. */
export function cardFocusKey(chartId: string): string {
  return `card:${chartId}`;
}

/** A readable one-line summary of a filter set, e.g. `Region: West, East`. */
export function describeFilters(filters: Filter[] | undefined): string {
  const parts: string[] = [];
  for (const f of filters ?? []) {
    if (f.values?.length) {
      const shown = f.values.slice(0, 2).map((v) => (v === "" ? "(blank)" : v)).join(", ");
      parts.push(`${f.field}: ${shown}${f.values.length > 2 ? ` +${f.values.length - 2}` : ""}`);
      continue;
    }
    const lo = f.min ?? "";
    const hi = f.max ?? "";
    if (lo || hi) parts.push(`${f.field}: ${lo || "…"} – ${hi || "…"}`);
    else if (f.blank) parts.push(`${f.field}: (blank)`);
  }
  return parts.join(" · ");
}

/**
 * Picks a card's own filter set, or clears it when the same card is picked again.
 *
 * Only one card pick can be live at a time. Each one is a whole filter set, so
 * two of them would AND together and, with any overlap in their fields, empty
 * every chart on the page. Picking a second card replaces the first instead.
 */
export function toggleCardFocus(prev: Focus[], chart: Pick<Chart, "id" | "filters">): Focus[] {
  const key = cardFocusKey(chart.id);
  const withoutCards = prev.filter((f) => !f.filters);
  if (prev.some((f) => f.field === key)) return withoutCards;
  const filters = chart.filters ?? [];
  const label = describeFilters(filters);
  if (!label) return prev;
  return [...withoutCards, { field: key, values: [], from: chart.id, filters, label }];
}

/**
 * Rows a chart draws when it may own its filter chips.
 *
 * A card set to `own` drops the page chips but keeps the header date window and
 * every cross-filter pick: "this month" as a card filter must not also silence
 * the drill-down the user just clicked. Charts on `inherit` are untouched, so a
 * board saved before per-card filters behaves exactly as it did.
 *
 * A pick that *is* another card's filter set is skipped for `own` cards: they
 * already read `base` plus their own chips, so two card filter sets would
 * silently overrule each other.
 */
export function rowsForChartWithBase(
  base: Row[],
  pageRows: Row[],
  focuses: Focus[],
  chart: Pick<Chart, "id" | "filterMode" | "filters">,
): Row[] {
  const own = chart.filterMode === "own";
  const rows = own ? applyFilters(base, chart.filters ?? []) : pageRows;
  return rowsForChart(rows, own ? focuses.filter((f) => !f.filters) : focuses, chart);
}
