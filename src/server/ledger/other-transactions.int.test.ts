import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";
import { listTransactions } from "@/server/finances/transactions";

import {
  deleteTransaction,
  recordOtherExpense,
  recordOtherIncome,
  updateTransaction,
} from "./transactions";

// Other expenses and income, as the Finances transaction list shows them.

describe("recordOtherExpense", () => {
  test("lists the expense as money out", async ({ ctx }) => {
    const result = await recordOtherExpense(ctx, {
      amount: "4.50",
      date: "2026-11-03",
      note: " Shipping to Novi Sad ",
    });

    expect(result.ok).toBe(true);
    expect(await listTransactions(ctx)).toEqual([
      {
        id: expect.any(String),
        type: "other_expense",
        date: "2026-11-03",
        amount: -450,
        quantity: null,
        stock: null,
        project: null,
        buyer: null,
        note: "Shipping to Novi Sad",
      },
    ]);
  });
});

describe("recordOtherIncome", () => {
  test("lists the income as money in, in the currency's minor units", async () => {
    const yen = await createWorkspace({ currency: "JPY" });

    await income(yen, "2026-11-03", "1500");

    const [listed] = await listTransactions(yen);
    expect(listed).toMatchObject({ type: "other_income", amount: 1500 });
  });

  test.each([
    ["zero", "EUR", "0.00"],
    ["a negative amount", "EUR", "-3"],
    ["more decimals than the currency has", "EUR", "1.005"],
    ["fractions of a currency without them", "JPY", "12.5"],
    ["no number", "EUR", "a lot"],
    ["nothing", "EUR", " "],
  ])("refuses %s", async (_case, currency, amount) => {
    const workspace = await createWorkspace({ currency: currency as "EUR" });

    const result = await recordOtherIncome(workspace, {
      amount,
      date: "2026-11-03",
    });

    expect(result).toEqual({
      ok: false,
      fieldErrors: { amount: "invalid-amount" },
    });
    expect(await listTransactions(workspace)).toEqual([]);
  });

  test("refuses a day that doesn't exist", async ({ ctx }) => {
    const result = await recordOtherIncome(ctx, {
      amount: "5",
      date: "2026-02-30",
    });

    expect(result).toEqual({
      ok: false,
      fieldErrors: { date: "invalid-date" },
    });
  });

  test("refuses a Serbian thousands separator rather than read a decimal", async ({
    ctx,
  }) => {
    const result = await recordOtherIncome(ctx, {
      amount: "1.500",
      date: "2026-11-03",
      typedIn: "sr-Latn",
    });

    expect(result).toEqual({
      ok: false,
      fieldErrors: { amount: "invalid-amount" },
    });
  });

  test("refuses a wrong amount and date together", async ({ ctx }) => {
    const result = await recordOtherIncome(ctx, {
      amount: "five",
      date: "",
    });

    expect(result).toEqual({
      ok: false,
      fieldErrors: { amount: "invalid-amount", date: "invalid-date" },
    });
    expect(await listTransactions(ctx)).toEqual([]);
  });
});

describe("updateTransaction of an other expense or income", () => {
  test("corrects its amount, date and note", async ({ ctx }) => {
    const id = await expense(ctx, "2026-11-03", "2.00", "Stamps");

    const result = await updateTransaction(ctx, {
      id,
      amount: "12,40",
      date: "2026-11-04",
      note: "Courier",
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await listTransactions(ctx)).toEqual([
      {
        id,
        type: "other_expense",
        date: "2026-11-04",
        amount: -1240,
        quantity: null,
        stock: null,
        project: null,
        buyer: null,
        note: "Courier",
      },
    ]);
  });

  test("checks the new amount and date as when recording", async ({ ctx }) => {
    const id = await income(ctx, "2026-11-03", "5.00");

    const result = await updateTransaction(ctx, {
      id,
      amount: "0",
      date: "2026-13-01",
    });

    expect(result).toEqual({
      ok: false,
      fieldErrors: { amount: "invalid-amount", date: "invalid-date" },
    });
    const [listed] = await listTransactions(ctx);
    expect(listed.amount).toBe(500);
  });

  test("refuses another workspace's", async ({ ctx }) => {
    const theirs = await createWorkspace();
    const id = await income(theirs, "2026-11-03", "5.00");

    const result = await updateTransaction(ctx, {
      id,
      amount: "99",
      date: "2026-11-03",
    });

    expect(result).toEqual({ ok: false, error: "not-found" });
    const [listed] = await listTransactions(theirs);
    expect(listed.amount).toBe(500);
  });
});

describe("deleteTransaction of an other expense or income", () => {
  test("takes it off the list", async ({ ctx }) => {
    const id = await expense(ctx, "2026-11-03", "2.00");
    await income(ctx, "2026-11-04", "5.00");

    const result = await deleteTransaction(ctx, id);

    expect(result).toEqual({ ok: true, value: undefined });
    expect((await listTransactions(ctx)).map((entry) => entry.type)).toEqual([
      "other_income",
    ]);
  });
});

/** Records an other expense that must go through: its id. */
async function expense(
  ctx: WorkspaceContext,
  date: string,
  amount: string,
  note?: string,
): Promise<string> {
  const result = await recordOtherExpense(ctx, { amount, date, note });
  if (!result.ok) throw new Error(result.error);
  return result.value.id;
}

/** Records an other income that must go through: its id. */
async function income(
  ctx: WorkspaceContext,
  date: string,
  amount: string,
  note?: string,
): Promise<string> {
  const result = await recordOtherIncome(ctx, { amount, date, note });
  if (!result.ok) throw new Error(result.error);
  return result.value.id;
}
