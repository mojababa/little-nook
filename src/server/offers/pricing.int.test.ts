import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { MemberContext } from "@/server/accounts/workspace-context";
import { setWorkspacePricing } from "@/server/accounts/workspaces";
import type { StorageContext } from "@/server/files/files";
import { createCategory } from "@/server/inventory/categories";
import { createItem } from "@/server/inventory/items";
import { addVariant } from "@/server/inventory/variants";
import { recordPurchase } from "@/server/ledger/transactions";
import { addMaterialSlot } from "@/server/patterns/materials";
import { createPattern } from "@/server/patterns/patterns";
import { createProject, moveProject } from "@/server/projects/projects";
import { addWorkSession } from "@/server/projects/work-sessions";

import { createOffer, getOffer, updateOffer, type OfferInput } from "./offers";
import { getOfferPricing } from "./pricing";

const { store } = createTestFileStore();

const test = base.extend<{ ctx: StorageContext & MemberContext }>({
  ctx: async ({}, provide) => {
    const workspace = await createWorkspace();
    await provide({ ...(await addMember(workspace)), files: store });
  },
});

/** Unwraps a result a test expects to succeed. */
function value<T>(
  result: { ok: true; value: T } | { ok: false; error?: string },
) {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/** Records buying `quantity` of the variant for `totalPrice` (EUR). */
async function buy(
  ctx: StorageContext,
  variantId: string,
  quantity: string,
  totalPrice: string,
) {
  value(
    await recordPurchase(ctx, {
      variantId,
      quantity,
      totalPrice,
      date: "2026-11-01",
    }),
  );
}

async function newPattern(ctx: StorageContext, estimatedHours = "") {
  return value(
    await createPattern(ctx, {
      name: "Sleepy bunny",
      difficulty: "",
      estimatedHours,
      overview: "",
      links: [],
    }),
  ).id;
}

const offerDetails: OfferInput = {
  name: "Sleepy bunny",
  description: "",
  patternId: "",
  listedPrice: "",
  hourlyRate: "",
  estimatedHours: "",
};

async function newOffer(ctx: StorageContext, input: Partial<OfferInput>) {
  return value(await createOffer(ctx, { ...offerDetails, ...input })).id;
}

async function pricingOf(ctx: StorageContext, offerId: string) {
  const pricing = await getOfferPricing(ctx, offerId);
  if (!pricing) throw new Error("no pricing");
  return pricing;
}

/**
 * A bunny pattern with a 3 hour estimate, taking (from what the workspace
 * bought):
 * - Color A: 100 g of Cotton DK in Rose, 50 g skeins at €3.50 on average
 *   (2 for €6, then 2 for €8): 2 skeins, €7.00.
 * - Color B: 25 g of Cotton DK in any colour, €3.80 a skein across Rose and
 *   Mint (1 for €5): half a skein, €1.90.
 * - Eyes: 2 Safety eyes, 20 cents each: €0.40.
 * - Stuffing: 30 g of Fiberfill, never bought.
 * - Trim: 2 m of Cotton DK, whose skeins have no length.
 * - Ribbon: some yarn, no item suggested.
 * Together €9.30.
 */
async function bunnyPattern(ctx: StorageContext) {
  const yarn = value(await createCategory(ctx, { name: "Yarn", fields: [] }));
  const eyes = value(await createCategory(ctx, { name: "Eyes", fields: [] }));
  const stuffing = value(
    await createCategory(ctx, { name: "Stuffing", fields: [] }),
  );
  const cotton = value(
    await createItem(ctx, {
      categoryId: yarn.id,
      name: "Cotton DK",
      unit: "skein",
      gramsPerSkein: "50",
    }),
  );
  const rose = value(
    await addVariant(ctx, { itemId: cotton.id, name: "Rose" }),
  ).id;
  const mint = value(
    await addVariant(ctx, { itemId: cotton.id, name: "Mint" }),
  ).id;
  await buy(ctx, rose, "2", "6");
  await buy(ctx, rose, "2", "8");
  await buy(ctx, mint, "1", "5");
  const safetyEyes = value(
    await createItem(ctx, {
      categoryId: eyes.id,
      name: "Safety eyes 10 mm",
      unit: "piece",
    }),
  );
  await buy(ctx, safetyEyes.variantId, "10", "2");
  const fiberfill = value(
    await createItem(ctx, {
      categoryId: stuffing.id,
      name: "Fiberfill",
      unit: "gram",
    }),
  );

  const patternId = await newPattern(ctx, "3");
  const slots = [
    {
      label: "Color A",
      categoryId: yarn.id,
      quantity: "100",
      unit: "gram",
      suggestedItemId: cotton.id,
      suggestedVariantId: rose,
    },
    {
      label: "Color B",
      categoryId: yarn.id,
      quantity: "25",
      unit: "gram",
      suggestedItemId: cotton.id,
    },
    {
      label: "Eyes",
      categoryId: eyes.id,
      quantity: "2",
      unit: "piece",
      suggestedItemId: safetyEyes.id,
    },
    {
      label: "Stuffing",
      categoryId: stuffing.id,
      quantity: "30",
      unit: "gram",
      suggestedItemId: fiberfill.id,
    },
    {
      label: "Trim",
      categoryId: yarn.id,
      quantity: "2",
      unit: "meter",
      suggestedItemId: cotton.id,
    },
    { label: "Ribbon", categoryId: yarn.id, quantity: "1", unit: "meter" },
  ];
  for (const slot of slots) {
    value(
      await addMaterialSlot(ctx, {
        patternId,
        description: "",
        suggestedItemId: "",
        suggestedVariantId: "",
        ...slot,
      }),
    );
  }
  return patternId;
}

describe("an offer's price estimate", () => {
  test("prices the pattern's materials at their average cost", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx, { patternId: await bunnyPattern(ctx) });

    const pricing = await pricingOf(ctx, offerId);

    expect(pricing.materials).toEqual([
      expect.objectContaining({
        label: "Color A",
        pricedBy: { item: "Cotton DK", variant: "Rose" },
        quantity: 2,
        unit: "skein",
        cost: 700,
        unpriced: null,
      }),
      expect.objectContaining({
        label: "Color B",
        pricedBy: { item: "Cotton DK", variant: null },
        quantity: 0.5,
        unit: "skein",
        cost: 190,
        unpriced: null,
      }),
      expect.objectContaining({
        label: "Eyes",
        pricedBy: { item: "Safety eyes 10 mm", variant: null },
        quantity: 2,
        unit: "piece",
        cost: 40,
        unpriced: null,
      }),
      expect.objectContaining({
        label: "Stuffing",
        quantity: 30,
        unit: "gram",
        cost: null,
        unpriced: "never-bought",
      }),
      expect.objectContaining({
        label: "Trim",
        quantity: null,
        cost: null,
        unpriced: "units-differ",
      }),
      expect.objectContaining({
        label: "Ribbon",
        pricedBy: null,
        quantity: null,
        unit: null,
        cost: null,
        unpriced: "no-suggestion",
      }),
    ]);
    expect(pricing.inputs.materialCost).toBe(930);
  });

  test("prices a suggested variant never bought at its item's typical cost, each slot to the cent", async ({
    ctx,
  }) => {
    const notions = value(
      await createCategory(ctx, { name: "Notions", fields: [] }),
    );
    const buttons = value(
      await createItem(ctx, {
        categoryId: notions.id,
        name: "Button",
        unit: "piece",
      }),
    );
    const red = value(
      await addVariant(ctx, { itemId: buttons.id, name: "Red" }),
    ).id;
    const blue = value(
      await addVariant(ctx, { itemId: buttons.id, name: "Blue" }),
    ).id;
    // 33⅓ cents a button.
    await buy(ctx, red, "3", "1");
    const patternId = await newPattern(ctx);
    for (const [label, suggestedVariantId] of [
      ["Nose", blue],
      ["Eye", red],
      ["Tail", ""],
    ]) {
      value(
        await addMaterialSlot(ctx, {
          patternId,
          label,
          description: "",
          categoryId: notions.id,
          quantity: "1",
          unit: "piece",
          suggestedItemId: buttons.id,
          suggestedVariantId,
        }),
      );
    }
    const offerId = await newOffer(ctx, { patternId });

    const pricing = await pricingOf(ctx, offerId);

    expect(pricing.materials).toEqual([
      expect.objectContaining({
        label: "Nose",
        pricedBy: { item: "Button", variant: null },
        unboughtVariant: "Blue",
        cost: 33,
        unpriced: null,
      }),
      expect.objectContaining({
        label: "Eye",
        pricedBy: { item: "Button", variant: "Red" },
        unboughtVariant: null,
        cost: 33,
      }),
      expect.objectContaining({
        label: "Tail",
        pricedBy: { item: "Button", variant: null },
        unboughtVariant: null,
        cost: 33,
      }),
    ]);
    // What the slots add up to, not the unrounded 100 cents.
    expect(pricing.inputs.materialCost).toBe(99);
  });

  test("adds the hours at the hourly rate, and the markup on materials for the suggested price", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx, { patternId: await bunnyPattern(ctx) });
    value(
      await setWorkspacePricing(ctx, {
        hourlyRate: "12",
        materialsMarkup: "25",
      }),
    );

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      hours: 3,
      hoursSource: "pattern",
      hourlyRate: 1200,
      rateSource: "workspace",
      labour: 3600,
      // €9.30 + 3 × €12
      costToMake: 4530,
      // €9.30 × 1.25, rounded to the cent, + 3 × €12
      suggestedPrice: 4763,
    });
  });

  test("has no cost to make or suggested price without an hourly rate or hours", async ({
    ctx,
  }) => {
    const withHours = await newOffer(ctx, {
      patternId: await newPattern(ctx, "2"),
    });
    const withoutHours = await newOffer(ctx, {
      patternId: await newPattern(ctx),
    });

    expect(await pricingOf(ctx, withHours)).toMatchObject({
      hours: 2,
      hourlyRate: null,
      rateSource: null,
      costToMake: null,
      suggestedPrice: null,
    });
    value(
      await setWorkspacePricing(ctx, { hourlyRate: "10", materialsMarkup: "" }),
    );
    expect(await pricingOf(ctx, withoutHours)).toMatchObject({
      hours: null,
      hoursSource: null,
      hourlyRate: 1000,
      costToMake: null,
      suggestedPrice: null,
    });
  });

  test("counts no materials for an offer without a pattern", async ({
    ctx,
  }) => {
    value(
      await setWorkspacePricing(ctx, { hourlyRate: "10", materialsMarkup: "" }),
    );
    const offerId = await newOffer(ctx, { estimatedHours: "1.5" });

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      materials: [],
      inputs: { materialCost: 0, estimatedHours: null },
      hours: 1.5,
      hoursSource: "offer",
      costToMake: 1500,
      suggestedPrice: 1500,
    });
  });

  test("follows the average cost as more is bought", async ({ ctx }) => {
    const yarn = value(await createCategory(ctx, { name: "Yarn", fields: [] }));
    const cotton = value(
      await createItem(ctx, {
        categoryId: yarn.id,
        name: "Cotton DK",
        unit: "skein",
      }),
    );
    await buy(ctx, cotton.variantId, "1", "3");
    const patternId = await newPattern(ctx);
    value(
      await addMaterialSlot(ctx, {
        patternId,
        label: "Main",
        categoryId: yarn.id,
        description: "",
        quantity: "1",
        unit: "skein",
        suggestedItemId: cotton.id,
        suggestedVariantId: "",
      }),
    );
    const offerId = await newOffer(ctx, { patternId });
    expect((await pricingOf(ctx, offerId)).inputs.materialCost).toBe(300);

    await buy(ctx, cotton.variantId, "1", "4");

    expect((await pricingOf(ctx, offerId)).inputs.materialCost).toBe(350);
  });

  test("isn't given for another workspace's offer", async ({ ctx }) => {
    const theirs = await newOffer(
      { ...(await createWorkspace()), files: store },
      {},
    );

    expect(await getOfferPricing(ctx, theirs)).toBeUndefined();
    expect(await getOfferPricing(ctx, "not-an-id")).toBeUndefined();
  });
});

/** An instant on 1 November 2026, at `time` UTC. */
const nov1 = (time: string) => `2026-11-01T${time}Z`;

describe("the hours an offer's piece takes", () => {
  /** Starts a project from the pattern and times it for `sessions`. */
  async function timedProject(
    ctx: StorageContext & MemberContext,
    patternId: string,
    sessions: [start: string, end: string][],
  ) {
    const { id } = value(
      await createProject(ctx, {
        name: "",
        patternId,
        offerId: "",
        clientName: "",
        dueDate: "",
        agreedPrice: "",
        notes: "",
      }),
    );
    for (const [start, end] of sessions) {
      value(
        await addWorkSession(ctx, {
          projectId: id,
          startedAt: nov1(start),
          endedAt: nov1(end),
        }),
      );
    }
    return id;
  }

  async function move(
    ctx: StorageContext,
    id: string,
    to: "in_progress" | "done",
  ) {
    const moved = await moveProject(ctx, {
      id,
      to,
      used: to === "done" ? [] : undefined,
    });
    if (!moved.ok || !moved.value.moved) throw new Error(JSON.stringify(moved));
  }

  async function finish(ctx: StorageContext, id: string) {
    await move(ctx, id, "in_progress");
    await move(ctx, id, "done");
  }

  test("come from the pattern's estimate until a finished project is timed", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx, "5");
    const offerId = await newOffer(ctx, { patternId });
    // Timed, but not finished yet.
    const working = await timedProject(ctx, patternId, [["08:00", "18:00"]]);
    await move(ctx, working, "in_progress");
    // Finished, but never timed.
    await finish(ctx, await timedProject(ctx, patternId, []));

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      hours: 5,
      hoursSource: "pattern",
      inputs: {
        estimatedHours: { hours: 5, source: "pattern", projects: 0 },
      },
    });
  });

  test("are the average timed on the pattern's finished projects once there are any", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx, "5");
    const offerId = await newOffer(ctx, { patternId });
    const first = await timedProject(ctx, patternId, [["09:00", "10:20"]]);
    const second = await timedProject(ctx, patternId, [
      ["11:00", "12:00"],
      ["13:00", "14:00"],
    ]);
    await finish(ctx, first);
    await finish(ctx, second);
    // Sold pieces count too.
    expect(
      await moveProject(ctx, {
        id: second,
        to: "sold",
        sale: { price: "40", buyer: "" },
      }),
    ).toMatchObject({ ok: true, value: { moved: true } });
    // Other patterns' projects don't.
    const other = await timedProject(ctx, await newPattern(ctx), [
      ["15:00", "20:00"],
    ]);
    await finish(ctx, other);

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      // (1 h 20 min + 2 h) / 2, to the hundredth.
      hours: 1.67,
      hoursSource: "projects",
      inputs: {
        estimatedHours: { hours: 1.67, source: "projects", projects: 2 },
      },
    });
  });

  test("come from finished projects even without a pattern estimate", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const offerId = await newOffer(ctx, { patternId });
    expect((await pricingOf(ctx, offerId)).hours).toBeNull();

    await finish(ctx, await timedProject(ctx, patternId, [["09:00", "11:30"]]));

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      hours: 2.5,
      hoursSource: "projects",
    });
  });
});

describe("an offer's own hours, rate and price", () => {
  test("replace the estimate and the workspace's rate", async ({ ctx }) => {
    const patternId = await bunnyPattern(ctx);
    value(
      await setWorkspacePricing(ctx, {
        hourlyRate: "12",
        materialsMarkup: "25",
      }),
    );
    const offerId = await newOffer(ctx, {
      patternId,
      estimatedHours: "2.5",
      hourlyRate: "20",
      listedPrice: "55",
    });

    expect(await getOffer(ctx, offerId)).toMatchObject({
      estimatedHours: 2.5,
      hourlyRate: 2000,
      listedPrice: 5500,
    });
    expect(await pricingOf(ctx, offerId)).toMatchObject({
      hours: 2.5,
      hoursSource: "offer",
      hourlyRate: 2000,
      rateSource: "offer",
      // The estimate is still there for the form.
      inputs: {
        estimatedHours: { hours: 3, source: "pattern" },
        workspaceRate: 1200,
        offerHours: 2.5,
        offerRate: 2000,
      },
      labour: 5000,
      costToMake: 5930,
      // €9.30 × 1.25 + 2.5 × €20
      suggestedPrice: 6163,
    });
  });

  test("go back to the estimate and the workspace's rate when cleared", async ({
    ctx,
  }) => {
    value(
      await setWorkspacePricing(ctx, { hourlyRate: "12", materialsMarkup: "" }),
    );
    const patternId = await newPattern(ctx, "3");
    const offerId = await newOffer(ctx, {
      patternId,
      estimatedHours: "2",
      hourlyRate: "20",
    });

    value(
      await updateOffer(ctx, {
        id: offerId,
        ...offerDetails,
        patternId,
      }),
    );

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      hours: 3,
      hoursSource: "pattern",
      hourlyRate: 1200,
      rateSource: "workspace",
      suggestedPrice: 3600,
    });
  });

  test("leave the listed price as the maker set it", async ({ ctx }) => {
    value(
      await setWorkspacePricing(ctx, { hourlyRate: "12", materialsMarkup: "" }),
    );
    const offerId = await newOffer(ctx, {
      patternId: await newPattern(ctx, "3"),
      listedPrice: "30",
    });

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      suggestedPrice: 3600,
    });
    expect(await getOffer(ctx, offerId)).toMatchObject({ listedPrice: 3000 });
  });

  test("a zero rate prices the hours at nothing", async ({ ctx }) => {
    value(
      await setWorkspacePricing(ctx, { hourlyRate: "12", materialsMarkup: "" }),
    );
    const offerId = await newOffer(ctx, {
      patternId: await newPattern(ctx, "3"),
      hourlyRate: "0",
    });

    expect(await pricingOf(ctx, offerId)).toMatchObject({
      hourlyRate: 0,
      rateSource: "offer",
      costToMake: 0,
      suggestedPrice: 0,
    });
  });

  test("are refused unless they are amounts and hours", async ({ ctx }) => {
    const offerId = await newOffer(ctx, { hourlyRate: "20" });
    const edit = (input: Partial<OfferInput>) =>
      updateOffer(ctx, { id: offerId, ...offerDetails, ...input });

    expect(await edit({ hourlyRate: "-1" })).toEqual({
      ok: false,
      fieldErrors: { hourlyRate: "invalid-hourly-rate" },
    });
    expect(await edit({ hourlyRate: "12.345" })).toEqual({
      ok: false,
      fieldErrors: { hourlyRate: "invalid-hourly-rate" },
    });
    expect(await edit({ estimatedHours: "0" })).toEqual({
      ok: false,
      fieldErrors: { estimatedHours: "invalid-hours" },
    });
    expect(await edit({ estimatedHours: "1.234" })).toEqual({
      ok: false,
      fieldErrors: { estimatedHours: "invalid-hours" },
    });
    expect(await getOffer(ctx, offerId)).toMatchObject({
      hourlyRate: 2000,
      estimatedHours: null,
    });
  });
});
