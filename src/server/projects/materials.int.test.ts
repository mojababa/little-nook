import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import { workspaces } from "@/db/schema";
import type { StorageContext } from "@/server/files/files";
import { createCategory } from "@/server/inventory/categories";
import { createItem, deleteItem } from "@/server/inventory/items";
import { deleteCategory } from "@/server/inventory/categories";
import {
  addVariant,
  archiveVariant,
  deleteVariant,
  getVariant,
  setLowStockThreshold,
  updateVariant,
} from "@/server/inventory/variants";
import { addMaterialSlot } from "@/server/patterns/materials";
import { createPattern } from "@/server/patterns/patterns";
import { recordPurchase } from "@/server/ledger/transactions";
import { listNotifications } from "@/server/notifications/notifications";

import {
  addExtraMaterial,
  getProjectMaterials,
  getReservations,
  removeMaterial,
  setMaterialVariant,
} from "./materials";
import {
  createProject,
  deleteProject,
  duplicateProject,
  moveProject,
} from "./projects";

const { store } = createTestFileStore();

const test = base.extend<{ ctx: StorageContext }>({
  ctx: async ({}, provide) => {
    await provide({ ...(await createWorkspace()), files: store });
  },
});

/** Unwraps a result a test expects to succeed. */
function value<T>(
  result: { ok: true; value: T } | { ok: false; error?: string },
) {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/**
 * Yarn: Cotton DK in Cream and Green, counted in 50 g skeins; and Safety
 * eyes: 10 mm eyes without variations, counted in pieces.
 */
async function supplies(ctx: StorageContext) {
  const yarn = value(await createCategory(ctx, { name: "Yarn", fields: [] }));
  const eyesCategory = value(
    await createCategory(ctx, { name: "Safety eyes", fields: [] }),
  );
  const cotton = value(
    await createItem(ctx, {
      categoryId: yarn.id,
      name: "Cotton DK",
      unit: "skein",
      gramsPerSkein: "50",
    }),
  );
  await updateVariant(ctx, {
    id: cotton.variantId,
    name: "Cream",
    fieldValues: {},
  });
  const green = value(
    await addVariant(ctx, { itemId: cotton.id, name: "Green" }),
  );
  const eyes = value(
    await createItem(ctx, {
      categoryId: eyesCategory.id,
      name: "Eyes 10 mm",
      unit: "piece",
    }),
  );
  return {
    yarnId: yarn.id,
    eyesCategoryId: eyesCategory.id,
    cottonId: cotton.id,
    creamId: cotton.variantId,
    greenId: green.id,
    eyesItemId: eyes.id,
    eyesId: eyes.variantId,
  };
}

type Supplies = Awaited<ReturnType<typeof supplies>>;

/**
 * A bunny pattern taking Color A (100 g of yarn, suggesting Cream), Color
 * B (20 g of yarn, no suggestion) and 2 safety eyes (suggesting the 10 mm
 * eyes).
 */
async function bunnyPattern(ctx: StorageContext, s: Supplies) {
  const { id } = value(
    await createPattern(ctx, {
      name: "Sleepy bunny",
      difficulty: "",
      estimatedHours: "",
      overview: "",
      links: [],
    }),
  );
  const slot = (details: Partial<Parameters<typeof addMaterialSlot>[1]>) =>
    addMaterialSlot(ctx, {
      patternId: id,
      label: "",
      categoryId: "",
      description: "",
      quantity: "",
      unit: "",
      suggestedItemId: "",
      suggestedVariantId: "",
      ...details,
    });
  value(
    await slot({
      label: "Color A",
      categoryId: s.yarnId,
      description: "Main, DK cotton",
      quantity: "100",
      unit: "gram",
      suggestedItemId: s.cottonId,
      suggestedVariantId: s.creamId,
    }),
  );
  value(
    await slot({
      label: "Color B",
      categoryId: s.yarnId,
      quantity: "20",
      unit: "gram",
    }),
  );
  value(
    await slot({
      label: "Eyes",
      categoryId: s.eyesCategoryId,
      quantity: "2",
      unit: "piece",
      suggestedItemId: s.eyesItemId,
    }),
  );
  return id;
}

/** Starts a project from the pattern `patternId`, returning its id. */
async function startFrom(ctx: StorageContext, patternId: string) {
  return value(
    await createProject(ctx, {
      name: "",
      patternId,
      clientName: "",
      dueDate: "",
      agreedPrice: "",
      notes: "",
    }),
  ).id;
}

/** The project's materials, in brief: label, variant and quantity. */
async function brief(ctx: StorageContext, projectId: string) {
  return (await getProjectMaterials(ctx, projectId))!.map((material) => ({
    label: material.label,
    variant: material.variant?.name ?? null,
    quantity: material.quantity,
  }));
}

describe("a project's materials", () => {
  test("start as its pattern's slots, mapped where the pattern suggests a variant", async ({
    ctx,
  }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));

    const materials = await getProjectMaterials(ctx, projectId);

    expect(materials![0]).toMatchObject({
      label: "Color A",
      description: "Main, DK cotton",
      slot: {
        category: { id: s.yarnId, name: "Yarn" },
        quantity: 100,
        unit: "gram",
      },
      // 100 g of 50 g skeins.
      variant: {
        id: s.creamId,
        name: "Cream",
        itemName: "Cotton DK",
        unit: "skein",
      },
      quantity: 2,
    });
    expect(await brief(ctx, projectId)).toEqual([
      { label: "Color A", variant: "Cream", quantity: 2 },
      { label: "Color B", variant: null, quantity: null },
      // An item without variations stands for its only variant.
      { label: "Eyes", variant: "", quantity: 2 },
    ]);
  });
});

/** The project's material labelled `label`. */
async function material(ctx: StorageContext, projectId: string, label: string) {
  const found = (await getProjectMaterials(ctx, projectId)).find(
    (each) => each.label === label,
  );
  if (!found) throw new Error(`No material ${label}`);
  return found;
}

describe("mapping a slot", () => {
  test("picks the variant used this time and how much of it", async ({
    ctx,
  }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
    const colorA = await material(ctx, projectId, "Color A");

    const result = await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: s.greenId,
      quantity: "2,5",
      typedIn: "sr-Latn",
    });

    expect(result).toEqual({ ok: true, value: { shortfalls: [] } });
    expect((await brief(ctx, projectId))[0]).toEqual({
      label: "Color A",
      variant: "Green",
      quantity: 2.5,
    });
  });

  test("can be undone, leaving the slot to map later", async ({ ctx }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
    const colorA = await material(ctx, projectId, "Color A");

    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: "",
      quantity: "",
    });

    expect((await brief(ctx, projectId))[0]).toEqual({
      label: "Color A",
      variant: null,
      quantity: null,
    });
  });

  test("refuses a variant of another kind of supply, or one not in use", async ({
    ctx,
  }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
    const colorB = await material(ctx, projectId, "Color B");
    const map = (variantId: string, quantity = "1") =>
      setMaterialVariant(ctx, { id: colorB.id, variantId, quantity });
    const theirs = await supplies({
      ...(await createWorkspace()),
      files: store,
    });
    await archiveVariant(ctx, s.creamId);

    for (const variantId of [s.eyesId, s.creamId, theirs.greenId, "nope"]) {
      expect(await map(variantId)).toEqual({
        ok: false,
        error: "variant-not-found",
      });
    }
    for (const quantity of ["", "0", "-1", "1.2345", "lots"]) {
      expect(await map(s.greenId, quantity)).toEqual({
        ok: false,
        fieldErrors: { quantity: "invalid-quantity" },
      });
    }
    expect(
      await setMaterialVariant(ctx, {
        id: "00000000-0000-4000-8000-000000000000",
        variantId: s.greenId,
        quantity: "1",
      }),
    ).toEqual({ ok: false, error: "not-found" });
    expect((await brief(ctx, projectId))[1].variant).toBeNull();
  });

  test("keeps a variant archived since it was mapped", async ({ ctx }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
    const colorA = await material(ctx, projectId, "Color A");
    await archiveVariant(ctx, s.creamId);

    const result = await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: s.creamId,
      quantity: "3",
    });

    expect(result.ok).toBe(true);
    expect(await material(ctx, projectId, "Color A")).toMatchObject({
      variant: { id: s.creamId, archived: true },
      quantity: 3,
    });
  });
});

describe("extra materials", () => {
  test("are added after the slots, of any kind of supply", async ({ ctx }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));

    const added = await addExtraMaterial(ctx, {
      projectId,
      variantId: s.greenId,
      quantity: "0.5",
    });

    expect(added).toEqual({
      ok: true,
      value: { id: expect.any(String), shortfalls: [] },
    });
    expect((await getProjectMaterials(ctx, projectId)).at(-1)).toMatchObject({
      label: "",
      slot: null,
      variant: { id: s.greenId, name: "Green" },
      quantity: 0.5,
    });
  });

  test("can be removed; a slot can't, only unmapped", async ({ ctx }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
    const extra = value(
      await addExtraMaterial(ctx, {
        projectId,
        variantId: s.greenId,
        quantity: "1",
      }),
    );
    const colorA = await material(ctx, projectId, "Color A");

    expect(await removeMaterial(ctx, extra.id)).toEqual({ ok: true });
    expect(await removeMaterial(ctx, colorA.id)).toEqual({
      ok: false,
      error: "from-pattern",
    });
    expect(await brief(ctx, projectId)).toHaveLength(3);
  });

  test("always have a variant", async ({ ctx }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
    const extra = value(
      await addExtraMaterial(ctx, {
        projectId,
        variantId: s.greenId,
        quantity: "1",
      }),
    );

    expect(
      await addExtraMaterial(ctx, { projectId, variantId: "", quantity: "1" }),
    ).toEqual({ ok: false, error: "variant-not-found" });
    for (const quantity of ["", "0", "lots"]) {
      expect(
        await addExtraMaterial(ctx, {
          projectId,
          variantId: s.greenId,
          quantity,
        }),
      ).toEqual({ ok: false, fieldErrors: { quantity: "invalid-quantity" } });
    }
    expect(await brief(ctx, projectId)).toHaveLength(4);
    expect(
      await setMaterialVariant(ctx, {
        id: extra.id,
        variantId: "",
        quantity: "",
      }),
    ).toEqual({ ok: false, error: "variant-required" });
  });

  test("go only on the workspace's own projects", async ({ ctx }) => {
    const s = await supplies(ctx);
    const theirs = { ...(await createWorkspace()), files: store };
    const theirProject = await startFrom(
      theirs,
      await bunnyPattern(theirs, await supplies(theirs)),
    );

    expect(
      await addExtraMaterial(ctx, {
        projectId: theirProject,
        variantId: s.greenId,
        quantity: "1",
      }),
    ).toEqual({ ok: false, error: "not-found" });
    const [theirMaterial] = await getProjectMaterials(ctx, theirProject);
    expect(theirMaterial).toBeUndefined();
  });
});

/** The variant's On hand, Reserved and Available. */
async function stock(ctx: StorageContext, variantId: string) {
  const { onHand, reserved, available } = (await getVariant(ctx, variantId))!
    .variant;
  return { onHand, reserved, available };
}

/** Records buying `quantity` of the variant. */
async function buy(ctx: StorageContext, variantId: string, quantity: string) {
  value(
    await recordPurchase(ctx, {
      variantId,
      quantity,
      totalPrice: "10",
      date: "2026-12-01",
    }),
  );
}

/** Moves the project, expecting the move to go through: its shortfalls. */
async function move(ctx: StorageContext, id: string, to: string) {
  const outcome = value(await moveProject(ctx, { id, to }));
  if (!outcome.moved)
    throw new Error(`Asks to confirm: ${outcome.confirm.kind}`);
  return { shortfalls: outcome.shortfalls };
}

/**
 * A bunny project with 5 skeins of Cream on hand, of which its Color A
 * takes 2, and 10 eyes, of which it takes 2.
 */
async function bunnyProject(ctx: StorageContext) {
  const s = await supplies(ctx);
  await buy(ctx, s.creamId, "5");
  await buy(ctx, s.eyesId, "10");
  const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
  return { ...s, projectId };
}

describe("reservations", () => {
  test("only start once the project is in progress", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    const free = { onHand: 5, reserved: 0, available: 5 };

    expect(await stock(ctx, creamId)).toEqual(free);
    await move(ctx, projectId, "planned");
    expect(await stock(ctx, creamId)).toEqual(free);

    await move(ctx, projectId, "in_progress");

    expect(await stock(ctx, creamId)).toEqual({
      onHand: 5,
      reserved: 2,
      available: 3,
    });
  });

  test("are kept while the project is paused and resumed", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    const reserved = { onHand: 5, reserved: 2, available: 3 };
    await move(ctx, projectId, "in_progress");

    await move(ctx, projectId, "paused");
    expect(await stock(ctx, creamId)).toEqual(reserved);
    await move(ctx, projectId, "in_progress");
    expect(await stock(ctx, creamId)).toEqual(reserved);
  });

  test.for(["wishlist", "planned"])(
    "are released when the project moves back to %s",
    async (to, { ctx }) => {
      const { projectId, creamId } = await bunnyProject(ctx);
      const free = { onHand: 5, reserved: 0, available: 5 };
      await move(ctx, projectId, "in_progress");
      await move(ctx, projectId, to);
      expect(await stock(ctx, creamId)).toEqual(free);

      await move(ctx, projectId, "in_progress");
      await move(ctx, projectId, "paused");
      await move(ctx, projectId, to);
      expect(await stock(ctx, creamId)).toEqual(free);
    },
  );

  test.for([["in_progress"], ["in_progress", "paused"]])(
    "are released when the project is deleted from %s",
    async (moves, { ctx }) => {
      const { projectId, creamId } = await bunnyProject(ctx);
      for (const to of moves) await move(ctx, projectId, to);
      expect((await stock(ctx, creamId)).reserved).toBe(2);

      value(await deleteProject(ctx, projectId));

      expect(await stock(ctx, creamId)).toEqual({
        onHand: 5,
        reserved: 0,
        available: 5,
      });
    },
  );

  test("add up over projects, and follow changes to their materials", async ({
    ctx,
  }) => {
    const { projectId, creamId, greenId } = await bunnyProject(ctx);
    const other = value(await duplicateProject(ctx, projectId)).id;
    await move(ctx, projectId, "in_progress");
    await move(ctx, other, "in_progress");
    expect((await stock(ctx, creamId)).reserved).toBe(4);

    const colorA = await material(ctx, other, "Color A");
    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: creamId,
      quantity: "1.5",
    });
    expect((await stock(ctx, creamId)).reserved).toBe(3.5);

    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: greenId,
      quantity: "1",
    });
    const extra = value(
      await addExtraMaterial(ctx, {
        projectId: other,
        variantId: creamId,
        quantity: "0.25",
      }),
    );
    expect((await stock(ctx, creamId)).reserved).toBe(2.25);
    expect((await stock(ctx, greenId)).reserved).toBe(1);

    await removeMaterial(ctx, extra.id);
    expect((await stock(ctx, creamId)).reserved).toBe(2);
  });

  test("aren't taken by a duplicate until it's in progress", async ({
    ctx,
  }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    await move(ctx, projectId, "in_progress");

    await duplicateProject(ctx, projectId);

    expect((await stock(ctx, creamId)).reserved).toBe(2);
  });

  test("leave an unmapped slot out", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    const colorA = await material(ctx, projectId, "Color A");
    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: "",
      quantity: "",
    });

    await move(ctx, projectId, "in_progress");

    expect((await stock(ctx, creamId)).reserved).toBe(0);
  });
});

describe("a shortfall", () => {
  test("warns when starting work reserves more than is available", async ({
    ctx,
  }) => {
    const { projectId, creamId, eyesId } = await bunnyProject(ctx);
    const colorA = await material(ctx, projectId, "Color A");
    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: creamId,
      quantity: "6",
    });

    expect(await move(ctx, projectId, "in_progress")).toEqual({
      shortfalls: [
        {
          id: creamId,
          name: "Cream",
          itemName: "Cotton DK",
          unit: "skein",
          short: 1,
        },
      ],
    });
    // Reserved all the same: Available goes below 0.
    expect(await stock(ctx, creamId)).toEqual({
      onHand: 5,
      reserved: 6,
      available: -1,
    });
    expect((await material(ctx, projectId, "Eyes")).variant).toMatchObject({
      id: eyesId,
      available: 8,
    });
  });

  test("isn't repeated by moves that reserve nothing new", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    const colorA = await material(ctx, projectId, "Color A");
    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: creamId,
      quantity: "6",
    });
    const { shortfalls } = await move(ctx, projectId, "in_progress");
    expect(shortfalls).toHaveLength(1);

    for (const to of ["paused", "in_progress", "in_progress"]) {
      expect(await move(ctx, projectId, to)).toEqual({ shortfalls: [] });
    }
  });

  test("counts what other projects reserve", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    const others = [
      value(await duplicateProject(ctx, projectId)).id,
      value(await duplicateProject(ctx, projectId)).id,
    ];
    await move(ctx, others[0], "in_progress");
    await move(ctx, others[1], "in_progress");

    const { shortfalls } = await move(ctx, projectId, "in_progress");

    expect(shortfalls).toMatchObject([{ id: creamId, short: 1 }]);
  });

  test("is no more than the project's own share", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    const other = value(await duplicateProject(ctx, projectId)).id;
    // The other project alone takes 6 of the 5 on hand: 1 short already.
    await setMaterialVariant(ctx, {
      id: (await material(ctx, other, "Color A")).id,
      variantId: creamId,
      quantity: "6",
    });
    await move(ctx, other, "in_progress");

    const { shortfalls } = await move(ctx, projectId, "in_progress");

    // Available is now -3, but this project only reserves 2 of it.
    expect((await stock(ctx, creamId)).available).toBe(-3);
    expect(shortfalls).toMatchObject([{ id: creamId, short: 2 }]);
  });

  test("warns when a material changes while the project reserves", async ({
    ctx,
  }) => {
    const { projectId, greenId } = await bunnyProject(ctx);
    expect(await move(ctx, projectId, "in_progress")).toEqual({
      shortfalls: [],
    });

    const added = await addExtraMaterial(ctx, {
      projectId,
      variantId: greenId,
      quantity: "0.5",
    });

    expect(added).toMatchObject({
      ok: true,
      value: {
        shortfalls: [{ id: greenId, name: "Green", short: 0.5 }],
      },
    });
  });

  test("of a material change is only of the variant it changes", async ({
    ctx,
  }) => {
    const { projectId, creamId, greenId } = await bunnyProject(ctx);
    await setMaterialVariant(ctx, {
      id: (await material(ctx, projectId, "Color A")).id,
      variantId: creamId,
      quantity: "6",
    });
    await move(ctx, projectId, "in_progress");

    const added = value(
      await addExtraMaterial(ctx, {
        projectId,
        variantId: greenId,
        quantity: "0.5",
      }),
    );
    const eyes = value(
      await setMaterialVariant(ctx, {
        id: (await material(ctx, projectId, "Eyes")).id,
        variantId: (await material(ctx, projectId, "Eyes")).variant!.id,
        quantity: "3",
      }),
    );

    expect(added.shortfalls.map(({ name }) => name)).toEqual(["Green"]);
    expect(eyes.shortfalls).toEqual([]);
  });

  test("isn't reported while the project doesn't reserve", async ({ ctx }) => {
    const { projectId, greenId } = await bunnyProject(ctx);

    const added = await addExtraMaterial(ctx, {
      projectId,
      variantId: greenId,
      quantity: "3",
    });

    expect(added).toMatchObject({ ok: true, value: { shortfalls: [] } });
    expect(await move(ctx, projectId, "planned")).toEqual({ shortfalls: [] });
  });
});

describe("low-stock alerts", () => {
  /** The variants the workspace is alerted about, by name. */
  async function alerted(ctx: StorageContext) {
    const member = await addMember(ctx);
    return (await listNotifications(member)).flatMap((notification) =>
      notification.kind === "low-stock"
        ? [
            {
              name: notification.variant.name,
              available: notification.variant.available,
            },
          ]
        : [],
    );
  }

  /** The bunny project, with an alert once Cream has 3 or less available. */
  async function watched(ctx: StorageContext) {
    const bunny = await bunnyProject(ctx);
    value(
      await setLowStockThreshold(ctx, { id: bunny.creamId, threshold: "3" }),
    );
    return bunny;
  }

  test("go off when a reservation brings Available down to the threshold", async ({
    ctx,
  }) => {
    const { projectId } = await watched(ctx);
    expect(await alerted(ctx)).toEqual([]);

    await move(ctx, projectId, "in_progress");

    expect(await alerted(ctx)).toEqual([{ name: "Cream", available: 3 }]);
  });

  test("resolve when the reservation is released", async ({ ctx }) => {
    const { projectId } = await watched(ctx);
    const low = [{ name: "Cream", available: 3 }];
    await move(ctx, projectId, "in_progress");
    expect(await alerted(ctx)).toEqual(low);

    await move(ctx, projectId, "planned");
    expect(await alerted(ctx)).toEqual([]);

    await move(ctx, projectId, "in_progress");
    expect(await alerted(ctx)).toEqual(low);
    value(await deleteProject(ctx, projectId));
    expect(await alerted(ctx)).toEqual([]);
  });

  test("follow changes to the materials of a project in progress", async ({
    ctx,
  }) => {
    const { projectId, creamId, greenId } = await watched(ctx);
    await move(ctx, projectId, "in_progress");
    const colorA = await material(ctx, projectId, "Color A");

    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: creamId,
      quantity: "1",
    });
    expect(await alerted(ctx)).toEqual([]);

    const extra = value(
      await addExtraMaterial(ctx, {
        projectId,
        variantId: creamId,
        quantity: "1.5",
      }),
    );
    expect(await alerted(ctx)).toEqual([{ name: "Cream", available: 2.5 }]);

    await removeMaterial(ctx, extra.id);
    expect(await alerted(ctx)).toEqual([]);

    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: greenId,
      quantity: "1",
    });
    await setMaterialVariant(ctx, {
      id: colorA.id,
      variantId: creamId,
      quantity: "2",
    });
    expect(await alerted(ctx)).toEqual([{ name: "Cream", available: 3 }]);
  });
});

describe("a variant's reservations", () => {
  test("list the projects reserving it, with how much", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    const paused = value(await duplicateProject(ctx, projectId)).id;
    const planned = value(await duplicateProject(ctx, projectId)).id;
    await move(ctx, projectId, "in_progress");
    await move(ctx, paused, "in_progress");
    await move(ctx, paused, "paused");
    value(
      await addExtraMaterial(ctx, {
        projectId: paused,
        variantId: creamId,
        quantity: "0.5",
      }),
    );

    const reservations = await getReservations(ctx, creamId);

    expect(reservations).toEqual([
      {
        projectId: paused,
        projectName: "Sleepy bunny",
        status: "paused",
        quantity: 2.5,
      },
      {
        projectId,
        projectName: "Sleepy bunny",
        status: "in_progress",
        quantity: 2,
      },
    ]);
    expect(reservations.map((each) => each.projectId)).not.toContain(planned);
  });

  test("are only the workspace's own", async ({ ctx }) => {
    const { projectId, creamId } = await bunnyProject(ctx);
    await move(ctx, projectId, "in_progress");
    const theirs = { ...(await createWorkspace()), files: store };

    expect(await getReservations(theirs, creamId)).toEqual([]);
  });
});

describe("supplies a project uses", () => {
  test("can only be archived, not deleted", async ({ ctx }) => {
    const s = await supplies(ctx);
    const projectId = await startFrom(ctx, await bunnyPattern(ctx, s));
    value(
      await addExtraMaterial(ctx, {
        projectId,
        variantId: s.greenId,
        quantity: "1",
      }),
    );
    const inHistory = { ok: false, error: "in-history" };

    expect(await deleteVariant(ctx, s.greenId)).toEqual(inHistory);
    expect(await deleteItem(ctx, s.cottonId)).toEqual(inHistory);
    expect(await deleteCategory(ctx, s.yarnId)).toEqual(inHistory);
  });

  test("don't keep the workspace from being deleted", async () => {
    const ctx = { ...(await createWorkspace()), files: store };
    const s = await supplies(ctx);
    await startFrom(ctx, await bunnyPattern(ctx, s));

    await expect(
      ctx.db.delete(workspaces).where(eq(workspaces.id, ctx.workspaceId)),
    ).resolves.not.toThrow();
  });
});
