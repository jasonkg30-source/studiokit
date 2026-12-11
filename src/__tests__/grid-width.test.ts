import { describe, expect, it } from "vitest";
import { clampWidth, halfStepsOf, spanOf } from "../gridWidth";

describe("card width on the 24-track canvas", () => {
  it("keeps whole columns unchanged", () => {
    expect(spanOf(12)).toBe(24);
    expect(spanOf(6)).toBe(12);
    expect(spanOf(3)).toBe(6);
  });

  it("supports half columns", () => {
    expect(spanOf(6.5)).toBe(13);
    expect(spanOf(1.5)).toBe(3);
  });

  it("snaps stray values to the nearest half column", () => {
    expect(clampWidth(6.26)).toBe(6.5);
    expect(clampWidth(6.24)).toBe(6);
    expect(clampWidth(4.75)).toBe(5);
  });

  it("clamps to the valid range", () => {
    expect(clampWidth(0.2)).toBe(1);
    expect(clampWidth(-3)).toBe(1);
    expect(clampWidth(40)).toBe(12);
    expect(clampWidth(Number.NaN)).toBe(1);
  });

  it("rounds a drag delta to whole tracks", () => {
    expect(halfStepsOf(0, 20)).toBe(0);
    expect(halfStepsOf(19, 20)).toBe(1);
    expect(halfStepsOf(31, 20)).toBe(2);
    expect(halfStepsOf(-41, 20)).toBe(-2);
    expect(halfStepsOf(10, 0)).toBe(0);
  });
});
