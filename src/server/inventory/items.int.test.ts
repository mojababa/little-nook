import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";

import { createCategory, getCategory } from "./categories";
import { createItem, getItem, updateItem } from "./items";

async function yarnCategory(ctx: WorkspaceContext) {
  const created = await createCategory(ctx, {
    name: "Yarn",
    fields: [
      { name: "Brand", kind: "text" },
      { name: "Weight (g)", kind: "number" },
    ],
  });
  if (!created.ok) throw new Error(created.error);
  const category = await getCategory(ctx, created.value.id);
  const [brand, weight] = category!.fields;
  return { id: created.value.id, brand, weight };
}

describe("createItem", () => {
  test("adds an item with one default variant holding its field values", async ({
    ctx,
  }) => {
    const yarn = await yarnCategory(ctx);

    const result = await createItem(ctx, {
      categoryId: yarn.id,
      name: " Cotton Gold ",
      unit: "skein",
      gramsPerSkein: "100",
      metersPerSkein: "330,5",
      fieldValues: { [yarn.brand.id]: " Alize ", [yarn.weight.id]: "" },
    });

    if (!result.ok) throw new Error(result.error);
    expect(await getItem(ctx, result.value.id)).toEqual({
      id: result.value.id,
      name: "Cotton Gold",
      unit: "skein",
      gramsPerSkein: 100,
      metersPerSkein: 330.5,
      archived: false,
      category: expect.objectContaining({ id: yarn.id, name: "Yarn" }),
      variants: [
        {
          id: expect.any(String),
          name: "",
          fieldValues: { [yarn.brand.id]: "Alize" },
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

  test("keeps grams and meters per skein only for items counted in skeins", async ({
    ctx,
  }) => {
    const yarn = await yarnCategory(ctx);

    const result = await createItem(ctx, {
      categoryId: yarn.id,
      name: "Bulk acrylic",
      unit: "gram",
      gramsPerSkein: "100",
      metersPerSkein: "200",
    });

    if (!result.ok) throw new Error(result.error);
    expect(await getItem(ctx, result.value.id)).toMatchObject({
      unit: "gram",
      gramsPerSkein: null,
      metersPerSkein: null,
    });
  });

  test("stores number fields as numbers, accepting a decimal comma", async ({
    ctx,
  }) => {
    const yarn = await yarnCategory(ctx);

    const result = await createItem(ctx, {
      categoryId: yarn.id,
      name: "Baby wool",
      unit: "skein",
      fieldValues: { [yarn.weight.id]: "2,5" },
    });

    if (!result.ok) throw new Error(result.error);
    const item = await getItem(ctx, result.value.id);
    expect(item!.variants[0].fieldValues).toEqual({ [yarn.weight.id]: "2.5" });
  });

  test.for([
    [{ name: "  " }, { fieldErrors: { name: "name-required" } }],
    [{ unit: "bucket" }, { error: "invalid-unit" }],
    [
      { gramsPerSkein: "-5" },
      { fieldErrors: { gramsPerSkein: "invalid-skein-size" } },
    ],
    [
      { metersPerSkein: "lots" },
      { fieldErrors: { metersPerSkein: "invalid-skein-size" } },
    ],
  ] as const)("refuses %o with %o", async ([override, refusal], { ctx }) => {
    const yarn = await yarnCategory(ctx);

    const result = await createItem(ctx, {
      categoryId: yarn.id,
      name: "Cotton Gold",
      unit: "skein",
      ...override,
    });

    expect(result).toEqual({ ok: false, ...refusal });
  });

  test("refuses every wrong input at once, keyed by input", async ({ ctx }) => {
    const yarn = await yarnCategory(ctx);

    const result = await createItem(ctx, {
      categoryId: yarn.id,
      name: " ",
      unit: "skein",
      gramsPerSkein: "fifty",
      metersPerSkein: "330",
      fieldValues: { [yarn.brand.id]: "Alize", [yarn.weight.id]: "heavy" },
    });

    expect(result).toEqual({
      ok: false,
      fieldErrors: {
        name: "name-required",
        gramsPerSkein: "invalid-skein-size",
        [`field.${yarn.weight.id}`]: "invalid-number",
      },
    });
  });

  test("refuses another workspace's category", async ({ ctx }) => {
    const theirs = await yarnCategory(await createWorkspace());

    const result = await createItem(ctx, {
      categoryId: theirs.id,
      name: "Cotton Gold",
      unit: "skein",
    });

    expect(result).toEqual({ ok: false, error: "category-not-found" });
  });
});

describe("updateItem", () => {
  test("changes its name, unit and skein size", async ({ ctx }) => {
    const yarn = await yarnCategory(ctx);
    const created = await createItem(ctx, {
      categoryId: yarn.id,
      name: "Cotton",
      unit: "gram",
    });
    if (!created.ok) throw new Error(created.error);

    const result = await updateItem(ctx, {
      id: created.value.id,
      name: "Cotton Gold",
      unit: "skein",
      gramsPerSkein: "50",
      metersPerSkein: "",
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getItem(ctx, created.value.id)).toMatchObject({
      name: "Cotton Gold",
      unit: "skein",
      gramsPerSkein: 50,
      metersPerSkein: null,
    });
  });

  test("refuses another workspace's item", async ({ ctx }) => {
    const other = await createWorkspace();
    const theirs = await createItem(other, {
      categoryId: (await yarnCategory(other)).id,
      name: "Cotton",
      unit: "skein",
    });
    if (!theirs.ok) throw new Error(theirs.error);

    const result = await updateItem(ctx, {
      id: theirs.value.id,
      name: "Mine now",
      unit: "skein",
    });

    expect(result).toEqual({ ok: false, error: "not-found" });
    expect(await getItem(other, theirs.value.id)).toMatchObject({
      name: "Cotton",
    });
  });

  test("finds nothing for an id that isn't one", async ({ ctx }) => {
    expect(await getItem(ctx, "not-an-id")).toBeUndefined();
  });
});
