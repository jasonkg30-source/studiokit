import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown, Filter } from "lucide-react";
import type { Chart, Row } from "../types";
import { aggregateValue, blankKey, buildSeries, formatCardValue, formatNumber, metricLabel, monthLabel, type ChartDatum, normValue, previousYearOf, withPreviousYear } from "../data";

interface Props {
  chart: Chart;
  rows: Row[];
  /** Active cross-filter coming from a pie/donut slice. */
  focus?: { field: string; values: string[] } | null;
  onSliceClick?: (value: string, additive?: boolean, field?: string) => void;
  /** Unfiltered rows, used for the year-over-year overlay. */
  allRows?: Row[];
  onPatch?: (patch: Partial<Chart>) => void;
  /** Applies a card's own filter set to every other chart (own-mode scorecard). */
  onCardApply?: () => void;
  /** This card's filter set is currently applied to the page. */
  cardApplied?: boolean;
}

type SortState = { col: string; dir: "asc" | "desc" } | null;

interface ColFilter {
  values?: string[];
  min?: string;
  max?: string;
}

/** Table where every column can be sorted and filtered from its header. */
function SortableTable({
  chart,
  data,
  metrics,
  onPatch,
  picked,
  onRowPick,
}: {
  chart: Chart;
  data: ChartDatum[];
  metrics: Chart["metrics"];
  onPatch?: (patch: Partial<Chart>) => void;
  picked?: string[];
  onRowPick?: (value: string, field: string) => void;
}) {
  const [sort, setSort] = useState<SortState>(null);
  const [filters, setFilters] = useState<Record<string, ColFilter>>({});
  const [openCol, setOpenCol] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(420);
  const [popAt, setPopAt] = useState<{ left: number; top: number } | null>(null);
  const [dragCol, setDragCol] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const [fontsReady, setFontsReady] = useState(false);

  // Canvas measurement before the webfont lands uses fallback metrics and can
  // pick a shorter string as "widest" — a 1% error re-opens the column jitter.
  useEffect(() => {
    let alive = true;
    if (!document.fonts) {
      setFontsReady(true);
      return;
    }
    document.fonts.ready.then(() => {
      if (alive) setFontsReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  const dims = chart.dimensions;

  /** A `value` metric keeps its raw cell text; everything else is a number. */
  const rawText = (row: ChartDatum, col: string): string | null => {
    if (col.startsWith("d:")) return null;
    const field = col.slice(2);
    const m = metrics.find((x) => x.field === field);
    if (m?.agg !== "value") return null;
    const v = row[field];
    if (v === undefined || v === null) return "";
    // Numbers read as the source amount (1,250), not the compact chart form (1.3K).
    return typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(v);
  };

  const valueOf = (row: ChartDatum, col: string): string | number => {
    if (col.startsWith("d:")) return String(row.key).split(" / ")[Number(col.slice(2))] ?? "";
    const raw = rawText(row, col);
    if (raw !== null) return raw;
    return Number(row[col.slice(2)] ?? 0);
  };

  const columns = useMemo(() => {
    const base = [
      ...dims.map((d, i) => ({ col: `d:${i}`, label: d, numeric: false })),
      ...metrics.map((m) => ({ col: `m:${m.field}`, label: metricLabel(m), numeric: m.agg !== "value" })),
    ];
    const order = chart.columnOrder ?? [];
    if (!order.length) return base;
    const rank = (col: string) => {
      const i = order.indexOf(col);
      return i < 0 ? order.length + base.findIndex((c) => c.col === col) : i;
    };
    return [...base].sort((a, b) => rank(a.col) - rank(b.col));
  }, [dims, metrics, chart.columnOrder]);

  const moveColumn = (from: string, to: string) => {
    if (!onPatch || from === to) return;
    const order = columns.map((c) => c.col).filter((c) => c !== from);
    const at = order.indexOf(to);
    order.splice(at < 0 ? order.length : at, 0, from);
    onPatch({ columnOrder: order });
  };

  const cell = (row: ChartDatum, col: string) =>
    col.startsWith("d:") ? (
      <>{row.dims?.[Number(col.slice(2))] ?? String(row.key).split(" / ")[Number(col.slice(2))]}</>
    ) : (
      <>{rawText(row, col) ?? formatNumber(Number(row[col.slice(2)] ?? 0))}</>
    );

  /** The text `cell` paints, without the JSX, for width measurement. */
  const cellText = (row: ChartDatum, col: string): string =>
    col.startsWith("d:")
      ? String(row.dims?.[Number(col.slice(2))] ?? String(row.key).split(" / ")[Number(col.slice(2))] ?? "")
      : rawText(row, col) ?? formatNumber(Number(row[col.slice(2)] ?? 0));

  /**
   * The widest text in every column across *all* rows.
   *
   * `table-layout` is auto, so the browser sizes a column from the cells that
   * are mounted at that moment. The body is windowed, so every scroll swaps the
   * widest cell in and out and the whole grid re-flows under the pointer. This
   * value drives one permanently mounted, invisible row: it is the only cell set
   * that can widen a column, so widths stop moving.
   */
  const widest = useMemo(() => {
    const ctx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    if (ctx) {
      // Use the table's own font, not the page's: `document.body` is 13px while
      // `.data-table` is 12px, and measuring at 13px over-sizes every column.
      const td = document.querySelector<HTMLElement>(".data-table td");
      const family = getComputedStyle(td ?? document.body).fontFamily || "system-ui";
      ctx.font = `12px ${family}`;
    }
    // Measure against the unfiltered rows: column filters must not resize the
    // grid either, or a chip click makes the table jump.
    return columns.map((c) => {
      let best = "";
      let bestW = -1;
      // Measuring every distinct value is exact; past this cap only strings
      // longer than the current best are measured, so a 100k-row table with
      // near-unique cells cannot stall the render.
      const seen = new Map<string, number>();
      for (const row of data) {
        const text = cellText(row, c.col);
        if (!text) continue;
        let w = seen.get(text);
        if (w === undefined) {
          if (!ctx) {
            if (text.length <= best.length) continue;
            w = text.length;
          } else if (seen.size >= 4000 && text.length <= best.length) {
            continue;
          } else {
            w = ctx.measureText(text).width;
            if (seen.size < 4000) seen.set(text, w);
          }
        }
        if (w > bestW) {
          bestW = w;
          best = text;
        }
      }
      return best;
    });
  }, [data, columns, fontsReady]);

  /** Distinct values per text column, for the header filter list. */
  const activeFilters = (skip?: string) =>
    Object.entries(filters).filter(
      ([col, f]) => col !== skip && f && ((f.values?.length ?? 0) > 0 || f.min || f.max),
    );

  const matches = (row: ChartDatum, entries: [string, ColFilter][]) =>
    entries.every(([col, f]) => {
      if (f.values?.length) {
        const v = normValue(valueOf(row, col));
        return f.values.some((x) => normValue(x) === v);
      }
      const v = Number(valueOf(row, col));
      if (!Number.isFinite(v)) return false;
      if (f.min && v < Number(f.min)) return false;
      if (f.max && v > Number(f.max)) return false;
      return true;
    });

  const distinct = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const c of columns) {
      if (c.numeric) continue;
      // Each column offers the values left after the *other* column filters.
      const others = activeFilters(c.col);
      const base = others.length ? data.filter((row) => matches(row, others)) : data;
      const seen = new Map<string, string>();
      for (const row of base) {
        const label = String(valueOf(row, c.col));
        const key = normValue(label);
        if (!seen.has(key)) seen.set(key, label);
      }
      for (const value of filters[c.col]?.values ?? []) {
        const key = normValue(value);
        if (!seen.has(key)) seen.set(key, value);
      }
      map[c.col] = Array.from(seen.values()).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
      );
    }
    return map;
  }, [columns, data, filters]);

  // Long tables only paint the rows on screen; a spacer keeps the scrollbar honest.
  const ROW_H = 32;
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const sync = () => setViewH(el.clientHeight || 420);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = useMemo<ChartDatum[]>(() => {
    const active = activeFilters();
    let out = active.length ? data.filter((row) => matches(row, active)) : data;
    if (sort) {
      const sign = sort.dir === "asc" ? 1 : -1;
      out = [...out].sort((a, b) => {
        const av = valueOf(a, sort.col);
        const bv = valueOf(b, sort.col);
        const an = Number(av);
        const bn = Number(bv);
        if (Number.isFinite(an) && Number.isFinite(bn)) return (an - bn) * sign;
        return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: "base" }) * sign;
      });
    }
    return out;
  }, [data, filters, sort]);

  const buffer = 6;
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - buffer);
  const last = Math.min(rows.length, Math.ceil((scrollTop + viewH) / ROW_H) + buffer);
  const windowRows = rows.length > 80 ? rows.slice(first, last) : rows;
  const padTop = rows.length > 80 ? first * ROW_H : 0;
  const padBottom = rows.length > 80 ? Math.max(0, (rows.length - last) * ROW_H) : 0;

  const toggleSort = (col: string) =>
    setSort((cur) => {
      if (!cur || cur.col !== col) return { col, dir: "asc" };
      if (cur.dir === "asc") return { col, dir: "desc" };
      return null;
    });

  const setFilter = (col: string, next: ColFilter) => {
    setFilters((cur) => {
      const copy = { ...cur };
      const empty = !(next.values?.length) && !next.min && !next.max;
      if (empty) delete copy[col];
      else copy[col] = next;
      return copy;
    });
  };

  const activeCount = Object.keys(filters).length;

  const icon = (col: string) => {
    if (sort?.col !== col) return <ChevronsUpDown size={11} className="sort-idle" />;
    return sort.dir === "asc" ? <ChevronUp size={11} /> : <ChevronDown size={11} />;
  };

  return (
    <div
      className="table-wrap"
      ref={wrapRef}
      onScroll={(e) => {
        if (openCol) setOpenCol(null);
        setScrollTop((e.currentTarget as HTMLElement).scrollTop);
      }}
    >
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((c) => {
              const f = filters[c.col];
              const has = !!f;
              return (
                <th
                  key={c.col}
                  draggable={!!onPatch}
                  onDragStart={(e) => {
                    setDragCol(c.col);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", c.col);
                  }}
                  onDragOver={(e) => {
                    if (!dragCol || dragCol === c.col) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    setOverCol(c.col);
                  }}
                  onDragLeave={() => setOverCol((cur) => (cur === c.col ? null : cur))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = dragCol ?? e.dataTransfer.getData("text/plain");
                    setOverCol(null);
                    setDragCol(null);
                    if (from) moveColumn(from, c.col);
                  }}
                  onDragEnd={() => {
                    setDragCol(null);
                    setOverCol(null);
                  }}
                  className={`${c.numeric ? "num" : ""} ${sort?.col === c.col ? "sorted" : ""} ${openCol === c.col ? "menu-open" : ""} ${
                    dragCol === c.col ? "dragging" : ""
                  } ${overCol === c.col ? "drop-target" : ""}`}
                  title={onPatch ? "Drag to reorder this column" : undefined}
                >
                  <div className="th-row">
                    <button type="button" className="th-sort" onClick={() => toggleSort(c.col)} title={`Sort by ${c.label}`}>
                      <span>{c.label}</span>
                      {icon(c.col)}
                    </button>
                    <button
                      type="button"
                      className={`th-filter ${has ? "on" : ""}`}
                      onClick={(e) => {
                        if (openCol === c.col) {
                          setOpenCol(null);
                          return;
                        }
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                        const panelH = 300;
                        const top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - panelH - 8));
                        setPopAt({ left: Math.min(Math.max(8, r.left), window.innerWidth - 232), top });
                        setOpenCol(c.col);
                      }}
                      title={`Filter ${c.label}`}
                      aria-label={`Filter ${c.label}`}
                    >
                      <Filter size={11} />
                    </button>
                  </div>

                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {/* Pins every column to its widest possible text — see `widest`. The
              body below is windowed, so without this row widths follow whichever
              cells happen to be mounted and re-flow on every scroll. */}
          <tr className="col-sizer" aria-hidden="true">
            {columns.map((c, i) => (
              <td key={c.col} className={c.numeric ? "num" : undefined}>
                {widest[i]}
              </td>
            ))}
          </tr>
          {padTop > 0 && (
            <tr aria-hidden="true">
              <td colSpan={columns.length} style={{ height: padTop, padding: 0, border: 0 }} />
            </tr>
          )}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="table-empty">
                No rows match these column filters
              </td>
            </tr>
          )}
          {windowRows.map((row) => {
            // Clicking a row filters by the value of the left-most column.
            const leadCol = columns[0]?.col ?? "d:0";
            const leadIdx = leadCol.startsWith("d:") ? Number(leadCol.slice(2)) : 0;
            const lead = String(row.dims?.[leadIdx] ?? String(row.key).split(" / ")[leadIdx] ?? "");
            const leadField = chart.dimensions[leadIdx] ?? chart.dimensions[0];
            const on = !!picked?.includes(lead);
            return (
            <tr
              key={String(row.key)}
              className={
                onRowPick ? `picked-row${on ? " on" : (picked?.length ?? 0) > 0 ? " dim" : ""}` : undefined
              }
              onClick={onRowPick && leadField ? () => onRowPick(lead, leadField) : undefined}
            >
              {columns.map((c) => (
                <td key={c.col} className={c.numeric ? "num" : undefined}>
                  {cell(row, c.col)}
                </td>
              ))}
            </tr>
            );
          })}
          {padBottom > 0 && (
            <tr aria-hidden="true">
              <td colSpan={columns.length} style={{ height: padBottom, padding: 0, border: 0 }} />
            </tr>
          )}
        </tbody>
      </table>
      {openCol && popAt && (() => {
        const c = columns.find((x) => x.col === openCol);
        if (!c) return null;
        const f = filters[c.col];
        return (
          <div className="th-pop th-pop-fixed" style={{ left: popAt.left, top: popAt.top }} onClick={(e) => e.stopPropagation()}>
            {c.numeric ? (
              <div className="th-pop-body">
                <div className="th-pop-row">
                  <input
                    className="text-input slim num"
                    type="number"
                    placeholder="min"
                    value={f?.min ?? ""}
                    onChange={(e) => setFilter(c.col, { ...f, min: e.target.value })}
                  />
                  <span className="range-dash">–</span>
                  <input
                    className="text-input slim num"
                    type="number"
                    placeholder="max"
                    value={f?.max ?? ""}
                    onChange={(e) => setFilter(c.col, { ...f, max: e.target.value })}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="th-pop-head">{(distinct[c.col] ?? []).length} values</div>
                <div className="th-pop-list">
                  {(distinct[c.col] ?? []).map((v) => {
                    const on = f?.values?.includes(v) ?? false;
                    return (
                      <label key={v} className={`th-pop-item ${on ? "on" : ""}`}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() =>
                            setFilter(c.col, {
                              values: on ? (f?.values ?? []).filter((x) => x !== v) : [...(f?.values ?? []), v],
                            })
                          }
                        />
                        <span>{v || "(blank)"}</span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
            <div className="th-pop-foot">
              <button type="button" className="link-btn" onClick={() => setFilter(c.col, {})}>
                Clear
              </button>
              <button type="button" className="link-btn" onClick={() => setOpenCol(null)}>
                Done
              </button>
            </div>
          </div>
        );
      })()}

      {activeCount > 0 && (
        <button type="button" className="table-filter-reset" onClick={() => setFilters({})}>
          Clear {activeCount} column filter{activeCount > 1 ? "s" : ""}
        </button>
      )}
    </div>
  );
}

function tooltipStyle() {
  return {
    contentStyle: {
      border: "1px solid #e2e8f0",
      borderRadius: 10,
      boxShadow: "0 8px 24px rgba(15,23,42,.10)",
      fontSize: 12,
      padding: "8px 10px",
    },
    labelStyle: { color: "#0f172a", fontWeight: 600, marginBottom: 4 },
  } as const;
}

export default function ChartRenderer({
  chart,
  rows,
  focus,
  onSliceClick,
  onPatch,
  allRows,
  onCardApply,
  cardApplied,
}: Props) {
  const data = useMemo(() => buildSeries(rows, chart), [rows, chart]);
  const metrics = chart.metrics.filter((m) => m.field);
  const colors = chart.palette?.length ? chart.palette : ["#2563eb"];
  // Month bucket keys stay `2026-01` so they sort and compare as strings; only
  // the axis and the tooltip spell them out.
  const monthAxis = chart.timeBucket === "month";

  const yoy = useMemo(
    () => (chart.compareYoY && allRows ? withPreviousYear(data, chart, allRows) : null),
    [chart, data, allRows],
  );
  const hasPrev = !!yoy?.some((d) => typeof d.__prev === "number");
  // The same year `withPreviousYear` subtracts, not the first point's year: a
  // series spanning 2025–2026 would otherwise label a 2025 overlay as 2024.
  const prevYear = previousYearOf(data);
  const prevName = prevYear ? `Last year (${prevYear})` : "Last year";
  const plot = hasPrev ? yoy! : data;
  const yoyTip = (props: { active?: boolean; label?: string | number; payload?: Array<{ payload?: ChartDatum }> }) => {
    if (!hasPrev || !props.active || !props.payload?.length) return null;
    const datum = props.payload[0]?.payload;
    if (!datum) return null;
    const m = metrics.filter((x) => x.field)[0];
    if (!m) return null;
    const current = Number(datum[m.field] ?? 0);
    const before = Number(datum.__prev ?? 0);
    const delta = before ? Math.round(((current - before) / before) * 1000) / 10 : null;
    return (
      <div className="chart-tip">
        <div className="chart-tip-title">
          {monthAxis ? monthLabel(datum.dims?.[0] ?? datum.key) : String(datum.dims?.[0] ?? datum.key)}
        </div>
        <div className="chart-tip-row">
          <span className="chart-tip-name">{metricLabel(m)}</span>
          <span className="chart-tip-value">{formatNumber(current)}</span>
        </div>
        <div className="chart-tip-row">
          <span className="chart-tip-name">{prevName}</span>
          <span className="chart-tip-value">{formatNumber(before)}</span>
        </div>
        <div className="chart-tip-row">
          <span className="chart-tip-name">Change</span>
          <span className="chart-tip-value" style={{ color: delta === null ? undefined : delta >= 0 ? "#15803d" : "#b91c1c" }}>
            {delta === null ? "–" : `${delta > 0 ? "+" : ""}${delta}%`}
          </span>
        </div>
      </div>
    );
  };


  if (!metrics.length) {
    return <Empty hint="Add a metric to render this chart" />;
  }
  if (!data.length) {
    return <Empty hint="No rows match the current filters" />;
  }

  const axis = {
    stroke: "#94a3b8",
    fontSize: 11,
    tickLine: false,
    axisLine: false,
  } as const;

  switch (chart.type) {
    case "scorecard": {
      const m = metrics[0];
      // A scorecard is one number for the whole selection: dimensions only shape
      // other chart types, never slice the card down to its first group.
      const value = aggregateValue(rows, m.field, m.agg);
      const label =
        m.agg === "count" ? "Count" : m.agg === "count_distinct" ? `Unique · ${m.field}` : `${m.agg.toUpperCase()} · ${m.field}`;
      const body = (
        <>
          {/* Ink, not the series colour: a KPI is read as a number first, and a blue figure on a
              dark card competes with the accent used for buttons and links. */}
          <div className="scorecard-value" title={value.toLocaleString("en-US")}>
            {formatCardValue(value)}
          </div>
          <div className="scorecard-label">{label}</div>
        </>
      );
      // Only an own-mode card has a filter set worth sharing; a plain scorecard
      // stays a label so a stray click cannot narrow the whole page.
      if (!onCardApply) return <div className="scorecard">{body}</div>;
      return (
        <button
          type="button"
          className={`scorecard scorecard-action${cardApplied ? " is-applied" : ""}`}
          onClick={onCardApply}
          aria-pressed={!!cardApplied}
          title={cardApplied ? "Clear this card filter from the other charts" : "Apply this card's filter to every other chart"}
        >
          {body}
        </button>
      );
    }
    case "table":
      return (
        <SortableTable
          chart={chart}
          data={data}
          metrics={metrics}
          onPatch={onPatch}
          picked={focus && chart.dimensions.includes(focus.field) ? focus.values : undefined}
          onRowPick={
            onSliceClick && chart.dimensions[0]
              ? (value: string, field: string) => onSliceClick(value, true, field)
              : undefined
          }
        />
      );
    case "timeseries":
    case "area":
      return (
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === "area" ? (
            <AreaChart data={plot} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
              {chart.showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />}
              <XAxis dataKey="key" {...axis} minTickGap={24} tickFormatter={monthAxis ? monthLabel : undefined} />
              <YAxis {...axis} tickFormatter={(v) => formatNumber(Number(v))} width={52} />
              <Tooltip
                {...(hasPrev ? { content: yoyTip } : tooltipStyle())}
                formatter={(v) => formatNumber(Number(v))}
                labelFormatter={monthAxis ? (label) => monthLabel(label) : undefined}
              />
              {chart.showLegend && <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />}
              {hasPrev && (
                <Area
                  type="monotone"
                  dataKey="__prev"
                  name={prevName}
                  stroke="#94a3b8"
                  fill="#94a3b8"
                  fillOpacity={0.08}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  isAnimationActive={false}
                />
              )}
              {metrics.map((m, i) => (
                <Area
                  key={m.field}
                  type="monotone"
                  dataKey={m.field}
                  name={metricLabel(m)}
                  stroke={colors[i % colors.length]}
                  fill={colors[i % colors.length]}
                  isAnimationActive={false}
                  fillOpacity={0.12}
                  strokeWidth={2}
                />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={plot} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
              {chart.showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />}
              <XAxis dataKey="key" {...axis} minTickGap={24} tickFormatter={monthAxis ? monthLabel : undefined} />
              <YAxis {...axis} tickFormatter={(v) => formatNumber(Number(v))} width={52} />
              <Tooltip
                {...(hasPrev ? { content: yoyTip } : tooltipStyle())}
                formatter={(v) => formatNumber(Number(v))}
                labelFormatter={monthAxis ? (label) => monthLabel(label) : undefined}
              />
              {chart.showLegend && <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />}
              {hasPrev && (
                <Line
                  type="monotone"
                  dataKey="__prev"
                  name={prevName}
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}
              {metrics.map((m, i) => (
                <Line
                  key={m.field}
                  type="monotone"
                  dataKey={m.field}
                  name={metricLabel(m)}
                  stroke={colors[i % colors.length]}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      );
    case "bar":
    case "stacked":
    case "hbar":
      return (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={plot}
            layout={chart.type === "hbar" ? "vertical" : "horizontal"}
            margin={{ top: 8, right: 12, bottom: 0, left: chart.type === "hbar" ? 8 : -8 }}
          >
            {chart.showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={chart.type === "hbar"} horizontal={chart.type !== "hbar"} />}
            {chart.type === "hbar" ? (
              <>
                <XAxis type="number" {...axis} tickFormatter={(v) => formatNumber(Number(v))} />
                <YAxis type="category" dataKey="key" {...axis} width={90} />
              </>
            ) : (
              <>
                <XAxis dataKey="key" {...axis} interval={0} angle={data.length > 6 ? -20 : 0} textAnchor={data.length > 6 ? "end" : "middle"} height={data.length > 6 ? 52 : 30} />
                <YAxis {...axis} tickFormatter={(v) => formatNumber(Number(v))} width={52} />
              </>
            )}
            <Tooltip {...(hasPrev ? { content: yoyTip } : tooltipStyle())} formatter={(v) => formatNumber(Number(v))} />
            {chart.showLegend && <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />}
            {hasPrev && (
              <Bar dataKey="__prev" name={prevName} fill="#cbd5e1" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
            )}
            {metrics.map((m, i) => (
              <Bar
                key={m.field}
                dataKey={m.field}
                name={metricLabel(m)}
                fill={colors[i % colors.length]}
                radius={chart.type === "hbar" ? [0, 4, 4, 0] : [4, 4, 0, 0]}
                stackId={chart.type === "stacked" ? "a" : undefined}
                maxBarSize={48}
                isAnimationActive={false}
                onClick={
                  onSliceClick
                    ? (entry: { payload?: ChartDatum }) => {
                        const datum = entry?.payload;
                        if (datum) onSliceClick(String(datum.dims?.[0] ?? datum.key));
                      }
                    : undefined
                }
              >
                {focus
                  ? data.map((d, di) => (
                      <Cell
                        key={di}
                        fill={colors[i % colors.length]}
                        fillOpacity={
                          focus.values.some((v) => blankKey(v) === blankKey(d.dims?.[0] ?? d.key)) ? 1 : 0.28
                        }
                        cursor={onSliceClick ? "pointer" : undefined}
                      />
                    ))
                  : null}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      );
    case "pie":
    case "donut": {
      const rings = metrics.filter((m) => m.field);
      const multi = rings.length > 1;
      const totals = rings.map((m) => data.reduce((sum, d) => sum + Number(d[m.field] || 0), 0));
      const leadOf = (d: ChartDatum) => String(d.dims?.[0] ?? d.key);
      const colorFor = (key: string) => colors[Math.max(0, data.findIndex((d) => leadOf(d) === key)) % colors.length];

      const legendPayload = multi
        ? rings.map((m, i) => ({
            id: m.field,
            value: `${metricLabel(m)} · ${formatNumber(totals[i])}`,
            type: "circle" as const,
            color: colors[i % colors.length],
          }))
        : data.map((d, i) => ({
            id: leadOf(d),
            value: totals[0]
              ? `${leadOf(d)} · ${Math.round((Number(d[rings[0].field] || 0) / totals[0]) * 100)}%`
              : leadOf(d),
            type: "circle" as const,
            color: colors[i % colors.length],
          }));

      const tip = (props: { active?: boolean; payload?: Array<{ payload?: ChartDatum }> }) => {
        if (!props.active || !props.payload?.length) return null;
        const datum = props.payload[0]?.payload;
        if (!datum) return null;
        return (
          <div className="chart-tip">
            <div className="chart-tip-title">{datum.key}</div>
            {rings.map((m, i) => {
              const value = Number(datum[m.field] || 0);
              const share = totals[i] ? Math.round((value / totals[i]) * 100) : 0;
              return (
                <div className="chart-tip-row" key={m.field + i}>
                  <span className="chart-tip-dot" style={{ background: colorFor(datum.key) }} />
                  <span className="chart-tip-name">{metricLabel(m)}</span>
                  <span className="chart-tip-value">
                    {formatNumber(value)}
                    <em>{share}%</em>
                  </span>
                </div>
              );
            })}
          </div>
        );
      };

      return (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip content={tip} />
            {chart.showLegend && (
              <Legend
                iconType="circle"
                wrapperStyle={{ fontSize: 11, cursor: !multi && onSliceClick ? "pointer" : undefined }}
                payload={legendPayload}
                onClick={
                  !multi && onSliceClick
                    ? (entry: { value?: string }) => {
                        const value = String(entry?.value ?? "").split(" · ")[0];
                        if (value) onSliceClick(value);
                      }
                    : undefined
                }
              />
            )}
            {rings.map((m, idx) => {
              const inner = multi
                ? chart.type === "donut"
                  ? 24 + idx * 20
                  : idx * 20
                : chart.type === "donut"
                  ? 52
                  : 0;
              const outer = multi
                ? chart.type === "donut"
                  ? 44 + idx * 20
                  : 20 + idx * 20
                : 78;
              return (
                <Pie
                  key={m.field + idx}
                  data={data}
                  dataKey={m.field}
                  nameKey="key"
                  innerRadius={`${inner}%`}
                  outerRadius={`${outer}%`}
                  paddingAngle={1}
                  stroke="#fff"
                  strokeWidth={multi ? 1 : 2}
                  isAnimationActive={false}
                  cursor={onSliceClick ? "pointer" : undefined}
                >
                  {data.map((d, i) => {
                    const dimmed = !!focus && !focus.values.some((v) => blankKey(v) === blankKey(leadOf(d)));
                    return (
                      <Cell
                        key={i}
                        fill={colors[i % colors.length]}
                        fillOpacity={dimmed ? 0.28 : 1}
                        style={onSliceClick ? { cursor: "pointer" } : undefined}
                        onClick={onSliceClick ? () => onSliceClick(leadOf(d)) : undefined}
                      />
                    );
                  })}
                </Pie>
              );
            })}
          </PieChart>
        </ResponsiveContainer>
      );
    }
    case "scatter": {
      const x = metrics[0].field;
      const y = (metrics[1] || metrics[0]).field;
      return (
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
            {chart.showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />}
            <XAxis type="number" dataKey={x} name={metricLabel(metrics[0])} {...axis} tickFormatter={(v) => formatNumber(Number(v))} />
            <YAxis type="number" dataKey={y} name={metricLabel(metrics[1] || metrics[0])} {...axis} tickFormatter={(v) => formatNumber(Number(v))} width={52} />
            <Tooltip {...tooltipStyle()} formatter={(v) => formatNumber(Number(v))} />
            <Scatter data={data} fill={colors[0]} isAnimationActive={false} />
          </ScatterChart>
        </ResponsiveContainer>
      );
    }
    default:
      return <Empty hint="Unsupported chart" />;
  }
}

function Empty({ hint }: { hint: string }) {
  return (
    <div className="chart-empty">
      <div className="chart-empty-icon">◔</div>
      <span>{hint}</span>
    </div>
  );
}
