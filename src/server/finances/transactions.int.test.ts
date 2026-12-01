import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import type { WorkspaceContext } from "@/server/context";
import { createCategory, listCategories } from "@/server/inventory/categories";
import { createItem } from "@/server/inventory/items";
import { addVariant } from "@/server/inventory/variants";
import {
  deleteTransaction,
  recordAdjustment,
  recordOtherExpense,
  recordOtherIncome,
  recordPurchase,
  updateTransaction,
} from "@/server/ledger/transactions";

import {
  exportTransactionsCsv,
  listTransactions,
  type CsvLabels,
  type ListedTransaction,
} from "./transactions";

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

    expect(result).toEqual({ ok: false, error: "invalid-amount" });
    expect(await listTransactions(workspace)).toEqual([]);
  });

  test("refuses a day that doesn't exist", async ({ ctx }) => {
    const result = await recordOtherIncome(ctx, {
      amount: "5",
      date: "2026-02-30",
    });

    expect(result).toEqual({ ok: false, error: "invalid-date" });
  });

  test("refuses a Serbian thousands separator rather than read a decimal", async ({
    ctx,
  }) => {
    const result = await recordOtherIncome(ctx, {
      amount: "1.500",
      date: "2026-11-03",
      typedIn: "sr-Latn",
    });

    expect(result).toEqual({ ok: false, error: "invalid-amount" });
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
        note: "Courier",
      },
    ]);
  });

  test("checks the new amount as when recording", async ({ ctx }) => {
    const id = await income(ctx, "2026-11-03", "5.00");

    const result = await updateTransaction(ctx, {
      id,
      amount: "0",
      date: "2026-11-03",
    });

    expect(result).toEqual({ ok: false, error: "invalid-amount" });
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

describe("listTransactions", () => {
  test("lists every type, latest date first, with the stock that changed", async ({
    ctx,
  }) => {
    const variantId = await yarn(ctx, { category: "Yarn", item: "Cotton" });
    await expense(ctx, "2026-11-03", "2.00");
    await recordPurchase(ctx, {
      variantId,
      quantity: "3",
      totalPrice: "9.60",
      date: "2026-11-01",
    });
    await income(ctx, "2026-11-20", "5.00", "Tip at the market");
    await recordAdjustment(ctx, {
      variantId,
      quantity: "-0.5",
      date: "2026-11-10",
    });

    const listed = await listTransactions(ctx);

    expect(
      listed.map(({ type, date, amount, quantity, note }) => ({
        type,
        date,
        amount,
        quantity,
        note,
      })),
    ).toEqual([
      {
        type: "other_income",
        date: "2026-11-20",
        amount: 500,
        quantity: null,
        note: "Tip at the market",
      },
      {
        type: "adjustment",
        date: "2026-11-10",
        amount: null,
        quantity: -0.5,
        note: null,
      },
      {
        type: "other_expense",
        date: "2026-11-03",
        amount: -200,
        quantity: null,
        note: null,
      },
      {
        type: "purchase",
        date: "2026-11-01",
        amount: -960,
        quantity: 3,
        note: null,
      },
    ]);
    expect(listed[3].stock).toEqual({
      variantId,
      variantName: "",
      itemId: expect.any(String),
      itemName: "Cotton",
      unit: "skein",
      categoryId: expect.any(String),
      categoryName: "Yarn",
    });
  });

  test("lists only the workspace's own", async ({ ctx }) => {
    await expense(await createWorkspace(), "2026-11-03", "2.00");

    expect(await listTransactions(ctx)).toEqual([]);
  });
});

describe("listTransactions filters", () => {
  /**
   * Yarn bought on 1 Nov and corrected on 10 Nov, hooks bought on 5 Nov,
   * shipping paid on 3 Nov and a tip received on 20 Nov.
   */
  async function ledger(ctx: WorkspaceContext) {
    const cotton = await yarn(ctx, { category: "Yarn", item: "Cotton" });
    const hook = await yarn(ctx, { category: "Hooks", item: "Clover 4mm" });
    await recordPurchase(ctx, {
      variantId: cotton,
      quantity: "3",
      totalPrice: "9.60",
      date: "2026-11-01",
    });
    await expense(ctx, "2026-11-03", "2.00", "Shipping");
    await recordPurchase(ctx, {
      variantId: hook,
      quantity: "1",
      totalPrice: "7.00",
      date: "2026-11-05",
    });
    await recordAdjustment(ctx, {
      variantId: cotton,
      quantity: "-1",
      date: "2026-11-10",
    });
    await income(ctx, "2026-11-20", "5.00", "Tip");
    const categories = await listCategories(ctx);
    const yarnCategory = categories.find((c) => c.name === "Yarn")!;
    return { yarnCategoryId: yarnCategory.id };
  }

  /** What tells the ledger's transactions apart: type and date. */
  const summary = (listed: ListedTransaction[]) =>
    listed.map(({ type, date }) => `${type} ${date}`);

  test("narrows to one type", async ({ ctx }) => {
    await ledger(ctx);

    const listed = await listTransactions(ctx, { type: "purchase" });

    expect(summary(listed)).toEqual([
      "purchase 2026-11-05",
      "purchase 2026-11-01",
    ]);
  });

  test("narrows to a date range, both days included", async ({ ctx }) => {
    await ledger(ctx);

    const listed = await listTransactions(ctx, {
      from: "2026-11-03",
      to: "2026-11-10",
    });

    expect(summary(listed)).toEqual([
      "adjustment 2026-11-10",
      "purchase 2026-11-05",
      "other_expense 2026-11-03",
    ]);
  });

  test("narrows to the stock of one inventory category", async ({ ctx }) => {
    const { yarnCategoryId } = await ledger(ctx);

    const listed = await listTransactions(ctx, { categoryId: yarnCategoryId });

    expect(summary(listed)).toEqual([
      "adjustment 2026-11-10",
      "purchase 2026-11-01",
    ]);
  });

  test("combines filters", async ({ ctx }) => {
    const { yarnCategoryId } = await ledger(ctx);

    const listed = await listTransactions(ctx, {
      type: "purchase",
      categoryId: yarnCategoryId,
      from: "2026-11-01",
      to: "2026-11-01",
    });

    expect(summary(listed)).toEqual(["purchase 2026-11-01"]);
  });

  test("ignores filters it can't read, as a hand-edited URL may send", async ({
    ctx,
  }) => {
    await ledger(ctx);

    const listed = await listTransactions(ctx, {
      type: "gift",
      from: "last week",
      to: "2026-02-30",
      categoryId: "yarn",
    });

    expect(listed).toHaveLength(5);
  });
});

/** A yarn counted in skeins, without variations: its only variant's id. */
async function yarn(
  ctx: WorkspaceContext,
  names: { category: string; item: string },
): Promise<string> {
  const category = await createCategory(ctx, {
    name: names.category,
    fields: [],
  });
  if (!category.ok) throw new Error(category.error);
  const item = await createItem(ctx, {
    categoryId: category.value.id,
    name: names.item,
    unit: "skein",
  });
  if (!item.ok) throw new Error(item.error);
  return item.value.variantId;
}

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

describe("exportTransactionsCsv", () => {
  const labels: CsvLabels = {
    columns: {
      date: "Date",
      type: "Type",
      category: "Category",
      item: "Item",
      variant: "Variant",
      quantity: "Quantity",
      unit: "Unit",
      amount: "Amount",
      currency: "Currency",
      note: "Note",
    },
    types: {
      purchase: "Purchase",
      adjustment: "Adjustment",
      other_expense: "Other expense",
      other_income: "Other income",
    },
    units: { piece: "pieces", skein: "skeins", gram: "grams", meter: "meters" },
  };

  /** The CSV's lines. */
  async function csvLines(ctx: WorkspaceContext, filters = {}) {
    const csv = await exportTransactionsCsv(ctx, filters, labels);
    expect(csv.endsWith("\r\n")).toBe(true);
    return csv.slice(0, -2).split("\r\n");
  }

  test("has a row per transaction, latest first, amounts signed in the workspace currency", async ({
    ctx,
  }) => {
    const cotton = await yarn(ctx, { category: "Yarn", item: "Cotton" });
    await recordPurchase(ctx, {
      variantId: cotton,
      quantity: "2.5",
      totalPrice: "9.60",
      date: "2026-11-01",
      note: "Market stall",
    });
    await recordAdjustment(ctx, {
      variantId: cotton,
      quantity: "-0.5",
      date: "2026-11-10",
    });
    await expense(ctx, "2026-11-03", "1234.50", "Shipping");
    await income(ctx, "2026-11-20", "5.00", "Tip");

    expect(await csvLines(ctx)).toEqual([
      "Date,Type,Category,Item,Variant,Quantity,Unit,Amount,Currency,Note",
      "2026-11-20,Other income,,,,,,5.00,EUR,Tip",
      "2026-11-10,Adjustment,Yarn,Cotton,,-0.5,skeins,,,",
      "2026-11-03,Other expense,,,,,,-1234.50,EUR,Shipping",
      "2026-11-01,Purchase,Yarn,Cotton,,2.5,skeins,-9.60,EUR,Market stall",
    ]);
  });

  test("writes amounts with as many decimals as the currency has", async () => {
    const yen = await createWorkspace({ currency: "JPY" });
    await expense(yen, "2026-11-03", "1500");

    const [, row] = await csvLines(yen);

    expect(row).toBe("2026-11-03,Other expense,,,,,,-1500,JPY,");
  });

  test("has only the transactions the filters keep", async ({ ctx }) => {
    await expense(ctx, "2026-10-31", "2.00", "October");
    await expense(ctx, "2026-11-03", "3.00", "November");
    await income(ctx, "2026-11-04", "5.00", "Tip");

    const lines = await csvLines(ctx, {
      type: "other_expense",
      from: "2026-11-01",
    });

    expect(lines).toEqual([
      "Date,Type,Category,Item,Variant,Quantity,Unit,Amount,Currency,Note",
      "2026-11-03,Other expense,,,,,,-3.00,EUR,November",
    ]);
  });

  test("quotes text with commas, quotes or line breaks", async ({ ctx }) => {
    await expense(ctx, "2026-11-03", "2.00", 'Post, "express"\nto Niš');

    const csv = await exportTransactionsCsv(ctx, {}, labels);

    expect(csv).toContain(
      '2026-11-03,Other expense,,,,,,-2.00,EUR,"Post, ""express""\nto Niš"\r\n',
    );
  });

  test("keeps text a spreadsheet would run as a formula as plain text", async ({
    ctx,
  }) => {
    await expense(ctx, "2026-11-03", "2.00", '=HYPERLINK("x")');
    await expense(ctx, "2026-11-02", "2.00", "+381 shipping");
    await expense(ctx, "2026-11-01", "2.00", "@market");

    const notes = (await csvLines(ctx))
      .slice(1)
      .map((line) => line.split(",").at(-1));

    expect(notes).toEqual([
      '"\'=HYPERLINK(""x"")"',
      "'+381 shipping",
      "'@market",
    ]);
  });

  test("has the variant's name for an item with variations", async ({
    ctx,
  }) => {
    const category = await createCategory(ctx, { name: "Yarn", fields: [] });
    if (!category.ok) throw new Error(category.error);
    const item = await createItem(ctx, {
      categoryId: category.value.id,
      name: "Cotton",
      unit: "gram",
    });
    if (!item.ok) throw new Error(item.error);
    const red = await addVariant(ctx, { itemId: item.value.id, name: "Red" });
    if (!red.ok) throw new Error(red.error);
    await recordPurchase(ctx, {
      variantId: red.value.id,
      quantity: "100",
      totalPrice: "4",
      date: "2026-11-01",
    });

    const [, row] = await csvLines(ctx);

    expect(row).toBe(
      "2026-11-01,Purchase,Yarn,Cotton,Red,100,grams,-4.00,EUR,",
    );
  });
});
