import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";
import { recordPurchase } from "@/server/ledger/transactions";

import {
  archiveCategory,
  createCategory,
  getCategory,
  updateCategory,
} from "./categories";
import { browseInventory, fieldValueOptions } from "./browse";
import { archiveItem, createItem } from "./items";
import {
  addVariant,
  archiveVariant,
  deleteVariant,
  setLowStockThreshold,
  updateVariant,
} from "./variants";

/**
 * Yarn (Color): Cotton Gold in Red and Blue, Baby Wool in Red.
 * Hooks (Size): a 3.5 mm hook without variations.
 */
async function stash(ctx: WorkspaceContext) {
  const yarnCategory = await createCategory(ctx, {
    name: "Yarn",
    fields: [{ name: "Color", kind: "text" }],
  });
  const hookCategory = await createCategory(ctx, {
    name: "Hooks",
    fields: [{ name: "Size (mm)", kind: "number" }],
  });
  if (!yarnCategory.ok || !hookCategory.ok) throw new Error("categories");
  const [color] = (await getCategory(ctx, yarnCategory.value.id))!.fields;
  const [size] = (await getCategory(ctx, hookCategory.value.id))!.fields;

  const cotton = await createItem(ctx, {
    categoryId: yarnCategory.value.id,
    name: "Cotton Gold",
    unit: "skein",
    fieldValues: { [color.id]: "Red" },
  });
  if (!cotton.ok) throw new Error(cotton.error);
  await updateVariant(ctx, {
    id: cotton.value.variantId,
    name: "Cherry",
    fieldValues: { [color.id]: "Red" },
  });
  const blue = await addVariant(ctx, {
    itemId: cotton.value.id,
    name: "Navy",
    fieldValues: { [color.id]: "Blue" },
  });
  const wool = await createItem(ctx, {
    categoryId: yarnCategory.value.id,
    name: "Baby Wool",
    unit: "gram",
    fieldValues: { [color.id]: "Red" },
  });
  const hook = await createItem(ctx, {
    categoryId: hookCategory.value.id,
    name: "Ergonomic hook",
    unit: "piece",
    fieldValues: { [size.id]: "3.5" },
  });
  if (!blue.ok || !wool.ok || !hook.ok) throw new Error("items");
  return {
    yarnId: yarnCategory.value.id,
    hooksId: hookCategory.value.id,
    color,
    size,
    cottonId: cotton.value.id,
    cherryId: cotton.value.variantId,
    navyId: blue.value.id,
    woolId: wool.value.id,
    woolVariantId: wool.value.variantId,
    hookId: hook.value.id,
  };
}

/** What a browse shows, as "Item: variant, variant" lines. */
async function shown(
  ctx: WorkspaceContext,
  filter: Parameters<typeof browseInventory>[1] = {},
) {
  const items = await browseInventory(ctx, filter);
  return items.map(
    (item) =>
      `${item.name}: ${item.variants.map((variant) => variant.name || "—").join(", ")}`,
  );
}

describe("browseInventory", () => {
  test("lists the workspace's items by name, with their category, variants and stock", async ({
    ctx,
  }) => {
    const ids = await stash(ctx);
    await stash(await createWorkspace());
    await recordPurchase(ctx, {
      variantId: ids.cherryId,
      quantity: "2",
      totalPrice: "6.00",
      date: "2026-11-02",
    });

    const items = await browseInventory(ctx);

    expect(items.map(({ name }) => name)).toEqual([
      "Baby Wool",
      "Cotton Gold",
      "Ergonomic hook",
    ]);
    expect(items[1]).toEqual({
      id: ids.cottonId,
      name: "Cotton Gold",
      hasVariations: true,
      unit: "skein",
      archived: false,
      category: { id: ids.yarnId, name: "Yarn", archived: false },
      variants: [
        {
          id: ids.cherryId,
          name: "Cherry",
          fieldValues: { [ids.color.id]: "Red" },
          archived: false,
          onHand: 2,
          reserved: 0,
          available: 2,
          averageUnitCost: 300,
          lowStockThreshold: null,
          effectiveThreshold: null,
          lowStock: false,
        },
        {
          id: ids.navyId,
          name: "Navy",
          fieldValues: { [ids.color.id]: "Blue" },
          archived: false,
          onHand: 0,
          reserved: 0,
          available: 0,
          averageUnitCost: null,
          lowStockThreshold: null,
          effectiveThreshold: null,
          lowStock: false,
        },
      ],
    });
  });

  test("searches item names, case-insensitively and by part", async ({
    ctx,
  }) => {
    await stash(ctx);

    expect(await shown(ctx, { search: "  gold " })).toEqual([
      "Cotton Gold: Cherry, Navy",
    ]);
  });

  test("searches variant names, showing just the matching variants", async ({
    ctx,
  }) => {
    await stash(ctx);

    expect(await shown(ctx, { search: "navy" })).toEqual(["Cotton Gold: Navy"]);
  });

  test("takes search text literally", async ({ ctx }) => {
    await stash(ctx);

    expect(await shown(ctx, { search: "%" })).toEqual([]);
  });

  test("filters by category", async ({ ctx }) => {
    const ids = await stash(ctx);

    expect(await shown(ctx, { categoryId: ids.hooksId })).toEqual([
      "Ergonomic hook: —",
    ]);
  });

  test("filters by field values, ignoring case, showing just the matching variants", async ({
    ctx,
  }) => {
    const ids = await stash(ctx);

    expect(
      await shown(ctx, {
        categoryId: ids.yarnId,
        fieldValues: { [ids.color.id]: "RED" },
      }),
    ).toEqual(["Baby Wool: —", "Cotton Gold: Cherry"]);
  });

  test("filters by number field values", async ({ ctx }) => {
    const ids = await stash(ctx);

    expect(await shown(ctx, { fieldValues: { [ids.size.id]: "3,5" } })).toEqual(
      ["Ergonomic hook: —"],
    );
    expect(await shown(ctx, { fieldValues: { [ids.size.id]: "4" } })).toEqual(
      [],
    );
  });

  test("ignores blank field filters", async ({ ctx }) => {
    const ids = await stash(ctx);

    expect(
      await shown(ctx, {
        categoryId: ids.hooksId,
        fieldValues: { [ids.size.id]: " " },
      }),
    ).toEqual(["Ergonomic hook: —"]);
  });

  test("filters by low stock, showing just the variants running low", async ({
    ctx,
  }) => {
    const ids = await stash(ctx);
    // Yarn alerts at 2 by default; Navy at 0; hooks never.
    await updateCategory(ctx, {
      id: ids.yarnId,
      name: "Yarn",
      fields: [ids.color],
      defaultLowStockThreshold: "2",
    });
    await setLowStockThreshold(ctx, { id: ids.navyId, threshold: "0" });
    for (const [variantId, quantity] of [
      [ids.cherryId, "2"],
      [ids.navyId, "1"],
      [ids.woolVariantId, "50"],
    ]) {
      const bought = await recordPurchase(ctx, {
        variantId,
        quantity,
        totalPrice: "5",
        date: "2026-11-02",
      });
      if (!bought.ok) throw new Error(bought.error);
    }

    expect(await shown(ctx, { lowStock: true })).toEqual([
      "Cotton Gold: Cherry",
    ]);
  });

  test("tells items with variations apart, even when the filter shows only their unnamed variant", async ({
    ctx,
  }) => {
    const ids = await stash(ctx);
    await updateCategory(ctx, {
      id: ids.yarnId,
      name: "Yarn",
      fields: [ids.color],
      defaultLowStockThreshold: "2",
    });
    const cream = await addVariant(ctx, { itemId: ids.woolId, name: "Cream" });
    if (!cream.ok) throw new Error(cream.error);
    await setLowStockThreshold(ctx, { id: cream.value.id, threshold: "0" });
    const bought = await recordPurchase(ctx, {
      variantId: cream.value.id,
      quantity: "1",
      totalPrice: "5",
      date: "2026-11-02",
    });
    if (!bought.ok) throw new Error(bought.error);

    const [wool] = await browseInventory(ctx, { lowStock: true });
    const hooks = await browseInventory(ctx, { categoryId: ids.hooksId });

    expect(wool).toMatchObject({
      name: "Baby Wool",
      hasVariations: true,
      variants: [{ id: ids.woolVariantId, name: "" }],
    });
    expect(hooks).toMatchObject([
      { name: "Ergonomic hook", hasVariations: false },
    ]);
  });

  test("tells an item left with just a named variant as having variations", async ({
    ctx,
  }) => {
    const ids = await stash(ctx);
    const cream = await addVariant(ctx, { itemId: ids.woolId, name: "Cream" });
    if (!cream.ok) throw new Error(cream.error);
    const deleted = await deleteVariant(ctx, ids.woolVariantId);
    if (!deleted.ok) throw new Error(deleted.error);

    const [wool] = await browseInventory(ctx, { search: "Baby Wool" });

    expect(wool).toMatchObject({
      hasVariations: true,
      variants: [{ name: "Cream" }],
    });
  });

  test("hides archived variants, items and categories, and shows only them when asked", async ({
    ctx,
  }) => {
    const ids = await stash(ctx);
    await archiveVariant(ctx, ids.navyId);
    await archiveItem(ctx, ids.woolId);
    await archiveCategory(ctx, ids.hooksId);

    expect(await shown(ctx)).toEqual(["Cotton Gold: Cherry"]);
    expect(await shown(ctx, { archived: true })).toEqual([
      "Baby Wool: —",
      "Cotton Gold: Navy",
      "Ergonomic hook: —",
    ]);
  });
});

describe("fieldValueOptions", () => {
  test("lists each field's values in use in the category, once each, in order", async ({
    ctx,
  }) => {
    const ids = await stash(ctx);

    expect(await fieldValueOptions(ctx, ids.yarnId)).toEqual({
      [ids.color.id]: ["Blue", "Red"],
    });
  });
});
