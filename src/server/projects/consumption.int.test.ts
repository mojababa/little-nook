import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { StorageContext } from "@/server/files/files";
import { listTransactions } from "@/server/finances/transactions";
import { createCategory } from "@/server/inventory/categories";
import { createItem } from "@/server/inventory/items";
import {
  addVariant,
  getVariant,
  setLowStockThreshold,
} from "@/server/inventory/variants";
import { listNotifications } from "@/server/notifications/notifications";
import {
  deleteTransaction,
  listVariantTransactions,
  recordPurchase,
  updateTransaction,
} from "@/server/ledger/transactions";

import {
  addExtraMaterial,
  removeMaterial,
  setMaterialVariant,
} from "./materials";
import { getProjectConsumption } from "./consumption";
import {
  createProject,
  deleteProject,
  getProject,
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
      date: "2026-12-01",
    }),
  );
}

/** The variant's On hand, Reserved and Available. */
async function stock(ctx: StorageContext, variantId: string) {
  const { onHand, reserved, available } = (await getVariant(ctx, variantId))!
    .variant;
  return { onHand, reserved, available };
}

/**
 * A hat in progress, using 2 skeins of Cotton DK Cream (5 on hand, bought
 * for €3 each) and 1 of Green (4 on hand, €2.50 each).
 */
async function hatInProgress(ctx: StorageContext) {
  const yarn = value(await createCategory(ctx, { name: "Yarn", fields: [] }));
  const cotton = value(
    await createItem(ctx, {
      categoryId: yarn.id,
      name: "Cotton DK",
      unit: "skein",
    }),
  );
  const cream = value(
    await addVariant(ctx, { itemId: cotton.id, name: "Cream" }),
  ).id;
  const green = value(
    await addVariant(ctx, { itemId: cotton.id, name: "Green" }),
  ).id;
  await buy(ctx, cream, "5", "15");
  await buy(ctx, green, "4", "10");
  const { id } = value(
    await createProject(ctx, {
      name: "Hat",
      patternId: "",
      clientName: "",
      dueDate: "",
      agreedPrice: "",
      notes: "",
    }),
  );
  const creamMaterial = value(
    await addExtraMaterial(ctx, {
      projectId: id,
      variantId: cream,
      quantity: "2",
    }),
  ).id;
  const greenMaterial = value(
    await addExtraMaterial(ctx, {
      projectId: id,
      variantId: green,
      quantity: "1",
    }),
  ).id;
  value(await moveProject(ctx, { id, to: "in_progress" }));
  return { id, cream, green, creamMaterial, greenMaterial };
}

describe("finishing a project", () => {
  test("first asks how much of each reserved material was used", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);

    expect(await moveProject(ctx, { id: hat.id, to: "done" })).toEqual({
      ok: true,
      value: {
        moved: false,
        confirm: {
          kind: "finish",
          materials: [
            {
              id: hat.creamMaterial,
              label: "",
              supply: expect.objectContaining({ id: hat.cream, name: "Cream" }),
              reserved: 2,
            },
            {
              id: hat.greenMaterial,
              label: "",
              supply: expect.objectContaining({ id: hat.green, name: "Green" }),
              reserved: 1,
            },
          ],
          offerId: null,
        },
      },
    });
    // Nothing changed yet.
    expect(await stock(ctx, hat.cream)).toEqual({
      onHand: 5,
      reserved: 2,
      available: 3,
    });
  });
});

/** Finishes the project, having used `used` of its materials. */
async function finish(
  ctx: StorageContext,
  id: string,
  used: Record<string, string>,
) {
  return moveProject(ctx, {
    id,
    to: "done",
    used: Object.entries(used).map(([materialId, quantity]) => ({
      materialId,
      quantity,
    })),
    date: "2026-12-05",
  });
}

describe("confirming what was used", () => {
  test("records it as consumption and returns leftovers to Available", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);

    expect(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "1.5",
        [hat.greenMaterial]: "1",
      }),
    ).toEqual({ ok: true, value: { moved: true, shortfalls: [] } });

    expect((await getProject(ctx, hat.id))?.status).toBe("done");
    expect(await stock(ctx, hat.cream)).toEqual({
      onHand: 3.5,
      reserved: 0,
      available: 3.5,
    });
    expect(await stock(ctx, hat.green)).toEqual({
      onHand: 3,
      reserved: 0,
      available: 3,
    });
    expect(await getProjectConsumption(ctx, hat.id)).toEqual({
      supplies: [
        expect.objectContaining({
          id: hat.cream,
          quantity: 1.5,
          unitCost: 300,
          cost: 450,
        }),
        expect.objectContaining({
          id: hat.green,
          quantity: 1,
          unitCost: 250,
          cost: 250,
        }),
      ],
      total: 700,
    });
  });

  test("records nothing of a material none of was used", async ({ ctx }) => {
    const hat = await hatInProgress(ctx);

    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "0",
      }),
    );

    expect(await stock(ctx, hat.green)).toEqual({
      onHand: 4,
      reserved: 0,
      available: 4,
    });
    expect((await getProjectConsumption(ctx, hat.id)).supplies).toEqual([
      expect.objectContaining({ id: hat.cream, quantity: 2, cost: 600 }),
    ]);
  });

  test("freezes the unit cost: restocking later doesn't change it", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "1",
      }),
    );

    // Dearer yarn now: the average goes up to €5 a skein.
    await buy(ctx, hat.cream, "5", "35");

    expect(await getProjectConsumption(ctx, hat.id)).toEqual({
      supplies: [
        expect.objectContaining({ id: hat.cream, unitCost: 300, cost: 600 }),
        expect.objectContaining({ id: hat.green, unitCost: 250, cost: 250 }),
      ],
      total: 850,
    });
    expect((await getVariant(ctx, hat.cream))!.variant.averageUnitCost).toBe(
      500,
    );
  });

  test("can also finish a paused project", async ({ ctx }) => {
    const hat = await hatInProgress(ctx);
    value(await moveProject(ctx, { id: hat.id, to: "paused" }));

    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "1",
      }),
    );

    expect((await getProject(ctx, hat.id))?.status).toBe("done");
  });

  test("refuses each quantity that isn't 0 or more, all at once", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);

    for (const quantity of ["-1", "", "lots"]) {
      expect(
        await finish(ctx, hat.id, {
          [hat.creamMaterial]: quantity,
          [hat.greenMaterial]: "1",
        }),
      ).toEqual({
        ok: false,
        fieldErrors: { [`used.${hat.creamMaterial}`]: "invalid-used-quantity" },
      });
    }
    expect(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "lots",
        [hat.greenMaterial]: "-1",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        [`used.${hat.creamMaterial}`]: "invalid-used-quantity",
        [`used.${hat.greenMaterial}`]: "invalid-used-quantity",
      },
    });
    expect(
      await moveProject(ctx, {
        id: hat.id,
        to: "done",
        used: [
          { materialId: hat.creamMaterial, quantity: "2" },
          { materialId: hat.greenMaterial, quantity: "x" },
        ],
        date: "someday",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        date: "invalid-date",
        [`used.${hat.greenMaterial}`]: "invalid-used-quantity",
      },
    });
    expect((await getProject(ctx, hat.id))?.status).toBe("in_progress");
    expect(await getProjectConsumption(ctx, hat.id)).toEqual({
      supplies: [],
      total: 0,
    });
  });

  test("refuses when the materials changed since the user was asked", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);

    // One left out, as if added after the dialog opened.
    expect(await finish(ctx, hat.id, { [hat.creamMaterial]: "2" })).toEqual({
      ok: false,
      error: "materials-changed",
    });
    expect((await getProject(ctx, hat.id))?.status).toBe("in_progress");
  });
});

describe("reopening a finished project", () => {
  /** The hat, finished having used 1.5 skeins of Cream and 1 of Green. */
  async function finishedHat(ctx: StorageContext) {
    const hat = await hatInProgress(ctx);
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "1.5",
        [hat.greenMaterial]: "1",
      }),
    );
    return hat;
  }

  test("first warns that what it used will be deleted", async ({ ctx }) => {
    const hat = await finishedHat(ctx);

    for (const to of ["in_progress", "paused"]) {
      expect(await moveProject(ctx, { id: hat.id, to })).toEqual({
        ok: true,
        value: {
          moved: false,
          confirm: { kind: "reopen", materialCost: 700 },
        },
      });
    }
    expect((await getProject(ctx, hat.id))?.status).toBe("done");
    expect((await getProjectConsumption(ctx, hat.id)).total).toBe(700);
  });

  test("once confirmed, restores its stock and reservations exactly", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);
    const before = {
      cream: await stock(ctx, hat.cream),
      green: await stock(ctx, hat.green),
    };
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "1.5",
        [hat.greenMaterial]: "1",
      }),
    );

    expect(
      await moveProject(ctx, {
        id: hat.id,
        to: "in_progress",
        confirmed: true,
      }),
    ).toEqual({ ok: true, value: { moved: true, shortfalls: [] } });

    expect((await getProject(ctx, hat.id))?.status).toBe("in_progress");
    expect(await stock(ctx, hat.cream)).toEqual(before.cream);
    expect(await stock(ctx, hat.green)).toEqual(before.green);
    expect(await getProjectConsumption(ctx, hat.id)).toEqual({
      supplies: [],
      total: 0,
    });
  });

  test("to Paused keeps its materials reserved too", async ({ ctx }) => {
    const hat = await finishedHat(ctx);

    value(
      await moveProject(ctx, { id: hat.id, to: "paused", confirmed: true }),
    );

    expect(await stock(ctx, hat.cream)).toEqual({
      onHand: 5,
      reserved: 2,
      available: 3,
    });
  });

  test("warns of a shortfall when the stock went elsewhere meanwhile", async ({
    ctx,
  }) => {
    const hat = await finishedHat(ctx);
    // 3.5 of Cream left; another project takes 3 of it.
    const { id: scarf } = value(
      await createProject(ctx, {
        name: "Scarf",
        patternId: "",
        clientName: "",
        dueDate: "",
        agreedPrice: "",
        notes: "",
      }),
    );
    value(
      await addExtraMaterial(ctx, {
        projectId: scarf,
        variantId: hat.cream,
        quantity: "3",
      }),
    );
    value(await moveProject(ctx, { id: scarf, to: "in_progress" }));

    const reopened = value(
      await moveProject(ctx, {
        id: hat.id,
        to: "in_progress",
        confirmed: true,
      }),
    );

    // 5 on hand once the hat's use is undone, 3 + 2 reserved: none short.
    expect(reopened).toEqual({ moved: true, shortfalls: [] });
  });

  test("can be finished again, at the cost of the day", async ({ ctx }) => {
    const hat = await finishedHat(ctx);
    value(
      await moveProject(ctx, {
        id: hat.id,
        to: "in_progress",
        confirmed: true,
      }),
    );
    await buy(ctx, hat.cream, "5", "35");

    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "1",
      }),
    );

    expect((await getProjectConsumption(ctx, hat.id)).supplies[0]).toEqual(
      expect.objectContaining({ id: hat.cream, unitCost: 500, cost: 1000 }),
    );
  });

  test("can't skip to Wishlist or Planned", async ({ ctx }) => {
    const hat = await finishedHat(ctx);

    for (const to of ["wishlist", "planned"]) {
      expect(
        await moveProject(ctx, { id: hat.id, to, confirmed: true }),
      ).toEqual({ ok: false, error: "move-not-allowed" });
    }
  });
});

describe("a finished project's materials", () => {
  test("can't change, so reopening restores them as they were", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "1",
      }),
    );

    expect(
      await setMaterialVariant(ctx, {
        id: hat.creamMaterial,
        variantId: hat.cream,
        quantity: "4",
      }),
    ).toEqual({ ok: false, error: "project-finished" });
    expect(
      await addExtraMaterial(ctx, {
        projectId: hat.id,
        variantId: hat.green,
        quantity: "1",
      }),
    ).toEqual({ ok: false, error: "project-finished" });
    expect(await removeMaterial(ctx, hat.greenMaterial)).toEqual({
      ok: false,
      error: "project-finished",
    });
  });

  test("stay used when the project is deleted", async ({ ctx }) => {
    const hat = await hatInProgress(ctx);
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "1",
      }),
    );

    value(await deleteProject(ctx, hat.id));

    expect(await stock(ctx, hat.cream)).toEqual({
      onHand: 3,
      reserved: 0,
      available: 3,
    });
  });
});

describe("low-stock alerts", () => {
  test("follow finishing and reopening", async ({ ctx }) => {
    const hat = await hatInProgress(ctx);
    // Alert at 3 skeins of Green: 3 available while the hat reserves 1.
    value(await setLowStockThreshold(ctx, { id: hat.green, threshold: "3" }));
    const member = await addMember(ctx);
    const greenAlerts = async () =>
      (await listNotifications(member)).filter(
        (notification) =>
          notification.kind === "low-stock" &&
          notification.variant.id === hat.green,
      ).length;
    expect(await greenAlerts()).toBe(1);

    // Used none of it: all 4 back to Available.
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "0",
      }),
    );
    expect(await greenAlerts()).toBe(0);

    value(
      await moveProject(ctx, {
        id: hat.id,
        to: "in_progress",
        confirmed: true,
      }),
    );
    expect(await greenAlerts()).toBe(1);
  });
});

describe("a consumption", () => {
  test("shows in its variant's history, but only the project changes it", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "1",
      }),
    );

    const [consumption] = await listVariantTransactions(ctx, hat.cream);
    expect(consumption).toEqual(
      expect.objectContaining({
        type: "consumption",
        quantity: -2,
        amount: 600,
        date: "2026-12-05",
        project: { id: hat.id, name: "Hat" },
      }),
    );
    expect(
      await updateTransaction(ctx, {
        id: consumption.id,
        quantity: "1",
        date: "2026-12-05",
      }),
    ).toEqual({ ok: false, error: "from-project" });
    expect(await deleteTransaction(ctx, consumption.id)).toEqual({
      ok: false,
      error: "from-project",
    });
    expect((await stock(ctx, hat.cream)).onHand).toBe(3);
  });
});

describe("the workspace's transaction list", () => {
  test("lists a consumption as stock used, not as money paid", async ({
    ctx,
  }) => {
    const hat = await hatInProgress(ctx);
    value(
      await finish(ctx, hat.id, {
        [hat.creamMaterial]: "2",
        [hat.greenMaterial]: "0",
      }),
    );

    expect(await listTransactions(ctx, { type: "consumption" })).toEqual([
      expect.objectContaining({
        type: "consumption",
        date: "2026-12-05",
        quantity: -2,
        amount: null,
        stock: expect.objectContaining({ variantId: hat.cream }),
      }),
    ]);
  });
});
