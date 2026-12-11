import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import { createWorkspace, test } from "@tests/integration/fixtures";
import { workspaces } from "@/db/schema";
import type { WorkspaceContext } from "@/server/context";
import {
  archiveCategory,
  createCategory,
  deleteCategory,
  getCategory,
} from "@/server/inventory/categories";
import { archiveItem, createItem, deleteItem } from "@/server/inventory/items";
import {
  addVariant,
  archiveVariant,
  deleteVariant,
  updateVariant,
} from "@/server/inventory/variants";

import {
  addMaterialSlot,
  deleteMaterialSlot,
  getMaterialChoices,
  getMaterialSlots,
  moveMaterialSlot,
  updateMaterialSlot,
} from "./materials";
import { createPattern, deletePattern } from "./patterns";

const { store } = createTestFileStore();

async function newPattern(ctx: WorkspaceContext) {
  const created = await createPattern(ctx, {
    name: "Sleepy bunny",
    difficulty: "",
    estimatedHours: "",
    overview: "",
    links: [],
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

/** A Yarn category with Cotton DK in Cream and Rose, and Safety eyes. */
async function supplies(ctx: WorkspaceContext) {
  const yarn = await createCategory(ctx, { name: "Yarn", fields: [] });
  const eyes = await createCategory(ctx, { name: "Safety eyes", fields: [] });
  if (!yarn.ok || !eyes.ok) throw new Error("No categories");
  const cotton = await createItem(ctx, {
    categoryId: yarn.value.id,
    name: "Cotton DK",
    unit: "skein",
  });
  if (!cotton.ok) throw new Error(cotton.error);
  await updateVariant(ctx, {
    id: cotton.value.variantId,
    name: "Cream",
    fieldValues: {},
  });
  const rose = await addVariant(ctx, {
    itemId: cotton.value.id,
    name: "Rose",
  });
  if (!rose.ok) throw new Error(rose.error);
  return {
    yarnId: yarn.value.id,
    eyesId: eyes.value.id,
    cottonId: cotton.value.id,
    creamId: cotton.value.variantId,
    roseId: rose.value.id,
  };
}

type SlotDetails = Omit<Parameters<typeof addMaterialSlot>[1], "patternId">;

/** A slot's details as its form sends them, blank but for `details`. */
const slot = (patternId: string, details: Partial<SlotDetails>) => ({
  patternId,
  label: "",
  categoryId: "",
  description: "",
  quantity: "",
  unit: "",
  suggestedItemId: "",
  suggestedVariantId: "",
  ...details,
});

/** Adds a slot taking 100 g of the category, returning its id. */
async function newSlot(
  ctx: WorkspaceContext,
  patternId: string,
  label: string,
  categoryId: string,
) {
  const added = await addMaterialSlot(
    ctx,
    slot(patternId, { label, categoryId, quantity: "100", unit: "gram" }),
  );
  if (!added.ok) throw new Error(added.error);
  return added.value.id;
}

const labels = async (ctx: WorkspaceContext, patternId: string) =>
  (await getMaterialSlots(ctx, patternId)).map((slot) => slot.label);

describe("material slots", () => {
  test("lists a pattern's slots in the order added", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);
    await addMaterialSlot(
      ctx,
      slot(patternId, {
        label: " Color A – main ",
        categoryId: s.yarnId,
        description: " DK cotton ",
        quantity: "100",
        unit: "gram",
        suggestedItemId: s.cottonId,
        suggestedVariantId: s.roseId,
      }),
    );
    await addMaterialSlot(
      ctx,
      slot(patternId, {
        label: "Safety eyes",
        categoryId: s.eyesId,
        description: "10 mm",
        quantity: "2",
        unit: "piece",
      }),
    );

    expect(await getMaterialSlots(ctx, patternId)).toMatchObject([
      {
        label: "Color A – main",
        category: { id: s.yarnId, name: "Yarn" },
        description: "DK cotton",
        quantity: 100,
        unit: "gram",
        suggestedItem: { id: s.cottonId, name: "Cotton DK" },
        suggestedVariant: { id: s.roseId, name: "Rose" },
      },
      {
        label: "Safety eyes",
        category: { id: s.eyesId, name: "Safety eyes" },
        description: "10 mm",
        quantity: 2,
        unit: "piece",
        suggestedItem: null,
        suggestedVariant: null,
      },
    ]);
  });

  test("reads the quantity as typed in the user's language", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const { yarnId } = await supplies(ctx);
    const yarn = { label: "Yarn", categoryId: yarnId, unit: "skein" };
    await addMaterialSlot(
      ctx,
      slot(patternId, { ...yarn, quantity: "1,5", typedIn: "sr-Latn" }),
    );

    expect(await getMaterialSlots(ctx, patternId)).toMatchObject([
      { quantity: 1.5 },
    ]);
  });

  test("refuses a slot without a label, category, quantity or unit", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const { yarnId } = await supplies(ctx);
    const valid = {
      label: "Color A",
      categoryId: yarnId,
      quantity: "100",
      unit: "gram",
    };
    const refusal = (details: Partial<typeof valid>) =>
      addMaterialSlot(ctx, slot(patternId, { ...valid, ...details }));
    const refused = (fieldErrors: object) => ({ ok: false, fieldErrors });

    expect(await refusal({ label: "  " })).toEqual(
      refused({ label: "label-required" }),
    );
    expect(await refusal({ categoryId: "" })).toEqual(
      refused({ categoryId: "category-required" }),
    );
    for (const quantity of ["", "0", "-2", "lots", "0.0005"]) {
      expect(await refusal({ quantity })).toEqual(
        refused({ quantity: "invalid-quantity" }),
      );
    }
    expect(await refusal({ unit: "" })).toEqual({
      ok: false,
      error: "invalid-unit",
    });
    expect(await refusal({ unit: "bucket" })).toEqual({
      ok: false,
      error: "invalid-unit",
    });
    expect(await getMaterialSlots(ctx, patternId)).toEqual([]);
  });

  test("refuses every wrong input at once, beside a wrong unit", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);

    expect(
      await addMaterialSlot(
        ctx,
        slot(patternId, {
          label: " ",
          categoryId: "",
          quantity: "lots",
          unit: "bucket",
        }),
      ),
    ).toEqual({
      ok: false,
      error: "invalid-unit",
      fieldErrors: {
        label: "label-required",
        categoryId: "category-required",
        quantity: "invalid-quantity",
      },
    });
    const id = await newSlot(ctx, patternId, "Color A", s.yarnId);
    expect(
      await updateMaterialSlot(ctx, {
        ...slot(patternId, { categoryId: s.yarnId, unit: "gram" }),
        id,
      }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        label: "label-required",
        quantity: "invalid-quantity",
      },
    });
    expect(await labels(ctx, patternId)).toEqual(["Color A"]);
  });

  test("refuses a category, item or variant the workspace doesn't have", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);
    const other = await supplies(await createWorkspace());
    const refusal = async (details: Partial<SlotDetails>) => {
      const added = await addMaterialSlot(
        ctx,
        slot(patternId, {
          label: "Color A",
          categoryId: s.yarnId,
          quantity: "100",
          unit: "gram",
          ...details,
        }),
      );
      return added.ok ? "added" : added.error;
    };

    expect(await refusal({ categoryId: "not-an-id" })).toBe(
      "category-not-found",
    );
    expect(await refusal({ categoryId: other.yarnId })).toBe(
      "category-not-found",
    );
    expect(await refusal({ suggestedItemId: other.cottonId })).toBe(
      "invalid-suggestion",
    );
    expect(
      await refusal({
        suggestedItemId: s.cottonId,
        suggestedVariantId: other.roseId,
      }),
    ).toBe("invalid-suggestion");
    expect(await getMaterialSlots(ctx, patternId)).toEqual([]);
  });

  test("suggests only an item of the slot's category, and a variant of that item", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);
    const refusal = async (details: Partial<SlotDetails>) => {
      const added = await addMaterialSlot(
        ctx,
        slot(patternId, {
          label: "Eyes",
          categoryId: s.eyesId,
          quantity: "2",
          unit: "piece",
          ...details,
        }),
      );
      return added.ok ? "added" : added.error;
    };

    // Cotton DK is yarn, not safety eyes.
    expect(await refusal({ suggestedItemId: s.cottonId })).toBe(
      "invalid-suggestion",
    );
    // A variant on its own, without its item.
    expect(
      await refusal({ categoryId: s.yarnId, suggestedVariantId: s.roseId }),
    ).toBe("invalid-suggestion");
    // An item without variations has only its unnamed default variant,
    // which is the item itself, not a variation to suggest.
    const black = await createItem(ctx, {
      categoryId: s.eyesId,
      name: "Black 10 mm",
      unit: "piece",
    });
    if (!black.ok) throw new Error(black.error);
    expect(
      await refusal({
        suggestedItemId: black.value.id,
        suggestedVariantId: black.value.variantId,
      }),
    ).toBe("invalid-suggestion");
    expect(await getMaterialSlots(ctx, patternId)).toEqual([]);
  });

  test("takes archived inventory only where the slot already had it", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);
    const yarn = {
      label: "Color A",
      categoryId: s.yarnId,
      quantity: "100",
      unit: "gram",
      suggestedItemId: s.cottonId,
      suggestedVariantId: s.roseId,
    };
    const added = await addMaterialSlot(ctx, slot(patternId, yarn));
    if (!added.ok) throw new Error(added.error);
    await archiveVariant(ctx, s.roseId);
    await archiveCategory(ctx, s.eyesId);

    // Kept on edit...
    expect(
      await updateMaterialSlot(ctx, {
        ...slot(patternId, { ...yarn, label: "Color A – main" }),
        id: added.value.id,
      }),
    ).toEqual({ ok: true });
    // ...but not newly picked.
    expect(await addMaterialSlot(ctx, slot(patternId, yarn))).toEqual({
      ok: false,
      error: "invalid-suggestion",
    });
    expect(
      await updateMaterialSlot(ctx, {
        ...slot(patternId, {
          ...yarn,
          categoryId: s.eyesId,
          suggestedItemId: "",
          suggestedVariantId: "",
        }),
        id: added.value.id,
      }),
    ).toEqual({ ok: false, error: "category-not-found" });
    expect(await labels(ctx, patternId)).toEqual(["Color A – main"]);
  });

  test("changes a slot's details, checked like a new one's", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);
    const id = await newSlot(ctx, patternId, "Color A", s.yarnId);
    const edit = (details: Partial<SlotDetails>) =>
      updateMaterialSlot(ctx, {
        ...slot(patternId, {
          label: "Eyes",
          categoryId: s.eyesId,
          description: "12 mm",
          quantity: "2",
          unit: "piece",
          ...details,
        }),
        id,
      });

    expect(await edit({ quantity: "0" })).toEqual({
      ok: false,
      fieldErrors: { quantity: "invalid-quantity" },
    });
    expect(await edit({ suggestedItemId: s.cottonId })).toEqual({
      ok: false,
      error: "invalid-suggestion",
    });
    expect(await edit({})).toEqual({ ok: true });

    expect(await getMaterialSlots(ctx, patternId)).toMatchObject([
      {
        id,
        label: "Eyes",
        category: { id: s.eyesId },
        description: "12 mm",
        quantity: 2,
        unit: "piece",
        suggestedItem: null,
      },
    ]);
  });

  test("moves a slot to another place, or as far as it goes", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const { yarnId } = await supplies(ctx);
    const a = await newSlot(ctx, patternId, "A", yarnId);
    await newSlot(ctx, patternId, "B", yarnId);
    const c = await newSlot(ctx, patternId, "C", yarnId);

    await moveMaterialSlot(ctx, { id: c, to: 1 });
    expect(await labels(ctx, patternId)).toEqual(["C", "A", "B"]);
    await moveMaterialSlot(ctx, { id: a, to: 3 });
    expect(await labels(ctx, patternId)).toEqual(["C", "B", "A"]);
    await moveMaterialSlot(ctx, { id: c, to: 99 });
    expect(await labels(ctx, patternId)).toEqual(["B", "A", "C"]);
  });

  test("deletes a slot, keeping the order of the rest", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const { yarnId } = await supplies(ctx);
    const a = await newSlot(ctx, patternId, "A", yarnId);
    const b = await newSlot(ctx, patternId, "B", yarnId);
    await newSlot(ctx, patternId, "C", yarnId);

    expect(await deleteMaterialSlot(ctx, b)).toEqual({ ok: true });
    expect(await labels(ctx, patternId)).toEqual(["A", "C"]);
    // No gap is left where B was: A moves past C.
    await moveMaterialSlot(ctx, { id: a, to: 2 });
    await newSlot(ctx, patternId, "D", yarnId);
    expect(await labels(ctx, patternId)).toEqual(["C", "A", "D"]);
  });

  test("only changes the workspace's own slots", async ({ ctx }) => {
    const other = await createWorkspace();
    const otherSupplies = await supplies(other);
    const id = await newSlot(
      other,
      await newPattern(other),
      "Color A",
      otherSupplies.yarnId,
    );
    const { yarnId } = await supplies(ctx);
    const details = {
      label: "Mine now",
      categoryId: yarnId,
      quantity: "1",
      unit: "skein",
    };

    expect(
      await updateMaterialSlot(ctx, { ...slot("", details), id }),
    ).toMatchObject({ ok: false, error: "not-found" });
    expect(await moveMaterialSlot(ctx, { id, to: 1 })).toMatchObject({
      ok: false,
      error: "not-found",
    });
    expect(await deleteMaterialSlot(ctx, id)).toMatchObject({
      ok: false,
      error: "not-found",
    });
    expect(
      await updateMaterialSlot(ctx, { ...slot("", details), id: "x" }),
    ).toMatchObject({ ok: false, error: "not-found" });
  });

  test("keeps the inventory it uses from being deleted, until its pattern is", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);
    await addMaterialSlot(
      ctx,
      slot(patternId, {
        label: "Color A",
        categoryId: s.yarnId,
        quantity: "100",
        unit: "gram",
        suggestedItemId: s.cottonId,
        suggestedVariantId: s.roseId,
      }),
    );
    const inHistory = { ok: false, error: "in-history" };

    expect(await deleteVariant(ctx, s.roseId)).toEqual(inHistory);
    expect(await deleteItem(ctx, s.cottonId)).toEqual(inHistory);
    expect(await deleteCategory(ctx, s.yarnId)).toEqual(inHistory);

    expect(await deletePattern({ ...ctx, files: store }, patternId)).toEqual({
      ok: true,
    });
    expect(await deleteCategory(ctx, s.yarnId)).toEqual({ ok: true });
  });

  test("still shows what it uses once that's archived", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const s = await supplies(ctx);
    await addMaterialSlot(
      ctx,
      slot(patternId, {
        label: "Color A",
        categoryId: s.yarnId,
        quantity: "100",
        unit: "gram",
        suggestedItemId: s.cottonId,
        suggestedVariantId: s.roseId,
      }),
    );
    await archiveVariant(ctx, s.roseId);

    expect(await getMaterialSlots(ctx, patternId)).toMatchObject([
      {
        category: { name: "Yarn", archived: false },
        suggestedItem: { name: "Cotton DK", archived: false },
        suggestedVariant: { name: "Rose", archived: true },
      },
    ]);
  });

  test("goes with its workspace", async () => {
    const ctx = await createWorkspace();
    const s = await supplies(ctx);
    await newSlot(ctx, await newPattern(ctx), "Color A", s.yarnId);

    await ctx.db.delete(workspaces).where(eq(workspaces.id, ctx.workspaceId));

    expect(await getCategory(ctx, s.yarnId)).toBeUndefined();
  });

  test("offers the categories, items and variants in use to choose from", async ({
    ctx,
  }) => {
    const s = await supplies(ctx);
    const beads = await createCategory(ctx, { name: "Beads", fields: [] });
    if (!beads.ok) throw new Error(beads.error);
    await archiveCategory(ctx, beads.value.id);
    const plain = await createItem(ctx, {
      categoryId: s.eyesId,
      name: "Black 10 mm",
      unit: "piece",
    });
    const old = await createItem(ctx, {
      categoryId: s.eyesId,
      name: "Amber 8 mm",
      unit: "piece",
    });
    if (!plain.ok || !old.ok) throw new Error("No eyes");
    await archiveItem(ctx, old.value.id);
    await archiveVariant(ctx, s.creamId);

    expect(await getMaterialChoices(ctx)).toEqual([
      {
        id: s.eyesId,
        name: "Safety eyes",
        // An item without variations offers none.
        items: [
          {
            id: plain.value.id,
            name: "Black 10 mm",
            unit: "piece",
            variants: [],
          },
        ],
      },
      {
        id: s.yarnId,
        name: "Yarn",
        items: [
          {
            id: s.cottonId,
            name: "Cotton DK",
            unit: "skein",
            variants: [{ id: s.roseId, name: "Rose" }],
          },
        ],
      },
    ]);
  });

  test("refuses a slot for a pattern the workspace doesn't have", async ({
    ctx,
  }) => {
    const { yarnId } = await supplies(ctx);
    const otherPattern = await newPattern(await createWorkspace());
    const details = {
      label: "Color A",
      categoryId: yarnId,
      quantity: "100",
      unit: "gram",
    };

    expect(await addMaterialSlot(ctx, slot(otherPattern, details))).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await addMaterialSlot(ctx, slot("not-an-id", details))).toEqual({
      ok: false,
      error: "not-found",
    });
  });
});
