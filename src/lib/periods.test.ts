import { describe, expect, test } from "vitest";

import { resolvePeriod } from "./periods";

const blank = { period: "", from: "", to: "" };

describe("resolvePeriod", () => {
  test("is this month, every day of it, unless another is chosen", () => {
    expect(resolvePeriod(blank, "2026-02-14")).toEqual({
      choice: "month",
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(resolvePeriod({ ...blank, period: "month" }, "2028-02-29")).toEqual({
      choice: "month",
      from: "2028-02-01",
      to: "2028-02-29",
    });
    expect(resolvePeriod({ ...blank, period: "month" }, "2026-12-07")).toEqual({
      choice: "month",
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  test("this year runs from January 1 to December 31", () => {
    expect(resolvePeriod({ ...blank, period: "year" }, "2026-12-07")).toEqual({
      choice: "year",
      from: "2026-01-01",
      to: "2026-12-31",
    });
  });

  test("a custom range is the days given, either way round", () => {
    expect(
      resolvePeriod(
        { period: "custom", from: "2026-03-05", to: "2026-04-20" },
        "2026-12-07",
      ),
    ).toEqual({ choice: "custom", from: "2026-03-05", to: "2026-04-20" });
    expect(
      resolvePeriod(
        { period: "custom", from: "2026-04-20", to: "2026-03-05" },
        "2026-12-07",
      ),
    ).toEqual({ choice: "custom", from: "2026-03-05", to: "2026-04-20" });
  });

  test("a custom range missing a day, or one that isn't a day, is this month", () => {
    for (const range of [
      { from: "2026-03-05", to: "" },
      { from: "", to: "2026-03-05" },
      { from: "2026-02-30", to: "2026-03-05" },
      { from: "yesterday", to: "2026-03-05" },
    ]) {
      expect(
        resolvePeriod({ period: "custom", ...range }, "2026-12-07"),
      ).toEqual({ choice: "month", from: "2026-12-01", to: "2026-12-31" });
    }
  });

  test("an unknown choice is this month", () => {
    expect(
      resolvePeriod({ ...blank, period: "decade" }, "2026-12-07").choice,
    ).toBe("month");
  });
});
