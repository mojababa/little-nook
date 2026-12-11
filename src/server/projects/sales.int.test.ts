import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import { createWorkspace, test as base } from "@tests/integration/fixtures";

import { today } from "@/lib/dates";
import type { StorageContext } from "@/server/files/files";
import { listTransactions } from "@/server/finances/transactions";
import { createCategory } from "@/server/inventory/categories";
import { createItem } from "@/server/inventory/items";
import { addVariant, getVariant } from "@/server/inventory/variants";
import { recordPurchase } from "@/server/ledger/transactions";
import { createOffer, getOffer } from "@/server/offers/offers";

import { getProjectConsumption } from "./consumption";
import { addExtraMaterial } from "./materials";
import {
  createProject,
  getProject,
  moveProject,
  type ProjectDetailsInput,
} from "./projects";
import { getProjectSale } from "./sales";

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

/** A new offer, Bunny plush, listed at `listedPrice` (EUR; blank for none). */
async function newOffer(ctx: StorageContext, listedPrice = "") {
  return value(
    await createOffer(ctx, {
      name: "Bunny plush",
      description: "",
      patternId: "",
      listedPrice,
      hourlyRate: "",
      estimatedHours: "",
    }),
  ).id;
}

/** A finished project (with no materials), with `details` as given. */
async function doneProject(
  ctx: StorageContext,
  details: Partial<ProjectDetailsInput> & { offerId?: string } = {},
) {
  const { id } = value(
    await createProject(ctx, {
      name: "Bunny",
      patternId: "",
      clientName: "",
      dueDate: "",
      agreedPrice: "",
      notes: "",
      ...details,
    }),
  );
  value(await moveProject(ctx, { id, to: "in_progress" }));
  value(await moveProject(ctx, { id, to: "done", used: [] }));
  return id;
}

describe("selling a project", () => {
  test("first asks for the price, pre-filled with the client's agreed price", async ({
    ctx,
  }) => {
    const id = await doneProject(ctx, {
      clientName: "Mila",
      agreedPrice: "45",
    });

    expect(await moveProject(ctx, { id, to: "sold" })).toEqual({
      ok: true,
      value: {
        moved: false,
        confirm: {
          kind: "sell",
          price: 4500,
          buyer: "Mila",
          offer: null,
        },
      },
    });
  });

  test("pre-fills the offer's listed price when no price was agreed", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx, "30");
    const id = await doneProject(ctx, { offerId });

    expect(await moveProject(ctx, { id, to: "sold" })).toMatchObject({
      ok: true,
      value: {
        moved: false,
        confirm: {
          kind: "sell",
          price: 3000,
          buyer: "",
          offer: { id: offerId, name: "Bunny plush" },
        },
      },
    });
  });

  test("pre-fills the agreed price over the offer's, and nothing without either", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx, "30");
    const agreed = await doneProject(ctx, { offerId, agreedPrice: "0" });
    const neither = await doneProject(ctx, { offerId: await newOffer(ctx) });

    expect(await moveProject(ctx, { id: agreed, to: "sold" })).toMatchObject({
      value: { confirm: { price: 0 } },
    });
    expect(await moveProject(ctx, { id: neither, to: "sold" })).toMatchObject({
      value: { confirm: { price: null } },
    });
  });

  test("once confirmed, records a sale linked to the project and its offer, which leaves the offer's stock", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx, "30");
    const sold = await doneProject(ctx, { offerId, name: "Bunny #1" });
    const kept = await doneProject(ctx, { offerId, name: "Bunny #2" });
    expect((await getOffer(ctx, offerId))?.finishedStock).toBe(2);

    expect(
      await moveProject(ctx, {
        id: sold,
        to: "sold",
        sale: { price: "27.50", buyer: "  Ana " },
        date: "2026-12-05",
      }),
    ).toEqual({ ok: true, value: { moved: true, shortfalls: [] } });

    expect((await getProject(ctx, sold))?.status).toBe("sold");
    expect(await getOffer(ctx, offerId)).toMatchObject({
      finishedStock: 1,
      finishedPieces: [{ id: kept, name: "Bunny #2" }],
    });
    expect(await getProjectSale(ctx, sold)).toEqual({
      amount: 2750,
      date: "2026-12-05",
      buyer: "Ana",
      offer: { id: offerId, name: "Bunny plush" },
    });
    expect(await listTransactions(ctx, { type: "sale" })).toMatchObject([
      {
        type: "sale",
        date: "2026-12-05",
        amount: 2750,
        stock: null,
        project: { id: sold, name: "Bunny #1" },
        buyer: "Ana",
      },
    ]);
  });

  test("records a sale with no buyer, at a price of 0, today by default", async ({
    ctx,
  }) => {
    const id = await doneProject(ctx);

    value(
      await moveProject(ctx, {
        id,
        to: "sold",
        sale: { price: "0", buyer: "" },
      }),
    );

    expect(await getProjectSale(ctx, id)).toEqual({
      amount: 0,
      date: today(),
      buyer: null,
      offer: null,
    });
  });

  test("refuses a missing or invalid price, and changes nothing", async ({
    ctx,
  }) => {
    const id = await doneProject(ctx, { agreedPrice: "45" });

    for (const price of ["", "  ", "-5", "abc", "1.234"]) {
      expect(
        await moveProject(ctx, { id, to: "sold", sale: { price, buyer: "" } }),
      ).toEqual({ ok: false, fieldErrors: { price: "invalid-sale-price" } });
    }
    expect(
      await moveProject(ctx, {
        id,
        to: "sold",
        sale: { price: "45", buyer: "" },
        date: "2026-13-40",
      }),
    ).toEqual({ ok: false, fieldErrors: { date: "invalid-date" } });
    expect(
      await moveProject(ctx, {
        id,
        to: "sold",
        sale: { price: "abc", buyer: "" },
        date: "2026-13-40",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: { date: "invalid-date", price: "invalid-sale-price" },
    });
    expect((await getProject(ctx, id))?.status).toBe("done");
    expect(await getProjectSale(ctx, id)).toBeUndefined();
  });

  test("refuses projects that aren't Done", async ({ ctx }) => {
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
    const sale = { price: "20", buyer: "" };

    for (const status of ["wishlist", "planned", "in_progress", "paused"]) {
      if (status !== "wishlist")
        value(await moveProject(ctx, { id, to: status }));
      expect(await moveProject(ctx, { id, to: "sold", sale })).toEqual({
        ok: false,
        error: "move-not-allowed",
      });
    }
    expect(await getProjectSale(ctx, id)).toBeUndefined();
  });
});

describe("taking back a sale", () => {
  /** A project sold for €27.50. */
  async function soldProject(ctx: StorageContext, offerId?: string) {
    const id = await doneProject(ctx, { offerId });
    value(
      await moveProject(ctx, {
        id,
        to: "sold",
        sale: { price: "27.50", buyer: "Ana" },
      }),
    );
    return id;
  }

  test("first asks to confirm, naming the price it no longer earns", async ({
    ctx,
  }) => {
    const id = await soldProject(ctx);

    expect(await moveProject(ctx, { id, to: "done" })).toEqual({
      ok: true,
      value: { moved: false, confirm: { kind: "unsell", price: 2750 } },
    });
    expect((await getProject(ctx, id))?.status).toBe("sold");
  });

  test("once confirmed, deletes the sale and puts the piece back in its offer's stock", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx, "30");
    const id = await soldProject(ctx, offerId);
    expect((await getOffer(ctx, offerId))?.finishedStock).toBe(0);

    expect(await moveProject(ctx, { id, to: "done", confirmed: true })).toEqual(
      { ok: true, value: { moved: true, shortfalls: [] } },
    );

    expect((await getProject(ctx, id))?.status).toBe("done");
    expect(await getProjectSale(ctx, id)).toBeUndefined();
    expect(await listTransactions(ctx, { type: "sale" })).toEqual([]);
    expect((await getOffer(ctx, offerId))?.finishedStock).toBe(1);
  });

  test("keeps what the project used: only the sale goes", async ({ ctx }) => {
    const yarn = value(await createCategory(ctx, { name: "Yarn", fields: [] }));
    const cotton = value(
      await createItem(ctx, {
        categoryId: yarn.id,
        name: "Cotton",
        unit: "skein",
      }),
    );
    const cream = value(
      await addVariant(ctx, { itemId: cotton.id, name: "Cream" }),
    ).id;
    value(
      await recordPurchase(ctx, {
        variantId: cream,
        quantity: "5",
        totalPrice: "15",
        date: "2026-12-01",
      }),
    );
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
    const material = value(
      await addExtraMaterial(ctx, {
        projectId: id,
        variantId: cream,
        quantity: "2",
      }),
    ).id;
    value(await moveProject(ctx, { id, to: "in_progress" }));
    value(
      await moveProject(ctx, {
        id,
        to: "done",
        used: [{ materialId: material, quantity: "2" }],
      }),
    );
    value(
      await moveProject(ctx, {
        id,
        to: "sold",
        sale: { price: "20", buyer: "" },
      }),
    );

    value(await moveProject(ctx, { id, to: "done", confirmed: true }));

    expect(
      (await listTransactions(ctx)).map((transaction) => transaction.type),
    ).toEqual(["consumption", "purchase"]);
    expect((await getProjectConsumption(ctx, id)).total).toBe(600);
    expect((await getVariant(ctx, cream))?.variant).toMatchObject({
      onHand: 3,
      reserved: 0,
    });
  });

  test("allows Sold to move only back to Done", async ({ ctx }) => {
    const id = await soldProject(ctx);

    for (const to of ["wishlist", "planned", "in_progress", "paused"]) {
      expect(await moveProject(ctx, { id, to, confirmed: true })).toEqual({
        ok: false,
        error: "move-not-allowed",
      });
    }
  });
});
