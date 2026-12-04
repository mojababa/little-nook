import { describe, expect } from "vitest";

import { transactions } from "@/db/schema";
import { recordOtherExpense } from "@/server/ledger/transactions";
import { createWorkspace, test } from "@tests/integration/fixtures";

import {
  changeWorkspaceCurrency,
  getWorkspace,
  renameWorkspace,
} from "./workspaces";

describe("renameWorkspace", () => {
  test("renames the workspace", async ({ ctx }) => {
    const result = await renameWorkspace(ctx, { name: "Cosy Corner" });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getWorkspace(ctx)).toMatchObject({ name: "Cosy Corner" });
  });

  test("refuses a blank name and keeps the current one", async ({ ctx }) => {
    await renameWorkspace(ctx, { name: "Cosy Corner" });

    const result = await renameWorkspace(ctx, { name: "   " });

    expect(result).toEqual({ ok: false, error: "name-required" });
    expect(await getWorkspace(ctx)).toMatchObject({ name: "Cosy Corner" });
  });

  test("leaves other workspaces untouched", async ({ ctx }) => {
    const other = await createWorkspace({ name: "Someone else's nook" });

    await renameWorkspace(ctx, { name: "Cosy Corner" });

    expect(await getWorkspace(other)).toMatchObject({
      name: "Someone else's nook",
    });
  });
});

const shipping = { amount: "4.50", date: "2026-11-03", note: "" };

describe("changeWorkspaceCurrency", () => {
  test("changes the currency while the workspace has no transactions", async ({
    ctx,
  }) => {
    expect(await getWorkspace(ctx)).toMatchObject({
      currency: "EUR",
      currencyLocked: false,
    });

    const result = await changeWorkspaceCurrency(ctx, { currency: "RSD" });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getWorkspace(ctx)).toMatchObject({
      currency: "RSD",
      currencyLocked: false,
    });
  });

  test("refuses a currency the app doesn't offer", async ({ ctx }) => {
    const result = await changeWorkspaceCurrency(ctx, { currency: "XYZ" });

    expect(result).toEqual({ ok: false, error: "invalid-currency" });
    expect(await getWorkspace(ctx)).toMatchObject({ currency: "EUR" });
  });

  test("is locked once any transaction is recorded", async ({ ctx }) => {
    await recordOtherExpense(ctx, shipping);

    expect(await getWorkspace(ctx)).toMatchObject({ currencyLocked: true });
    expect(await changeWorkspaceCurrency(ctx, { currency: "USD" })).toEqual({
      ok: false,
      error: "currency-locked",
    });
    expect(await getWorkspace(ctx)).toMatchObject({ currency: "EUR" });
  });

  test("is refused when a transaction being recorded commits first", async ({
    ctx,
  }) => {
    let inserted!: () => void;
    const insertedYet = new Promise<void>((resolve) => (inserted = resolve));
    let commit!: () => void;
    const committing = new Promise<void>((resolve) => (commit = resolve));
    const recording = ctx.db.transaction(async (tx) => {
      await tx.insert(transactions).values({
        workspaceId: ctx.workspaceId,
        type: "other_expense",
        amount: 450,
        date: "2026-11-03",
      });
      inserted();
      await committing;
    });
    await insertedYet;

    const changing = changeWorkspaceCurrency(ctx, { currency: "USD" });
    // Long enough for the change to finish, were it not waiting.
    await new Promise((resolve) => setTimeout(resolve, 300));
    commit();
    await recording;

    expect(await changing).toEqual({ ok: false, error: "currency-locked" });
    expect(await getWorkspace(ctx)).toMatchObject({ currency: "EUR" });
  });

  test("doesn't lock other workspaces", async ({ ctx }) => {
    const other = await createWorkspace();
    await recordOtherExpense(other, shipping);

    expect(await changeWorkspaceCurrency(ctx, { currency: "USD" })).toEqual({
      ok: true,
      value: undefined,
    });
  });
});
