import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";

import { offers, projects, transactions, workspaces } from "@/db/schema";
import { recordOtherExpense } from "@/server/ledger/transactions";
import { createWorkspace, test } from "@tests/integration/fixtures";

import {
  changeWorkspaceCurrency,
  getWorkspace,
  renameWorkspace,
  setWorkspacePricing,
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

    expect(result).toEqual({
      ok: false,
      fieldErrors: { name: "name-required" },
    });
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

  test("keeps the number rates and prices were set at, rounded to the new minor unit", async ({
    ctx,
  }) => {
    await setWorkspacePricing(ctx, {
      hourlyRate: "12.50",
      materialsMarkup: "",
    });
    const [offer] = await ctx.db
      .insert(offers)
      .values({
        workspaceId: ctx.workspaceId,
        name: "Sleepy bunny",
        listedPrice: 3599,
        hourlyRate: 2000,
      })
      .returning({ id: offers.id });
    const [project] = await ctx.db
      .insert(projects)
      .values({
        workspaceId: ctx.workspaceId,
        name: "Bunny",
        agreedPrice: 4000,
      })
      .returning({ id: projects.id });
    const other = await createWorkspace();
    await setWorkspacePricing(other, {
      hourlyRate: "9.99",
      materialsMarkup: "",
    });
    const amounts = async () => ({
      workspace: (await getWorkspace(ctx))?.hourlyRate,
      offer: await ctx.db
        .select({ listed: offers.listedPrice, rate: offers.hourlyRate })
        .from(offers)
        .where(eq(offers.id, offer.id)),
      project: await ctx.db
        .select({ agreed: projects.agreedPrice })
        .from(projects)
        .where(eq(projects.id, project.id)),
    });

    // EUR has cents, JPY none.
    await changeWorkspaceCurrency(ctx, { currency: "JPY" });
    expect(await amounts()).toEqual({
      workspace: 13,
      offer: [{ listed: 36, rate: 20 }],
      project: [{ agreed: 40 }],
    });
    await changeWorkspaceCurrency(ctx, { currency: "USD" });
    expect(await amounts()).toEqual({
      workspace: 1300,
      offer: [{ listed: 3600, rate: 2000 }],
      project: [{ agreed: 4000 }],
    });
    // Between two with cents, nothing changes.
    await changeWorkspaceCurrency(ctx, { currency: "EUR" });
    expect(await amounts()).toMatchObject({ workspace: 1300 });
    expect(await getWorkspace(other)).toMatchObject({ hourlyRate: 999 });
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

describe("setWorkspacePricing", () => {
  test("starts with no hourly rate and no markup", async ({ ctx }) => {
    expect(await getWorkspace(ctx)).toMatchObject({
      hourlyRate: null,
      materialsMarkup: 0,
    });
  });

  test("keeps the hourly rate in minor units and the markup in percent", async ({
    ctx,
  }) => {
    const result = await setWorkspacePricing(ctx, {
      hourlyRate: "12,50",
      materialsMarkup: "12,5",
      typedIn: "sr-Latn",
    });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await getWorkspace(ctx)).toMatchObject({
      hourlyRate: 1250,
      materialsMarkup: 12.5,
    });
  });

  test("clears both when left blank", async ({ ctx }) => {
    await setWorkspacePricing(ctx, { hourlyRate: "15", materialsMarkup: "25" });

    await setWorkspacePricing(ctx, { hourlyRate: " ", materialsMarkup: "" });

    expect(await getWorkspace(ctx)).toMatchObject({
      hourlyRate: null,
      materialsMarkup: 0,
    });
  });

  test("refuses a rate or markup that isn't an amount of 0 or more", async ({
    ctx,
  }) => {
    await setWorkspacePricing(ctx, { hourlyRate: "15", materialsMarkup: "25" });

    for (const hourlyRate of ["-1", "abc", "1.234", "12.505"]) {
      expect(
        await setWorkspacePricing(ctx, {
          hourlyRate,
          materialsMarkup: "",
          typedIn: "en",
        }),
      ).toEqual({
        ok: false,
        fieldErrors: { hourlyRate: "invalid-hourly-rate" },
      });
    }
    for (const materialsMarkup of ["-5", "10%", "12.345", "10000"]) {
      expect(
        await setWorkspacePricing(ctx, { hourlyRate: "", materialsMarkup }),
      ).toEqual({
        ok: false,
        fieldErrors: { materialsMarkup: "invalid-markup" },
      });
    }
    expect(await getWorkspace(ctx)).toMatchObject({
      hourlyRate: 1500,
      materialsMarkup: 25,
    });
  });

  test("refuses a wrong rate and markup together", async ({ ctx }) => {
    expect(
      await setWorkspacePricing(ctx, {
        hourlyRate: "fifteen",
        materialsMarkup: "-5",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: {
        hourlyRate: "invalid-hourly-rate",
        materialsMarkup: "invalid-markup",
      },
    });
  });

  test("sets nothing once the workspace is gone", async () => {
    const gone = await createWorkspace();
    await gone.db.delete(workspaces).where(eq(workspaces.id, gone.workspaceId));

    expect(
      await setWorkspacePricing(gone, {
        hourlyRate: "15",
        materialsMarkup: "",
      }),
    ).toEqual({ ok: true, value: undefined });
  });

  test("takes the hourly rate exact to the currency's minor unit", async () => {
    const yen = await createWorkspace({ currency: "JPY" });

    expect(
      await setWorkspacePricing(yen, {
        hourlyRate: "1.5",
        materialsMarkup: "",
      }),
    ).toEqual({
      ok: false,
      fieldErrors: { hourlyRate: "invalid-hourly-rate" },
    });
    await setWorkspacePricing(yen, { hourlyRate: "1500", materialsMarkup: "" });
    expect(await getWorkspace(yen)).toMatchObject({ hourlyRate: 1500 });
  });
});
