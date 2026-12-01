import { and, eq, inArray, sql } from "drizzle-orm";

import { transactions } from "@/db/schema";
import type { Executor } from "@/db/client";

export type Stock = {
  /** The sum of the variant's stock changes, in its item's unit. */
  onHand: number;
  /**
   * What one unit cost on average, in minor units of the workspace currency
   * (may have a fraction): all purchases' total price over their total
   * quantity. Null before the first purchase.
   */
  averageUnitCost: number | null;
};

const noStock: Stock = { onHand: 0, averageUnitCost: null };

const isPurchase = sql`${transactions.type} = 'purchase'`;

/**
 * Looks up the stock of `variantIds`, derived from their transactions: what
 * `stock(variantId)` returns for each of them.
 */
export async function stockOf(
  ctx: { db: Executor; workspaceId: string },
  variantIds: string[],
): Promise<(variantId: string) => Stock> {
  const rows = variantIds.length
    ? await ctx.db
        .select({
          variantId: transactions.variantId,
          onHand: sql<string>`sum(${transactions.quantity})`,
          averageUnitCost: sql<string | null>`
            sum(${transactions.amount}) filter (where ${isPurchase})
            / nullif(sum(${transactions.quantity}) filter (where ${isPurchase}), 0)`,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.workspaceId, ctx.workspaceId),
            inArray(transactions.variantId, variantIds),
          ),
        )
        .groupBy(transactions.variantId)
    : [];
  const byVariant = new Map(
    rows.map((row): [string | null, Stock] => [
      row.variantId,
      {
        onHand: Number(row.onHand),
        averageUnitCost:
          row.averageUnitCost === null ? null : Number(row.averageUnitCost),
      },
    ]),
  );
  return (variantId) => byVariant.get(variantId) ?? noStock;
}
