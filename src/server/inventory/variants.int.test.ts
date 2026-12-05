import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";
import { recordPurchase } from "@/server/ledger/transactions";

import { createCategory, getCategory, updateCategory } from "./categories";
import { createItem, getItem } from "./items";
import { addVariant, getVariant, updateVariant } from "./variants";

/** A yarn item without variations, in a category with Brand and Color. */
async function cottonGold(ctx: WorkspaceContext) {
  const created = await createCategory(ctx, {
    name: "Yarn",
    fields: [
      { name: "Brand", kind: "text" },
      { name: "Color", kind: "text" },
    ],
  });
  if (!created.ok) throw new Error(created.error);
  const [brand, color] = (await getCategory(ctx, created.value.id))!.fields;
  const item = await createItem(ctx, {
    categoryId: created.value.id,
    name: "Cotton Gold",
    unit: "skein",
    fieldValues: { [brand.id]: "Alize", [color.id]: "Red" },
  });
  if (!item.ok) throw new Error(item.error);
  return {
    categoryId: created.value.id,
    itemId: item.value.id,
    defaultVariantId: item.value.variantId,
    brand,
    color,
  };
}

describe("addVariant", () => {
  test("adds a named variant with its own field values", async ({ ctx }) => {
    const yarn = await cottonGold(ctx);

    const result = await addVariant(ctx, {
      itemId: yarn.itemId,
      name: " Blue ",
      fieldValues: { [yarn.brand.id]: "Alize", [yarn.color.id]: "Blue" },
    });

    if (!result.ok) throw new Error(result.error);
    const item = await getItem(ctx, yarn.itemId);
    expect(item!.variants).toEqual([
      expect.objectContaining({ id: yarn.defaultVariantId }),
      {
        id: result.value.id,
        name: "Blue",
        fieldValues: { [yarn.brand.id]: "Alize", [yarn.color.id]: "Blue" },
        archived: false,
        onHand: 0,
        reserved: 0,
        available: 0,
        averageUnitCost: null,
        lowStockThreshold: null,
        effectiveThreshold: null,
        lowStock: false,
      },
    ]);
  });

  test("refuses a variant without a name", async ({ ctx }) => {
    const yarn = await cottonGold(ctx);

    const result = await addVariant(ctx, { itemId: yarn.itemId, name: " " });

    expect(result).toEqual({ ok: false, error: "name-required" });
  });

  test("refuses another workspace's item", async ({ ctx }) => {
    const theirs = await cottonGold(await createWorkspace());

    const result = await addVariant(ctx, {
      itemId: theirs.itemId,
      name: "Blue",
    });

    expect(result).toEqual({ ok: false, error: "item-not-found" });
  });
});

describe("updateVariant", () => {
  test("changes its name and field values", async ({ ctx }) => {
    const yarn = await cottonGold(ctx);

    const result = await updateVariant(ctx, {
      id: yarn.defaultVariantId,
      name: "Red",
      fieldValues: { [yarn.brand.id]: "Alize", [yarn.color.id]: "Cherry" },
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect((await getItem(ctx, yarn.itemId))!.variants).toEqual([
      expect.objectContaining({
        name: "Red",
        fieldValues: { [yarn.brand.id]: "Alize", [yarn.color.id]: "Cherry" },
      }),
    ]);
  });

  test("lets the only variant of an item stay unnamed", async ({ ctx }) => {
    const yarn = await cottonGold(ctx);

    const result = await updateVariant(ctx, {
      id: yarn.defaultVariantId,
      name: "",
      fieldValues: {},
    });

    expect(result).toEqual({ ok: true, value: undefined });
  });

  test("requires a name once the item has other variants", async ({ ctx }) => {
    const yarn = await cottonGold(ctx);
    await addVariant(ctx, { itemId: yarn.itemId, name: "Blue" });

    const result = await updateVariant(ctx, {
      id: yarn.defaultVariantId,
      name: "",
      fieldValues: {},
    });

    expect(result).toEqual({ ok: false, error: "name-required" });
  });

  test("refuses another workspace's variant", async ({ ctx }) => {
    const theirs = await cottonGold(await createWorkspace());

    const result = await updateVariant(ctx, {
      id: theirs.defaultVariantId,
      name: "Mine now",
      fieldValues: {},
    });

    expect(result).toEqual({ ok: false, error: "not-found" });
  });
});

describe("removing a category field", () => {
  test("drops that field's values from the category's variants", async ({
    ctx,
  }) => {
    const yarn = await cottonGold(ctx);

    await updateCategory(ctx, {
      id: yarn.categoryId,
      name: "Yarn",
      fields: [{ id: yarn.color.id, name: "Color", kind: "text" }],
    });

    expect((await getItem(ctx, yarn.itemId))!.variants[0].fieldValues).toEqual({
      [yarn.color.id]: "Red",
    });
  });
});

describe("getVariant", () => {
  test("returns the variant with its stock and its item", async ({ ctx }) => {
    const yarn = await cottonGold(ctx);
    const blue = await addVariant(ctx, { itemId: yarn.itemId, name: "Blue" });
    if (!blue.ok) throw new Error(blue.error);
    await recordPurchase(ctx, {
      variantId: blue.value.id,
      quantity: "2",
      totalPrice: "7.00",
      date: "2026-11-02",
    });

    const found = await getVariant(ctx, blue.value.id);

    expect(found?.variant).toEqual({
      id: blue.value.id,
      name: "Blue",
      fieldValues: {},
      archived: false,
      onHand: 2,
      reserved: 0,
      available: 2,
      averageUnitCost: 350,
      lowStockThreshold: null,
      effectiveThreshold: null,
      lowStock: false,
    });
    expect(found?.item).toMatchObject({
      id: yarn.itemId,
      name: "Cotton Gold",
      unit: "skein",
      category: { id: yarn.categoryId, name: "Yarn" },
    });
  });

  test("finds nothing in another workspace", async ({ ctx }) => {
    const theirs = await cottonGold(await createWorkspace());

    expect(await getVariant(ctx, theirs.defaultVariantId)).toBeUndefined();
  });
});
