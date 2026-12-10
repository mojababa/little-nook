import { describe, expect } from "vitest";

import { test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";

import { createCategory, updateCategory } from "./categories";
import { createItem, getItem } from "./items";
import { setLowStockThreshold } from "./variants";

/** A yarn without variations in a category whose default is `default`. */
async function yarn(ctx: WorkspaceContext, defaultThreshold = "") {
  const category = await createCategory(ctx, {
    name: "Yarn",
    fields: [],
    defaultLowStockThreshold: defaultThreshold,
  });
  if (!category.ok) throw new Error(category.error);
  const item = await createItem(ctx, {
    categoryId: category.value.id,
    name: "Cotton Gold",
    unit: "skein",
  });
  if (!item.ok) throw new Error(item.error);
  return {
    categoryId: category.value.id,
    itemId: item.value.id,
    variantId: item.value.variantId,
  };
}

/** The variant's thresholds as the item page shows them. */
async function thresholds(ctx: WorkspaceContext, ids: { itemId: string }) {
  const item = await getItem(ctx, ids.itemId);
  const [variant] = item!.variants;
  return {
    own: variant.lowStockThreshold,
    effective: variant.effectiveThreshold,
  };
}

describe("low-stock thresholds", () => {
  test("a variant without its own threshold uses its category's default", async ({
    ctx,
  }) => {
    const ids = await yarn(ctx, "5");

    expect(await thresholds(ctx, ids)).toEqual({ own: null, effective: 5 });
  });

  test("a variant's own threshold overrides the category's default", async ({
    ctx,
  }) => {
    const ids = await yarn(ctx, "5");

    const result = await setLowStockThreshold(ctx, {
      id: ids.variantId,
      threshold: "1.5",
    });

    expect(result.ok).toBe(true);
    expect(await thresholds(ctx, ids)).toEqual({ own: 1.5, effective: 1.5 });
  });

  test("clearing a variant's threshold goes back to the category's default", async ({
    ctx,
  }) => {
    const ids = await yarn(ctx, "5");
    await setLowStockThreshold(ctx, { id: ids.variantId, threshold: "2" });

    await setLowStockThreshold(ctx, { id: ids.variantId, threshold: " " });

    expect(await thresholds(ctx, ids)).toEqual({ own: null, effective: 5 });
  });

  test("changing the category's default changes it for variants that inherit it", async ({
    ctx,
  }) => {
    const ids = await yarn(ctx, "5");

    await updateCategory(ctx, {
      id: ids.categoryId,
      name: "Yarn",
      fields: [],
      defaultLowStockThreshold: "3",
    });

    expect(await thresholds(ctx, ids)).toEqual({ own: null, effective: 3 });
  });

  test("without either threshold there is none", async ({ ctx }) => {
    const ids = await yarn(ctx);

    expect(await thresholds(ctx, ids)).toEqual({ own: null, effective: null });
  });

  test("a threshold may be 0, to be told only when a variant runs out", async ({
    ctx,
  }) => {
    const ids = await yarn(ctx, "5");

    await setLowStockThreshold(ctx, { id: ids.variantId, threshold: "0" });

    expect(await thresholds(ctx, ids)).toEqual({ own: 0, effective: 0 });
  });

  test("refuses a threshold that isn't a number of 0 or more", async ({
    ctx,
  }) => {
    const ids = await yarn(ctx);

    for (const threshold of ["-1", "lots", "1.2345"]) {
      expect(
        await setLowStockThreshold(ctx, { id: ids.variantId, threshold }),
      ).toEqual({ ok: false, fieldErrors: { threshold: "invalid-threshold" } });
    }
    expect(
      await createCategory(ctx, {
        name: "Hooks",
        fields: [],
        defaultLowStockThreshold: "-2",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: { defaultLowStockThreshold: "invalid-threshold" },
    });
  });

  test("reads a threshold typed with the user's decimal comma", async ({
    ctx,
  }) => {
    const ids = await yarn(ctx);

    await setLowStockThreshold(ctx, {
      id: ids.variantId,
      threshold: "2,5",
      typedIn: "sr-Latn",
    });

    expect(await thresholds(ctx, ids)).toEqual({ own: 2.5, effective: 2.5 });
  });
});
