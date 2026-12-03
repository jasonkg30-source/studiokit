import { describe, expect, it } from "vitest";
import { LEGACY_PALETTE, PALETTE, upgradeReport } from "../store";
import type { Chart, Report } from "../types";

function chartWith(palette: string[]): Chart {
  return {
    id: "c1",
    type: "donut",
    title: "Donut",
    dimensions: ["Region"],
    metrics: [{ field: "Qty", agg: "sum" }],
    width: 4,
    height: 280,
    showLegend: true,
    showGrid: false,
    palette,
    sort: "none",
    limit: 12,
  };
}

function reportWith(chart: Chart): Report {
  return {
    id: "r1",
    title: "Board",
    sourceId: "s1",
    pages: [{ id: "p1", name: "Page 1", charts: [chart] }],
    activePageId: "p1",
    dateField: null,
    dateRange: "all",
    theme: "light",
    filters: [],
  };
}

describe("upgradeReport", () => {
  it("moves a chart still on the untouched legacy palette to the new one", () => {
    const next = upgradeReport(reportWith(chartWith([...LEGACY_PALETTE])));
    expect(next.pages[0].charts[0].palette).toEqual(PALETTE);
  });

  it("leaves a hand-picked palette alone", () => {
    const custom = ["#111111", "#222222"];
    const next = upgradeReport(reportWith(chartWith(custom)));
    expect(next.pages[0].charts[0].palette).toEqual(custom);
  });
});
