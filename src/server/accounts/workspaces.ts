import { eq, sql, type AnyColumn } from "drizzle-orm";

import { offers, projects, transactions, workspaces } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { isCurrency, minorUnitDigits } from "@/lib/currencies";
import { parseMoney, parsePercent } from "@/lib/typed-numbers";
import type { WorkspaceContext } from "@/server/context";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

/** Whether the workspace has recorded any transaction. */
const hasTransactions = (workspaceId: string) =>
  sql<boolean>`exists (select 1 from ${transactions} where ${transactions.workspaceId} = ${workspaceId})`;

export async function getWorkspace(ctx: WorkspaceContext) {
  const [workspace] = await ctx.db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      currency: workspaces.currency,
      /** Once any transaction is recorded, the currency can't change. */
      currencyLocked: hasTransactions(ctx.workspaceId),
      plan: workspaces.plan,
      hourlyRate: workspaces.hourlyRate,
      materialsMarkup: workspaces.materialsMarkup,
    })
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId));
  // None once the workspace is gone, e.g. deleted with its account.
  return (
    workspace && {
      ...workspace,
      /** In percent, e.g. 25 for 25%. */
      materialsMarkup: Number(workspace.materialsMarkup),
    }
  );
}

/**
 * Refusals of the inputs pricing is typed into, keyed by input:
 * `hourlyRate` and `materialsMarkup`.
 */
type PricingInputError = "invalid-hourly-rate" | "invalid-markup";

/**
 * Sets what offers are priced at: the maker's hourly rate, in the
 * workspace currency (blank for none yet), and the markup on materials,
 * in percent (blank for none).
 */
export async function setWorkspacePricing(
  ctx: WorkspaceContext,
  input: { hourlyRate: string; materialsMarkup: string; typedIn?: Locale },
): Promise<Result<undefined, never, PricingInputError>> {
  const fieldErrors: FieldErrors<PricingInputError> = {};
  let hourlyRate: number | null = null;
  if (input.hourlyRate.trim()) {
    const [workspace] = await ctx.db
      .select({ currency: workspaces.currency })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspaceId));
    // Gone, e.g. deleted with its account: there's nothing left to set.
    if (!workspace) return ok();
    const rate = parseMoney(
      input.hourlyRate,
      minorUnitDigits(workspace.currency),
      input.typedIn,
    );
    if (rate === undefined) fieldErrors.hourlyRate = "invalid-hourly-rate";
    else hourlyRate = rate;
  }
  const materialsMarkup = input.materialsMarkup.trim()
    ? parsePercent(input.materialsMarkup, input.typedIn)
    : "0";
  if (materialsMarkup === undefined) {
    fieldErrors.materialsMarkup = "invalid-markup";
  }
  const refused = refuseFields(fieldErrors);
  if (refused) return refused;

  await ctx.db
    .update(workspaces)
    .set({ hourlyRate, materialsMarkup, updatedAt: new Date() })
    .where(eq(workspaces.id, ctx.workspaceId));
  return ok();
}

export async function renameWorkspace(
  ctx: WorkspaceContext,
  input: { name: string },
): Promise<Result<undefined, never, "name-required">> {
  const name = input.name.trim();
  if (!name) return refuseFields({ name: "name-required" })!;

  await ctx.db
    .update(workspaces)
    .set({ name, updatedAt: new Date() })
    .where(eq(workspaces.id, ctx.workspaceId));
  return ok();
}

/**
 * Changes the currency all the workspace's money is in. Only while it has
 * no transactions: amounts already recorded are in the current currency.
 * The amounts kept outside them (rates and prices) keep the number they
 * were typed as, e.g. 15 USD becomes 15 JPY, not 1500 JPY: the currency
 * was most likely wrong, not the amounts.
 */
export async function changeWorkspaceCurrency(
  ctx: WorkspaceContext,
  input: { currency: string },
): Promise<Result<undefined, "invalid-currency" | "currency-locked">> {
  const { currency } = input;
  if (!isCurrency(currency)) return err("invalid-currency");

  return ctx.db.transaction(async (tx) => {
    // Recording a transaction key-share locks the workspace's row (its
    // foreign key) until it commits, which `for update` waits for, and then
    // waits for this. So a transaction being recorded either commits first,
    // and is seen below, or is recorded after the change.
    const [workspace] = await tx
      .select({ currency: workspaces.currency })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspaceId))
      .for("update");
    const [{ locked }] = await tx
      .select({ locked: hasTransactions(ctx.workspaceId) })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspaceId));
    if (locked) return err("currency-locked");
    await tx
      .update(workspaces)
      .set({ currency, updatedAt: new Date() })
      .where(eq(workspaces.id, ctx.workspaceId));
    // Amounts are kept in minor units, which the two may count differently.
    const shift =
      minorUnitDigits(currency) - minorUnitDigits(workspace.currency);
    if (shift !== 0) {
      const rescaled = (amount: AnyColumn) =>
        sql<number>`round(${amount} * power(10::numeric, ${shift}))`;
      await tx
        .update(workspaces)
        .set({ hourlyRate: rescaled(workspaces.hourlyRate) })
        .where(eq(workspaces.id, ctx.workspaceId));
      await tx
        .update(offers)
        .set({
          listedPrice: rescaled(offers.listedPrice),
          hourlyRate: rescaled(offers.hourlyRate),
        })
        .where(eq(offers.workspaceId, ctx.workspaceId));
      await tx
        .update(projects)
        .set({ agreedPrice: rescaled(projects.agreedPrice) })
        .where(eq(projects.workspaceId, ctx.workspaceId));
    }
    return ok();
  });
}
