import { describe, expect, test } from "vitest";

import { plannedQuantity, type ItemMeasure } from "./materials";

const skeins: ItemMeasure = {
  unit: "skein",
  gramsPerSkein: 50,
  metersPerSkein: 120,
};

describe("the quantity planned for a material slot", () => {
  test("is the slot's when the item is counted the same way", () => {
    expect(
      plannedQuantity(
        { quantity: 2, unit: "piece" },
        { unit: "piece", gramsPerSkein: null, metersPerSkein: null },
      ),
    ).toBe(2);
  });

  test("relates grams and meters to skeins by the item's skein size", () => {
    expect(plannedQuantity({ quantity: 100, unit: "gram" }, skeins)).toBe(2);
    expect(plannedQuantity({ quantity: 60, unit: "meter" }, skeins)).toBe(0.5);
  });

  test("rounds a part of a skein up to the counted decimals", () => {
    // 100 / 30 = 3.3333…: 3.334 skeins cover it, 3.333 don't.
    expect(
      plannedQuantity(
        { quantity: 100, unit: "gram" },
        { ...skeins, gramsPerSkein: 30 },
      ),
    ).toBe(3.334);
  });

  test("is unknown when the units don't relate", () => {
    expect(
      plannedQuantity(
        { quantity: 100, unit: "gram" },
        { ...skeins, gramsPerSkein: null },
      ),
    ).toBeNull();
    expect(
      plannedQuantity(
        { quantity: 2, unit: "skein" },
        {
          unit: "gram",
          gramsPerSkein: null,
          metersPerSkein: null,
        },
      ),
    ).toBeNull();
    expect(
      plannedQuantity(
        { quantity: 3, unit: "piece" },
        { unit: "meter", gramsPerSkein: null, metersPerSkein: null },
      ),
    ).toBeNull();
  });
});
