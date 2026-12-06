import { describe, expect, test } from "vitest";

import { priceOffer, type PricingInputs } from "./pricing";

const inputs: PricingInputs = {
  materialCost: 0,
  materialsMarkup: 0,
  estimatedHours: null,
  workspaceRate: null,
  offerHours: null,
  offerRate: null,
};

describe("priceOffer", () => {
  test("rounds to the minor unit without float error", () => {
    // 10 × 1.15 is 11.499999… in floating point, and 0.1 × 1005 is
    // 100.49999…: both are exactly halfway, so they round up.
    expect(
      priceOffer({
        ...inputs,
        materialCost: 10,
        materialsMarkup: 15,
        offerHours: 0.1,
        offerRate: 1005,
      }),
    ).toMatchObject({ labour: 101, costToMake: 111, suggestedPrice: 113 });
  });

  test("prefers the offer's own hours and rate", () => {
    expect(
      priceOffer({
        ...inputs,
        estimatedHours: { hours: 4, source: "projects", projects: 2 },
        workspaceRate: 1000,
        offerHours: 2,
        offerRate: null,
      }),
    ).toMatchObject({
      hours: 2,
      hoursSource: "offer",
      hourlyRate: 1000,
      rateSource: "workspace",
      labour: 2000,
    });
  });
});
