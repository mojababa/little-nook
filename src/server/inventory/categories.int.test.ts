import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";

import {
  createCategory,
  getCategory,
  listCategories,
  updateCategory,
} from "./categories";

describe("createCategory", () => {
  test("adds a category with its fields, in the order given", async ({
    ctx,
  }) => {
    const result = await createCategory(ctx, {
      name: " Yarn ",
      fields: [
        { name: "Brand", kind: "text" },
        { name: "Weight (g)", kind: "number" },
      ],
    });

    expect(result.ok).toBe(true);
    expect(await listCategories(ctx)).toEqual([
      {
        id: expect.any(String),
        name: "Yarn",
        defaultLowStockThreshold: null,
        archived: false,
        fields: [
          { id: expect.any(String), name: "Brand", kind: "text" },
          { id: expect.any(String), name: "Weight (g)", kind: "number" },
        ],
      },
    ]);
  });

  test("refuses a blank name", async ({ ctx }) => {
    const result = await createCategory(ctx, { name: "  ", fields: [] });

    expect(result).toEqual({ ok: false, error: "name-required" });
    expect(await listCategories(ctx)).toEqual([]);
  });

  test("refuses a blank field name", async ({ ctx }) => {
    const result = await createCategory(ctx, {
      name: "Yarn",
      fields: [{ name: " ", kind: "text" }],
    });

    expect(result).toEqual({ ok: false, error: "field-name-required" });
  });

  test("refuses a field kind other than text or number", async ({ ctx }) => {
    const result = await createCategory(ctx, {
      name: "Yarn",
      fields: [{ name: "Color", kind: "colour-picker" }],
    });

    expect(result).toEqual({ ok: false, error: "invalid-field-kind" });
    expect(await listCategories(ctx)).toEqual([]);
  });

  test("refuses two fields with the same name", async ({ ctx }) => {
    const result = await createCategory(ctx, {
      name: "Yarn",
      fields: [
        { name: "Color", kind: "text" },
        { name: "color", kind: "text" },
      ],
    });

    expect(result).toEqual({ ok: false, error: "duplicate-field-name" });
  });
});

describe("listCategories", () => {
  test("lists categories by name, and only this workspace's", async ({
    ctx,
  }) => {
    const other = await createWorkspace();
    await createCategory(other, { name: "Beads", fields: [] });
    await createCategory(ctx, { name: "Yarn", fields: [] });
    await createCategory(ctx, { name: "Hooks", fields: [] });

    const names = (await listCategories(ctx)).map(({ name }) => name);

    expect(names).toEqual(["Hooks", "Yarn"]);
  });
});

describe("updateCategory", () => {
  test("renames it and saves its fields: kept, renamed, added, removed, reordered", async ({
    ctx,
  }) => {
    const created = await createCategory(ctx, {
      name: "Yarn",
      fields: [
        { name: "Brand", kind: "text" },
        { name: "Colour", kind: "text" },
        { name: "Fiber", kind: "text" },
      ],
    });
    if (!created.ok) throw new Error(created.error);
    const [brand, colour] = (await getCategory(ctx, created.value.id))!.fields;

    const result = await updateCategory(ctx, {
      id: created.value.id,
      name: "Yarns",
      fields: [
        { id: colour.id, name: "Color", kind: "text" },
        { name: "Weight (g)", kind: "number" },
        { id: brand.id, name: "Brand", kind: "text" },
      ],
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getCategory(ctx, created.value.id)).toEqual({
      id: created.value.id,
      name: "Yarns",
      defaultLowStockThreshold: null,
      archived: false,
      fields: [
        { id: colour.id, name: "Color", kind: "text" },
        { id: expect.any(String), name: "Weight (g)", kind: "number" },
        { id: brand.id, name: "Brand", kind: "text" },
      ],
    });
  });

  test("keeps a field's kind once it exists", async ({ ctx }) => {
    const created = await createCategory(ctx, {
      name: "Hooks",
      fields: [{ name: "Size (mm)", kind: "number" }],
    });
    if (!created.ok) throw new Error(created.error);
    const [size] = (await getCategory(ctx, created.value.id))!.fields;

    await updateCategory(ctx, {
      id: created.value.id,
      name: "Hooks",
      fields: [{ id: size.id, name: "Size (mm)", kind: "text" }],
    });

    expect((await getCategory(ctx, created.value.id))!.fields).toEqual([
      { id: size.id, name: "Size (mm)", kind: "number" },
    ]);
  });

  test("refuses another workspace's category", async ({ ctx }) => {
    const other = await createWorkspace();
    const theirs = await createCategory(other, { name: "Beads", fields: [] });
    if (!theirs.ok) throw new Error(theirs.error);

    const result = await updateCategory(ctx, {
      id: theirs.value.id,
      name: "Mine now",
      fields: [],
    });

    expect(result).toEqual({ ok: false, error: "not-found" });
    expect(await getCategory(other, theirs.value.id)).toMatchObject({
      name: "Beads",
    });
  });

  test("refuses a blank name", async ({ ctx }) => {
    const created = await createCategory(ctx, { name: "Yarn", fields: [] });
    if (!created.ok) throw new Error(created.error);

    const result = await updateCategory(ctx, {
      id: created.value.id,
      name: "",
      fields: [],
    });

    expect(result).toEqual({ ok: false, error: "name-required" });
  });
});
