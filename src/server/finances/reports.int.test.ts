import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";
import type { StorageContext } from "@/server/files/files";
import { createCategory } from "@/server/inventory/categories";
import { createItem } from "@/server/inventory/items";
import {
  recordAdjustment,
  recordOtherExpense,
  recordOtherIncome,
  recordPurchase,
} from "@/server/ledger/transactions";
import { addExtraMaterial } from "@/server/projects/materials";
import {
  createProject,
  deleteProject,
  moveProject,
} from "@/server/projects/projects";
import { addWorkSession, startTimer } from "@/server/projects/work-sessions";

import { getFinanceReport } from "./reports";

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

/** A new variant to buy: Yarn › Cotton, its only variant. */
async function yarn(ctx: WorkspaceContext) {
  const category = value(
    await createCategory(ctx, { name: "Yarn", fields: [] }),
  );
  return value(
    await createItem(ctx, {
      categoryId: category.id,
      name: "Cotton",
      unit: "skein",
    }),
  ).variantId;
}

/** Records buying `quantity` of `variantId` for `totalPrice` (EUR) on `date`. */
async function buy(
  ctx: WorkspaceContext,
  variantId: string,
  date: string,
  totalPrice: string,
  quantity = "1",
) {
  value(await recordPurchase(ctx, { variantId, quantity, totalPrice, date }));
}

async function expense(ctx: WorkspaceContext, date: string, amount: string) {
  value(await recordOtherExpense(ctx, { amount, date, note: "" }));
}

async function income(ctx: WorkspaceContext, date: string, amount: string) {
  value(await recordOtherIncome(ctx, { amount, date, note: "" }));
}

/** A new freeform project, already in progress: its id. */
async function projectInProgress(ctx: StorageContext, name: string) {
  const { id } = value(
    await createProject(ctx, {
      name,
      patternId: "",
      clientName: "",
      dueDate: "",
      agreedPrice: "",
      notes: "",
    }),
  );
  value(await moveProject(ctx, { id, to: "in_progress" }));
  return id;
}

/**
 * Finishes the project `id` on `date`, having used all of `materials`
 * (each `[materialId, quantity]`), then sells it for `price` (EUR) then.
 */
async function finishAndSell(
  ctx: StorageContext,
  id: string,
  date: string,
  price: string,
  materials: [string, string][] = [],
) {
  const used = materials.map(([materialId, quantity]) => ({
    materialId,
    quantity,
  }));
  value(await moveProject(ctx, { id, to: "done", used, date }));
  value(
    await moveProject(ctx, {
      id,
      to: "sold",
      sale: { price, buyer: "" },
      date,
    }),
  );
}

/** A project, made with nothing, sold for `price` (EUR) on `date`. */
async function soldProject(
  ctx: StorageContext,
  date: string,
  price: string,
  name = "Bunny",
) {
  const id = await projectInProgress(ctx, name);
  await finishAndSell(ctx, id, date, price);
  return id;
}

describe("getFinanceReport totals", () => {
  test("adds up the period's money paid and received, and the profit", async ({
    ctx,
  }) => {
    const variantId = await yarn(ctx);
    await buy(ctx, variantId, "2026-11-02", "12.40");
    await buy(ctx, variantId, "2026-11-15", "7.60");
    await expense(ctx, "2026-11-03", "4.50");
    await income(ctx, "2026-11-20", "5.00");
    await soldProject(ctx, "2026-11-25", "45");
    // Moves no money: left out.
    value(
      await recordAdjustment(ctx, {
        variantId,
        quantity: "-1",
        date: "2026-11-10",
      }),
    );

    const { totals } = await getFinanceReport(ctx, {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(totals).toEqual({
      materialPurchases: 2000,
      otherExpenses: 450,
      expenses: 2450,
      sales: 4500,
      otherIncome: 500,
      income: 5000,
      profit: 2550,
    });
  });

  test("counts the period's first and last days, and no day outside it", async ({
    ctx,
  }) => {
    await expense(ctx, "2026-10-31", "1.00");
    await expense(ctx, "2026-11-01", "2.00");
    await income(ctx, "2026-11-30", "3.00");
    await income(ctx, "2026-12-01", "4.00");

    const { totals } = await getFinanceReport(ctx, {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(totals).toMatchObject({ expenses: 200, income: 300, profit: 100 });
  });

  test("shows a loss as a negative profit, and an empty period as nothing", async ({
    ctx,
  }) => {
    await expense(ctx, "2026-11-05", "8.00");
    await income(ctx, "2026-11-06", "3.00");

    expect(
      (await getFinanceReport(ctx, { from: "2026-11-01", to: "2026-11-30" }))
        .totals.profit,
    ).toBe(-500);
    expect(
      (await getFinanceReport(ctx, { from: "2026-01-01", to: "2026-01-31" }))
        .totals,
    ).toEqual({
      materialPurchases: 0,
      otherExpenses: 0,
      expenses: 0,
      sales: 0,
      otherIncome: 0,
      income: 0,
      profit: 0,
    });
  });

  test("leaves out other workspaces' money", async ({ ctx }) => {
    const other = await createWorkspace();
    await expense(other, "2026-11-05", "8.00");
    await income(ctx, "2026-11-06", "3.00");

    expect(
      (await getFinanceReport(ctx, { from: "2026-11-01", to: "2026-11-30" }))
        .totals,
    ).toMatchObject({ expenses: 0, income: 300 });
  });
});

describe("getFinanceReport months", () => {
  test("totals income and expenses by month, over the year to the period's end", async ({
    ctx,
  }) => {
    const variantId = await yarn(ctx);
    // Before the 12 months: left out.
    await expense(ctx, "2025-11-30", "9.00");
    await buy(ctx, variantId, "2025-12-01", "2.00");
    await income(ctx, "2026-02-14", "1.50");
    await expense(ctx, "2026-10-31", "1.00");
    await soldProject(ctx, "2026-11-01", "45");
    await income(ctx, "2026-11-30", "5.00");
    // After the period: left out.
    await income(ctx, "2026-12-01", "7.00");

    const { months } = await getFinanceReport(ctx, {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(months).toEqual([
      { month: "2025-12", income: 0, expenses: 200 },
      { month: "2026-01", income: 0, expenses: 0 },
      { month: "2026-02", income: 150, expenses: 0 },
      { month: "2026-03", income: 0, expenses: 0 },
      { month: "2026-04", income: 0, expenses: 0 },
      { month: "2026-05", income: 0, expenses: 0 },
      { month: "2026-06", income: 0, expenses: 0 },
      { month: "2026-07", income: 0, expenses: 0 },
      { month: "2026-08", income: 0, expenses: 0 },
      { month: "2026-09", income: 0, expenses: 0 },
      { month: "2026-10", income: 0, expenses: 100 },
      { month: "2026-11", income: 5000, expenses: 0 },
    ]);
  });

  test("covers every month of a period longer than a year", async ({ ctx }) => {
    await expense(ctx, "2025-01-10", "1.00");
    await income(ctx, "2026-06-10", "2.00");
    await income(ctx, "2026-06-20", "1.00");

    const { months } = await getFinanceReport(ctx, {
      from: "2025-01-01",
      to: "2026-06-15",
    });

    expect(months).toHaveLength(18);
    expect(months[0]).toEqual({ month: "2025-01", income: 0, expenses: 100 });
    // A month the period only partly covers is charted whole.
    expect(months.at(-1)).toEqual({
      month: "2026-06",
      income: 300,
      expenses: 0,
    });
  });
});

describe("getFinanceReport projects", () => {
  test("shows each project sold in the period with its margin and effective hourly rate", async ({
    ctx,
  }) => {
    const variantId = await yarn(ctx);
    // €3 a skein.
    await buy(ctx, variantId, "2026-10-01", "15", "5");
    const hat = await projectInProgress(ctx, "Hat");
    const material = value(
      await addExtraMaterial(ctx, { projectId: hat, variantId, quantity: "2" }),
    ).id;
    const maker = await addMember(ctx);
    value(
      await addWorkSession(maker, {
        projectId: hat,
        startedAt: "2026-11-02T09:00:00Z",
        endedAt: "2026-11-02T11:00:00Z",
      }),
    );
    value(
      await addWorkSession(maker, {
        projectId: hat,
        startedAt: "2026-11-03T09:00:00Z",
        endedAt: "2026-11-03T10:30:00Z",
      }),
    );
    // Still running: not time worked yet.
    value(await startTimer(await addMember(ctx), hat));
    await finishAndSell(ctx, hat, "2026-11-12", "45", [[material, "2"]]);
    const bunny = await soldProject(ctx, "2026-11-20", "30", "Bunny");
    // Sold outside the period: left out.
    await soldProject(ctx, "2026-10-31", "20", "Fox");

    const { projects } = await getFinanceReport(ctx, {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(projects).toEqual([
      {
        id: bunny,
        name: "Bunny",
        soldOn: "2026-11-20",
        price: 3000,
        materialCost: 0,
        margin: 3000,
        workedMs: 0,
        // No time worked to divide by.
        hourlyRate: null,
      },
      {
        id: hat,
        name: "Hat",
        soldOn: "2026-11-12",
        price: 4500,
        materialCost: 600,
        margin: 3900,
        workedMs: 3.5 * 3_600_000,
        // €39 over 3½ hours: €11.142857… an hour, to the cent.
        hourlyRate: 1114,
      },
    ]);
  });

  test("shows a loss as a negative margin and hourly rate", async ({ ctx }) => {
    const variantId = await yarn(ctx);
    await buy(ctx, variantId, "2026-10-01", "40", "1");
    const id = await projectInProgress(ctx, "Blanket");
    const material = value(
      await addExtraMaterial(ctx, { projectId: id, variantId, quantity: "1" }),
    ).id;
    value(
      await addWorkSession(await addMember(ctx), {
        projectId: id,
        startedAt: "2026-11-02T09:00:00Z",
        endedAt: "2026-11-02T11:00:00Z",
      }),
    );
    await finishAndSell(ctx, id, "2026-11-10", "30", [[material, "1"]]);

    const { projects } = await getFinanceReport(ctx, {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(projects).toEqual([
      expect.objectContaining({
        margin: -1000,
        hourlyRate: -500,
      }),
    ]);
  });
});

describe("getFinanceReport deleted and other workspaces' projects", () => {
  test("counts a deleted project's sale as income, but doesn't list it", async ({
    ctx,
  }) => {
    const id = await soldProject(ctx, "2026-11-12", "45");
    value(await deleteProject(ctx, id));

    const report = await getFinanceReport(ctx, {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(report.totals.sales).toBe(4500);
    expect(report.projects).toEqual([]);
  });

  test("leaves out other workspaces' months and projects", async ({ ctx }) => {
    const other = { ...(await createWorkspace()), files: ctx.files };
    await soldProject(other, "2026-11-12", "45");

    const report = await getFinanceReport(ctx, {
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(report.months.every((month) => !month.income)).toBe(true);
    expect(report.projects).toEqual([]);
  });
});
