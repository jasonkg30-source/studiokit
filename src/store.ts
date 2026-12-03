import { useReducer, type Dispatch } from "react";
import type { Chart, ChartType, DataSource, Filter, Report, ReportPage } from "./types";

/**
 * Categorical palette. Hues alternate cool/warm (blue, amber, teal, violet, rose…) so the first
 * four slices of a pie stay unmistakable side by side; the old order put sky next to blue and
 * rose next to red, which read as one muddy band in a donut.
 */
export const PALETTE = ["#3b82f6", "#f59e0b", "#14b8a6", "#8b5cf6", "#f43f5e", "#06b6d4", "#84cc16", "#94a3b8"];

/** Palette every board created before 2026-12 carries verbatim. Used only to migrate. */
export const LEGACY_PALETTE = ["#2563eb", "#0ea5e9", "#14b8a6", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#64748b"];

/**
 * Boards store their palette per chart, so changing PALETTE alone would only restyle new charts.
 * Any chart still holding the untouched legacy palette is moved to the new one; a palette the user
 * edited by hand is left alone.
 */
export function upgradeReport(report: Report): Report {
  const pages = (report.pages ?? []).map((page) => {
    let changed = false;
    const charts = page.charts.map((chart) => {
      const same =
        chart.palette?.length === LEGACY_PALETTE.length &&
        chart.palette.every((c, i) => c.toLowerCase() === LEGACY_PALETTE[i]);
      if (!same) return chart;
      changed = true;
      return { ...chart, palette: [...PALETTE] };
    });
    return changed ? { ...page, charts } : page;
  });
  return { ...report, pages };
}

export function newChart(type: ChartType, partial: Partial<Chart> = {}): Chart {
  const base: Chart = {
    id: crypto.randomUUID(),
    type,
    title: defaultTitle(type),
    dimensions: [],
    metrics: [],
    width: 6,
    height: 320,
    showLegend: true,
    showGrid: true,
    palette: PALETTE,
    sort: "none",
    limit: type === "table" ? 20 : 12,
  };
  return { ...base, ...partial };
}

function defaultTitle(type: ChartType): string {
  return (
    {
      table: "Table",
      scorecard: "Scorecard",
      timeseries: "Time series",
      area: "Area chart",
      bar: "Bar chart",
      hbar: "Horizontal bars",
      stacked: "Stacked bars",
      pie: "Pie chart",
      donut: "Donut chart",
      scatter: "Scatter",
    } as Record<ChartType, string>
  )[type];
}

/** Build a first page that only references fields that actually exist in the source. */
function starterCharts(source: DataSource): Chart[] {
  const numeric = source.fields.filter((f) => f.type === "number");
  const dates = source.fields.filter((f) => f.type === "date");
  const strings = source.fields.filter((f) => f.type === "string");
  const primary = numeric[0]?.name;
  const secondary = numeric[1]?.name;
  const label = strings[0]?.name;
  const dateField = dates[0]?.name;

  const cards: Chart[] = [];
  if (primary) {
    cards.push(
      newChart("scorecard", {
        title: `Total ${primary.toLowerCase()}`,
        metrics: [{ field: primary, agg: "sum" }],
        width: 3,
        height: 150,
      }),
    );
  }
  cards.push(
    newChart("scorecard", {
      title: "Rows",
      metrics: [{ field: primary ?? source.fields[0].name, agg: "count" }],
      width: 3,
      height: 150,
    }),
  );
  if (secondary) {
    cards.push(
      newChart("scorecard", {
        title: `Total ${secondary.toLowerCase()}`,
        metrics: [{ field: secondary, agg: "sum" }],
        width: 3,
        height: 150,
      }),
    );
  }
  if (label) {
    cards.push(
      newChart("scorecard", {
        title: `Distinct ${label.toLowerCase()}`,
        metrics: [{ field: label, agg: "count_distinct" }],
        width: 3,
        height: 150,
      }),
    );
  }
  const cardWidth = cards.length ? Math.max(3, Math.floor(12 / cards.length)) : 3;
  cards.forEach((c) => (c.width = cardWidth));

  const charts: Chart[] = [...cards];
  if (dateField && primary) {
    charts.push(
      newChart("timeseries", {
        title: `${primary} over time`,
        dimensions: [dateField],
        metrics: [{ field: primary, agg: "sum" }],
        width: 8,
        height: 340,
        sort: "dim_asc",
        limit: 0,
      }),
    );
  }
  if (label && primary) {
    charts.push(
      newChart("bar", {
        title: `${primary} by ${label.toLowerCase()}`,
        dimensions: [label],
        metrics: [{ field: primary, agg: "sum" }],
        width: charts.length > cards.length ? 4 : 12,
        height: 340,
        sort: "metric_desc",
      }),
    );
  }
  return charts;
}

/** Sensible first selection for a newly added chart, based on the connected source. */
export function autofill(source: DataSource | null, type: ChartType): Partial<Chart> {
  if (!source) return {};
  const numeric = source.fields.filter((f) => f.type === "number");
  const label = source.fields.find((f) => f.type === "string")?.name;
  const date = source.fields.find((f) => f.type === "date")?.name;
  const primary = numeric[0]?.name;
  const secondary = numeric[1]?.name;

  switch (type) {
    case "scorecard":
      return primary ? { metrics: [{ field: primary, agg: "sum" }], title: `Total ${primary.toLowerCase()}` } : {};
    case "timeseries":
    case "area":
      return date && primary
        ? { dimensions: [date], metrics: [{ field: primary, agg: "sum" }], sort: "dim_asc", limit: 0, title: `${primary} over time` }
        : {};
    case "table":
      return {
        dimensions: label ? [label] : date ? [date] : [],
        metrics: primary ? [{ field: primary, agg: "sum" }] : [],
        limit: 20,
        title: label ? `${label} detail` : "Table",
      };
    case "scatter":
      return primary && secondary
        ? { dimensions: [primary], metrics: [{ field: secondary, agg: "sum" }], title: `${secondary} vs ${primary}` }
        : {};
    default:
      return label && primary
        ? { dimensions: [label], metrics: [{ field: primary, agg: "sum" }], sort: "metric_desc", title: `${primary} by ${label.toLowerCase()}` }
        : {};
  }
}

export function emptyReport(source: DataSource | null): Report {
  const page: ReportPage = {
    id: crypto.randomUUID(),
    name: "Page 1",
    charts: source ? starterCharts(source) : [],
  };
  return {
    id: crypto.randomUUID(),
    title: "Marketing overview",
    sourceId: source?.id ?? null,
    pages: [page],
    activePageId: page.id,
    dateField: source?.fields.find((f) => f.type === "date")?.name ?? null,
    dateRange: "all",
    filters: [],
    theme: "light",
  };
}

/** Ready-made report for the order-management sample: KPI row, type split, order list, product list. */
export function orderReport(source: DataSource): Report {
  const has = (name: string) => source.fields.some((f) => f.name === name);
  const pick = (names: string[]) => names.filter(has);
  const charts: Chart[] = [];

  if (has("Amt")) {
    charts.push(newChart("scorecard", {
      title: "Amt (customer)",
      metrics: [{ field: "Amt", agg: "sum" }],
      width: 4,
      height: 140,
    }));
  }
  if (has("Qty")) {
    charts.push(newChart("scorecard", {
      title: "Qty (TTC)",
      metrics: [{ field: "Qty", agg: "sum" }],
      width: 4,
      height: 140,
    }));
  }
  if (has("SKU")) {
    charts.push(newChart("scorecard", {
      title: "SKU count",
      metrics: [{ field: "SKU", agg: "count_distinct" }],
      width: 4,
      height: 140,
    }));
  }

  const splitBy = has("Type") ? "Type" : has("Customer") ? "Customer" : null;
  const pieMetric = has("Amt") ? "Amt" : has("Qty") ? "Qty" : null;
  if (splitBy && pieMetric) {
    charts.push(newChart("pie", {
      title: `${pieMetric} by ${splitBy.toLowerCase()}`,
      dimensions: [splitBy],
      metrics: [{ field: pieMetric, agg: "sum" }],
      width: 4,
      height: 380,
      sort: "metric_desc",
      showLegend: true,
    }));
  }

  const orderDims = pick(["ST PO#", "Customer PO", "Order Month", "Customer"]);
  const orderMetrics = pick(["Amt", "Qty"]);
  if (orderDims.length) {
    charts.push(newChart("table", {
      title: "Order list",
      dimensions: orderDims.slice(0, 3),
      metrics: orderMetrics.map((field) => ({ field, agg: "sum" as const })),
      width: 8,
      height: 380,
      sort: "metric_desc",
      limit: 40,
      showLegend: false,
    }));
  }

  const productDims = pick(["SKU", "Item", "Type"]);
  if (productDims.length) {
    charts.push(newChart("table", {
      title: "Product list",
      dimensions: productDims,
      metrics: pick(["Qty", "Amt"]).map((field) => ({ field, agg: "sum" as const })),
      width: 12,
      height: 360,
      sort: "metric_desc",
      limit: 20,
      showLegend: false,
    }));
  }

  const page: ReportPage = {
    id: crypto.randomUUID(),
    name: "Orders",
    charts,
  };

  const dateField = has("Order Date") ? "Order Date" : has("ETA") ? "ETA" : null;

  return {
    id: crypto.randomUUID(),
    title: "Order tracker",
    sourceId: source.id,
    pages: [page],
    activePageId: page.id,
    dateField,
    dateRange: "all",
    filters: pick(["Customer", "Region", "Type", "Order Month", "Status", "Amt", "Qty"]).map((field) => ({
      field,
      values: [],
    })),
    theme: "light",
  };
}

export interface UIState {
  report: Report;
  source: DataSource | null;
  selectedChartId: string | null;
  showAddMenu: boolean;
  showShare: boolean;
  showData: boolean;
  viewMode: boolean;
  /** True when the dashboard came from a share link: editing is disabled entirely. */
  locked: boolean;
}

export type Action =
  | { type: "setReport"; report: Report }
  | { type: "setSource"; source: DataSource | null; report?: Report }
  | { type: "setTitle"; title: string }
  | { type: "addChart"; chartType: ChartType }
  | { type: "updateChart"; id: string; patch: Partial<Chart> }
  | { type: "deleteChart"; id: string }
  | { type: "duplicateChart"; id: string }
  | { type: "selectChart"; id: string | null }
  | { type: "moveChart"; id: string; beforeId: string | null }
  | { type: "addPage" }
  | { type: "selectPage"; id: string }
  | { type: "renamePage"; id: string; name: string }
  | { type: "deletePage"; id: string }
  | { type: "duplicatePage"; id: string }
  | { type: "setDateRange"; range: Report["dateRange"] }
  | { type: "toggleView" }
  | { type: "openShared"; report: Report; source: DataSource | null }
  | { type: "unlock" }
  | { type: "ui"; patch: Partial<Pick<UIState, "showAddMenu" | "showShare" | "showData">> };

export function currentPage(report: Report): ReportPage {
  return report.pages.find((p) => p.id === report.activePageId) || report.pages[0];
}

/**
 * Filters in force on the active page. Falls back to the report-level array so
 * every board saved before per-page filters keeps behaving exactly as it did.
 */
export function pageFilters(report: Report): Filter[] {
  const pages = report.pages ?? [];
  const page = pages.find((p) => p.id === report.activePageId) ?? pages[0];
  return page?.filters ?? report.filters;
}

/** Write filters onto the active page only — other pages keep their own. */
export function withPageFilters(report: Report, next: Filter[]): Report {
  const pages = report.pages ?? [];
  const page = pages.find((p) => p.id === report.activePageId) ?? pages[0];
  // A report saved before pages existed has nowhere to put them: stay report-level.
  if (!page) return { ...report, filters: next };
  return { ...report, pages: pages.map((p) => (p.id === page.id ? { ...p, filters: next } : p)) };
}

/** Next free "Page N", numbered after the highest existing page so tabs read in order. */
/** "<name> copy", then "<name> copy 2", so two copies never share a tab name. */
export function copyPageName(pages: ReportPage[], name: string): string {
  const used = new Set(pages.map((p) => p.name.trim().toLowerCase()));
  // Duplicating a copy of a copy still reads "Shipments copy 2", never "copy copy".
  const base = name.trim().replace(/\s+copy(\s+\d+)?$/i, "").trim() || name.trim();
  if (!used.has(`${base} copy`.toLowerCase())) return `${base} copy`;
  let n = 2;
  while (used.has(`${base} copy ${n}`.toLowerCase())) n += 1;
  return `${base} copy ${n}`;
}

export function nextPageName(pages: ReportPage[]): string {
  const used = new Set(pages.map((p) => p.name.trim().toLowerCase()));
  let highest = 0;
  for (const page of pages) {
    const match = page.name.trim().match(/^page\s+(\d+)$/i);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  let n = Math.max(highest + 1, pages.length + 1);
  while (used.has(`page ${n}`)) n += 1;
  return `Page ${n}`;
}

export function reducer(state: UIState, action: Action): UIState {
  switch (action.type) {
    case "setReport": {
      if (state.locked) {
        const shape = (r: Report) => r.filters.map((f) => f.field).join("|");
        if (shape(action.report) !== shape(state.report) || action.report.title !== state.report.title) {
          return state;
        }
      }
      return { ...state, report: upgradeReport(action.report), selectedChartId: null };
    }

    case "setSource":
      return {
        ...state,
        source: action.source,
        report: upgradeReport(action.report ?? { ...state.report, sourceId: action.source?.id ?? null }),
        selectedChartId: null,
      };
    case "setTitle":
      return { ...state, report: { ...state.report, title: action.title } };
    case "addChart": {
      const page = currentPage(state.report);
      const chart = newChart(action.chartType, {
        width: action.chartType === "scorecard" ? 3 : 6,
        height: action.chartType === "scorecard" ? 150 : 320,
        ...autofill(state.source, action.chartType),
      });
      const report = {
        ...state.report,
        pages: state.report.pages.map((p) => (p.id === page.id ? { ...p, charts: [...p.charts, chart] } : p)),
      };
      return { ...state, report, selectedChartId: chart.id, showAddMenu: false };
    }
    case "updateChart": {
      const page = currentPage(state.report);
      const report = {
        ...state.report,
        pages: state.report.pages.map((p) =>
          p.id === page.id ? { ...p, charts: p.charts.map((c) => (c.id === action.id ? { ...c, ...action.patch } : c)) } : p,
        ),
      };
      return { ...state, report };
    }
    case "deleteChart": {
      const page = currentPage(state.report);
      return {
        ...state,
        selectedChartId: null,
        report: {
          ...state.report,
          pages: state.report.pages.map((p) => (p.id === page.id ? { ...p, charts: p.charts.filter((c) => c.id !== action.id) } : p)),
        },
      };
    }
    case "moveChart": {
      const page = currentPage(state.report);
      const charts = [...page.charts];
      const from = charts.findIndex((c) => c.id === action.id);
      if (from < 0) return state;
      const [moved] = charts.splice(from, 1);
      const to = action.beforeId ? charts.findIndex((c) => c.id === action.beforeId) : -1;
      if (to >= 0) charts.splice(to, 0, moved);
      else charts.push(moved);
      return {
        ...state,
        report: {
          ...state.report,
          pages: state.report.pages.map((p) => (p.id === page.id ? { ...p, charts } : p)),
        },
      };
    }
    case "duplicateChart": {
      const page = currentPage(state.report);
      const original = page.charts.find((c) => c.id === action.id);
      if (!original) return state;
      const copy = { ...original, id: crypto.randomUUID(), title: original.title + " copy" };
      return {
        ...state,
        selectedChartId: copy.id,
        report: {
          ...state.report,
          pages: state.report.pages.map((p) => (p.id === page.id ? { ...p, charts: [...p.charts, copy] } : p)),
        },
      };
    }
    case "selectChart":
      return { ...state, selectedChartId: action.id };
    case "addPage": {
      // Older saved reports may predate pages; treat a missing array as one page.
      const pages = state.report.pages ?? [];
      // A new page starts from the filters currently on screen, then diverges:
      // copying the array means editing one page never edits the other.
      const page: ReportPage = {
        id: crypto.randomUUID(),
        name: nextPageName(pages),
        charts: [],
        filters: [...pageFilters(state.report)],
      };
      return { ...state, report: { ...state.report, pages: [...pages, page], activePageId: page.id }, selectedChartId: null };
    }
    case "selectPage":
      return { ...state, report: { ...state.report, activePageId: action.id }, selectedChartId: null };
    case "renamePage":
      return {
        ...state,
        report: { ...state.report, pages: state.report.pages.map((p) => (p.id === action.id ? { ...p, name: action.name } : p)) },
      };
    case "deletePage": {
      if (state.report.pages.length === 1) return state;
      const pages = state.report.pages.filter((p) => p.id !== action.id);
      return { ...state, report: { ...state.report, pages, activePageId: pages[0].id }, selectedChartId: null };
    }
    case "duplicatePage": {
      const pages = state.report.pages ?? [];
      const index = pages.findIndex((p) => p.id === action.id);
      if (index < 0) return state;
      const original = pages[index];
      const copy: ReportPage = {
        id: crypto.randomUUID(),
        name: copyPageName(pages, original.name),
        // Deep enough that editing the copy never edits the original: charts get
        // fresh ids and their own arrays.
        charts: original.charts.map((c) => ({
          ...c,
          id: crypto.randomUUID(),
          dimensions: [...c.dimensions],
          metrics: c.metrics.map((m) => ({ ...m })),
          palette: [...c.palette],
          ...(c.columnOrder ? { columnOrder: [...c.columnOrder] } : {}),
        })),
        filters: [...(original.filters ?? pageFilters(state.report))],
      };
      const next = [...pages];
      next.splice(index + 1, 0, copy);
      return { ...state, report: { ...state.report, pages: next, activePageId: copy.id }, selectedChartId: null };
    }
    case "setDateRange":
      return { ...state, report: { ...state.report, dateRange: action.range } };
    case "toggleView":
      if (state.locked) return state;
      return { ...state, viewMode: !state.viewMode, selectedChartId: null, showAddMenu: false };

    case "unlock":
      return { ...state, locked: false, viewMode: false };

    case "openShared":
      return {
        ...state,
        report: upgradeReport(action.report),
        source: action.source,
        selectedChartId: null,
        showAddMenu: false,
        showShare: false,
        showData: false,
        viewMode: true,
        locked: true,
      };
    case "ui":
      return { ...state, ...action.patch };
    default:
      return state;
  }
}

export function useReportStore(): [UIState, Dispatch<Action>] {
  return useReducer(reducer, undefined as unknown as UIState);
}
