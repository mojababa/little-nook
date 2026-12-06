import { and, eq, inArray, sql } from "drizzle-orm";

import {
  projectMaterials,
  projects,
  transactions,
  variants,
} from "@/db/schema";

import { reservingStatuses } from "@/lib/projects";
import { quantityDigits } from "@/lib/units";
import type { WorkspaceScope } from "@/server/context";

export type Stock = {
  /** The sum of the variant's stock changes, in its item's unit. */
  onHand: number;
  /**
   * What projects in a reserving status (`reservingStatuses`) have
   * reserved of it: the sum of their materials' planned quantities.
   */
  reserved: number;
  /** On hand less Reserved: free to use. Below 0 when over-reserved. */
  available: number;
  /**
   * What one unit cost on average, in minor units of the workspace currency
   * (may have a fraction): all purchases' total price over their total
   * quantity. Null before the first purchase.
   */
  averageUnitCost: number | null;
};

const noStock: Stock = {
  onHand: 0,
  reserved: 0,
  available: 0,
  averageUnitCost: null,
};

const isPurchase = sql`${transactions.type} = 'purchase'`;

/** All purchases' total price over their total quantity, per group. */
const averageCost = sql<string | null>`
  sum(${transactions.amount}) filter (where ${isPurchase})
  / nullif(sum(${transactions.quantity}) filter (where ${isPurchase}), 0)`;

/**
 * Looks up the stock of `variantIds`, derived from their transactions and
 * the reservations of the workspace's projects: what `stock(variantId)`
 * returns for each of them.
 */
export async function stockOf(
  ctx: WorkspaceScope,
  variantIds: string[],
): Promise<(variantId: string) => Stock> {
  if (!variantIds.length) return () => noStock;
  const [ledger, reservations] = await Promise.all([
    ctx.db
      .select({
        variantId: transactions.variantId,
        onHand: sql<string>`sum(${transactions.quantity})`,
        averageUnitCost: averageCost,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspaceId, ctx.workspaceId),
          inArray(transactions.variantId, variantIds),
        ),
      )
      .groupBy(transactions.variantId),
    reservedOf(ctx, variantIds),
  ]);
  const byVariant = new Map(
    ledger.map((row) => [
      row.variantId,
      {
        onHand: Number(row.onHand),
        averageUnitCost:
          row.averageUnitCost === null ? null : Number(row.averageUnitCost),
      },
    ]),
  );
  return (variantId) => {
    const { onHand, averageUnitCost } = byVariant.get(variantId) ?? noStock;
    const reserved = reservations.get(variantId) ?? 0;
    // Exact to the counted decimals, so 0.3 - 0.1 isn't 0.19999….
    const scale = 10 ** quantityDigits;
    const available = Math.round((onHand - reserved) * scale) / scale;
    return { onHand, reserved, available, averageUnitCost };
  };
}

/**
 * What one unit of each of `itemIds` cost on average, across all its
 * variants' purchases, as `Stock.averageUnitCost` is for one variant: the
 * typical cost of the item, whichever variant is used. Items not bought
 * yet are left out.
 */
export async function averageCostOfItems(
  ctx: WorkspaceScope,
  itemIds: string[],
): Promise<Map<string, number>> {
  if (!itemIds.length) return new Map();
  const rows = await ctx.db
    .select({ itemId: variants.itemId, averageUnitCost: averageCost })
    .from(transactions)
    .innerJoin(variants, eq(variants.id, transactions.variantId))
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        inArray(variants.itemId, itemIds),
      ),
    )
    .groupBy(variants.itemId);
  return new Map(
    rows
      .filter((row) => row.averageUnitCost !== null)
      .map((row) => [row.itemId, Number(row.averageUnitCost)]),
  );
}

/**
 * The condition picking the projects whose materials reserve: those in a
 * reserving status. Needs `projects` joined.
 */
export function isReserving() {
  return inArray(projects.status, [...reservingStatuses]);
}

/** What the workspace's projects reserve of `variantIds`, by variant. */
async function reservedOf(
  ctx: WorkspaceScope,
  variantIds: string[],
): Promise<Map<string, number>> {
  const rows = await ctx.db
    .select({
      variantId: projectMaterials.variantId,
      reserved: sql<string>`sum(${projectMaterials.quantity})`,
    })
    .from(projectMaterials)
    .innerJoin(projects, eq(projects.id, projectMaterials.projectId))
    .where(
      and(
        eq(projectMaterials.workspaceId, ctx.workspaceId),
        inArray(projectMaterials.variantId, variantIds),
        isReserving(),
      ),
    )
    .groupBy(projectMaterials.variantId);
  return new Map(rows.map((row) => [row.variantId!, Number(row.reserved)]));
}
