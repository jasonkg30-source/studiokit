import { describe, expect, it } from "vitest";
import {
  describeFilters,
  matchesFocus,
  rowsForChart,
  rowsForChartWithBase,
  toggleCardFocus,
  toggleFocus,
  type Focus,
} from "../crossfilter";
import { applyFilters } from "../filters";
import type { Row } from "../types";

const rows: Row[] = [
  { Customer: "Acme", Region: "West", Amount: 100 },
  { Customer: "Acme", Region: "East", Amount: 50 },
  { Customer: "Bolt", Region: "West", Amount: 70 },
  { Customer: "Cyan", Region: "East", Amount: 20 },
];

const table = { id: "chart-table" };
const bar = { id: "chart-bar" };
const other = { id: "chart-other" };

const pick = (field: string, value: string, from: string, additive = false): Focus[] =>
  toggleFocus([], field, value, { from, additive });

describe("cross-filter from a table", () => {
  it("filters other charts that share the same dimension", () => {
    // The regression: a bar chart on Customer used to sit unfiltered because it
    // shares the field with the table the click came from.
    const focuses = pick("Customer", "Acme", table.id);
    expect(rowsForChart(rows, focuses, bar).map((r) => r.Customer)).toEqual(["Acme", "Acme"]);
  });

  it("keeps every row in the chart the click came from, so a second value can be picked", () => {
    const focuses = pick("Customer", "Acme", table.id);
    expect(rowsForChart(rows, focuses, table)).toHaveLength(rows.length);
  });

  it("filters charts that use another field too", () => {
    const focuses = pick("Customer", "Acme", table.id);
    expect(rowsForChart(rows, focuses, other)).toHaveLength(2);
  });

  it("accumulates values when a second row is picked", () => {
    let focuses = pick("Customer", "Acme", table.id, true);
    focuses = toggleFocus(focuses, "Customer", "Bolt", { from: table.id, additive: true });
    expect(focuses[0].values).toEqual(["Acme", "Bolt"]);
    expect(rowsForChart(rows, focuses, bar).map((r) => r.Customer)).toEqual(["Acme", "Acme", "Bolt"]);
    expect(rowsForChart(rows, focuses, table)).toHaveLength(rows.length);
  });

  it("removes a value that is picked a second time", () => {
    let focuses = pick("Customer", "Acme", table.id, true);
    focuses = toggleFocus(focuses, "Customer", "Acme", { from: table.id, additive: true });
    expect(focuses).toHaveLength(0);
  });

  it("moves the unfiltered view to the chart that was clicked last", () => {
    let focuses = pick("Customer", "Acme", table.id);
    focuses = toggleFocus(focuses, "Customer", "Bolt", { from: bar.id });
    expect(rowsForChart(rows, focuses, bar)).toHaveLength(rows.length);
    expect(rowsForChart(rows, focuses, table).map((r) => r.Customer)).toEqual(["Bolt"]);
  });

  it("stacks filters from two different fields", () => {
    let focuses = pick("Customer", "Acme", table.id);
    focuses = toggleFocus(focuses, "Region", "West", { from: other.id });
    expect(rowsForChart(rows, focuses, bar)).toEqual([rows[0]]);
  });

  it("matches values regardless of case and spacing", () => {
    const focuses: Focus[] = [{ field: "Customer", values: ["  acme "], from: bar.id }];
    expect(rowsForChart(rows, focuses, table)).toHaveLength(2);
    expect(matchesFocus(rows[0], focuses[0])).toBe(true);
  });

  it("treats a blank value as the empty string", () => {
    const withBlank: Row[] = [{ Customer: "" }, { Customer: "Acme" }];
    const focuses: Focus[] = [{ field: "Customer", values: [""], from: bar.id }];
    expect(rowsForChart(withBlank, focuses, table)).toEqual([{ Customer: "" }]);
  });
});

describe("card filter picked from a scorecard", () => {
  const scorecard = {
    id: "card-score",
    filterMode: "own" as const,
    filters: [{ field: "Region", values: ["West"] }],
  };
  const plainBar = { id: "chart-bar" };

  it("narrows every other chart by the card's whole filter set", () => {
    const focuses = toggleCardFocus([], scorecard);
    expect(rowsForChart(rows, focuses, plainBar).map((r) => r.Customer)).toEqual(["Acme", "Bolt"]);
  });

  it("leaves the card that owns the filter alone", () => {
    const focuses = toggleCardFocus([], scorecard);
    expect(rowsForChart(rows, focuses, scorecard)).toHaveLength(rows.length);
  });

  it("is skipped by cards that carry their own filters", () => {
    const focuses = toggleCardFocus([], scorecard);
    const other = { id: "card-two", filterMode: "own" as const, filters: [{ field: "Customer", values: ["Acme"] }] };
    expect(rowsForChartWithBase(rows, applyFilters(rows, []), focuses, other)).toHaveLength(2);
  });

  it("still applies ordinary picks to a card that carries its own filters", () => {
    const focuses = [...toggleCardFocus([], scorecard), ...pick("Customer", "Acme", "chart-table")];
    const other = { id: "card-two", filterMode: "own" as const, filters: [{ field: "Customer", values: ["Acme"] }] };
    expect(rowsForChartWithBase(rows, applyFilters(rows, []), focuses, other)).toHaveLength(2);
    expect(rowsForChartWithBase(rows, applyFilters(rows, []), focuses, other)[0].Region).toBe("West");
  });

  it("toggles off when the same card is clicked twice", () => {
    const once = toggleCardFocus([], scorecard);
    expect(toggleCardFocus(once, scorecard)).toHaveLength(0);
  });

  it("replaces another card's pick instead of stacking the two", () => {
    const first = toggleCardFocus([], scorecard);
    const second = toggleCardFocus(first, { id: "card-other", filters: [{ field: "Customer", values: ["Acme"] }] });
    expect(second).toHaveLength(1);
    expect(second[0].label).toBe("Customer: Acme");
  });

  it("keeps ordinary field picks when a card pick replaces another", () => {
    const prev: Focus[] = [{ field: "Customer", values: ["Acme"], from: "chart-table" }];
    const next = toggleCardFocus(toggleCardFocus(prev, scorecard), { id: "card-other", filters: [{ field: "Region", values: ["East"] }] });
    expect(next.map((f) => f.field)).toEqual(["Customer", "card:card-other"]);
  });

  it("does nothing for a card whose filter set constrains nothing", () => {
    expect(toggleCardFocus([], { id: "empty", filters: [] })).toHaveLength(0);
  });

  it("labels the pick so the focus chip can spell it out", () => {
    const [focus] = toggleCardFocus([], scorecard);
    expect(focus.label).toBe("Region: West");
    expect(focus.field).toBe("card:card-score");
  });

  it("summarises ranges and blanks for the chip", () => {
    expect(
      describeFilters([
        { field: "Amt", values: [], min: "10", max: "90", mode: "range" },
        { field: "Status", values: ["Open", "Closed", "Hold"] },
      ]),
    ).toBe("Amt: 10 – 90 · Status: Open, Closed +1");
  });
});
