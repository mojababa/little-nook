import { and, eq } from "drizzle-orm";

import { offers, projects, transactions } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { minorUnitDigits } from "@/lib/currencies";
import { parseMoney } from "@/lib/typed-numbers";
import { getWorkspace } from "@/server/accounts/workspaces";
import type { WorkspaceContext, WorkspaceScope } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { ok, refuseFields, type Result } from "@/server/result";

// Selling a finished project: moving it from Done to Sold records a Sale
// transaction, the money received, linked to the project and the offer it
// was a piece of (so it leaves that offer's finished stock). Moving it back
// to Done deletes the sale again.

/** What the user is asked when selling a project, filled in to start with. */
export type SaleTerms = {
  /**
   * In minor units of the workspace currency: the price agreed with the
   * client, else its offer's listed price; null when there is neither.
   */
  price: number | null;
  /** The project's client; empty when it has none. */
  buyer: string;
  /** The offer it is a piece of, if any. */
  offer: { id: string; name: string } | null;
};

/** The project `projectId`'s sale terms to ask about; it has to exist. */
export async function saleTerms(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<SaleTerms> {
  const [found] = await ctx.db
    .select({
      agreedPrice: projects.agreedPrice,
      clientName: projects.clientName,
      offer: { id: offers.id, name: offers.name },
      listedPrice: offers.listedPrice,
    })
    .from(projects)
    .leftJoin(offers, eq(offers.id, projects.offerId))
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.workspaceId, ctx.workspaceId),
      ),
    );
  return {
    price: found.agreedPrice ?? found.listedPrice,
    buyer: found.clientName,
    offer: found.offer,
  };
}

/** A sale as the user confirms it. */
export type SaleInput = {
  /** In the workspace currency. */
  price: string;
  /** Blank for none. */
  buyer: string;
};

export type ValidSale = { amount: number; buyer: string | null };

/** The refusal of a sale's price as typed, keyed `price`. */
export type SaleInputError = "invalid-sale-price";

/** `input` checked: the price is required, and may be 0. */
export async function validateSale(
  ctx: WorkspaceContext,
  input: SaleInput,
  typedIn?: Locale,
): Promise<Result<ValidSale, never, SaleInputError>> {
  const { currency } = await getWorkspace(ctx);
  const amount = input.price.trim()
    ? parseMoney(input.price, minorUnitDigits(currency), typedIn)
    : undefined;
  if (amount === undefined) {
    return refuseFields<SaleInputError>({ price: "invalid-sale-price" })!;
  }
  return ok({ amount, buyer: input.buyer.trim() || null });
}

/**
 * Records the sale of the project `projectId`, a piece of the offer
 * `offerId` (null for none), on `date`.
 */
export async function recordSale(
  ctx: WorkspaceScope,
  {
    projectId,
    offerId,
    sale,
    date,
  }: {
    projectId: string;
    offerId: string | null;
    sale: ValidSale;
    date: string;
  },
): Promise<void> {
  await ctx.db.insert(transactions).values({
    workspaceId: ctx.workspaceId,
    type: "sale",
    projectId,
    offerId,
    amount: sale.amount,
    buyer: sale.buyer,
    date,
  });
}

/** A sold project's sale, as its page shows it. */
export type ProjectSale = {
  /** In minor units of the workspace currency. */
  amount: number;
  /** As `YYYY-MM-DD`. */
  date: string;
  buyer: string | null;
  /** The offer it was sold as a piece of, if any. */
  offer: { id: string; name: string } | null;
};

/** The sale of the project `projectId`: none unless it is sold. */
export async function getProjectSale(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<ProjectSale | undefined> {
  if (!isId(projectId)) return undefined;
  const [sale] = await ctx.db
    .select({
      amount: transactions.amount,
      date: transactions.date,
      buyer: transactions.buyer,
      offer: { id: offers.id, name: offers.name },
    })
    .from(transactions)
    .leftJoin(offers, eq(offers.id, transactions.offerId))
    .where(saleOf(ctx, projectId));
  return sale && { ...sale, amount: sale.amount! };
}

/** Deletes the sale of the project `projectId`, as moving it back does. */
export async function deleteSale(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<void> {
  await ctx.db.delete(transactions).where(saleOf(ctx, projectId));
}

/** The condition picking the Sale transaction of `projectId`. */
function saleOf(ctx: WorkspaceScope, projectId: string) {
  return and(
    eq(transactions.workspaceId, ctx.workspaceId),
    eq(transactions.projectId, projectId),
    eq(transactions.type, "sale"),
  )!;
}
