import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import {
  items,
  offers,
  patternMaterialSlots,
  patterns,
  projects,
  variants,
  workSessions,
  workspaces,
} from "@/db/schema";
import { plannedQuantity } from "@/lib/materials";
import {
  priceOffer,
  roundHours,
  type EstimatedHours,
  type Pricing,
  type PricingInputs,
} from "@/lib/pricing";
import { finishedStatuses } from "@/lib/projects";
import { fromDecimal } from "@/lib/typed-numbers";
import type { ItemUnit } from "@/lib/units";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { averageCostOfItems, stockOf } from "@/server/ledger/stock";

// An offer's price estimate: what its pattern's materials cost at today's
// average costs, how long a piece takes, and the price the workspace's
// markup and hourly rate (or the offer's own) suggest for it. The formula
// itself is in `src/lib/pricing.ts`, which the offer form shares.

/** Why a material slot has no cost in the estimate. */
export type UnpricedReason =
  /** It suggests no item, so there is nothing to price it by. */
  | "no-suggestion"
  /** Its quantity's unit doesn't convert to the item's. */
  | "units-differ"
  /** What it is priced by was never bought. */
  | "never-bought";

/** One of the pattern's material slots, priced. */
export type MaterialCost = {
  /** The slot's id. */
  id: string;
  /** e.g. Color A – main. */
  label: string;
  /**
   * What it is priced by: its suggested variant, or its suggested item's
   * typical cost across its variants (`variant` null).
   */
  pricedBy: { item: string; variant: string | null } | null;
  /**
   * The suggested variant, when it was never bought and its item's typical
   * cost stands in for it.
   */
  unboughtVariant: string | null;
  /** What it takes, in the item's unit; null without an item to count it in. */
  quantity: number | null;
  unit: ItemUnit | null;
  /**
   * In whole minor units, so the slots add up to the material cost; null
   * when it can't be priced.
   */
  cost: number | null;
  /** Why there is no cost, if there isn't. */
  unpriced: UnpricedReason | null;
};

/** An offer's price estimate, as its page shows it. */
export type OfferPricing = Pricing & {
  /** Its pattern's slots, in order; none without a pattern. */
  materials: MaterialCost[];
  /** What the offer form needs to work the price out again as it's edited. */
  inputs: PricingInputs;
};

/** The workspace's offer `id`'s price estimate, or undefined without it. */
export async function getOfferPricing(
  ctx: WorkspaceContext,
  id: string,
): Promise<OfferPricing | undefined> {
  if (!isId(id)) return undefined;
  const [found] = await ctx.db
    .select({
      patternId: offers.patternId,
      offerRate: offers.hourlyRate,
      offerHours: offers.estimatedHours,
      patternHours: patterns.estimatedHours,
      workspaceRate: workspaces.hourlyRate,
      materialsMarkup: workspaces.materialsMarkup,
    })
    .from(offers)
    .innerJoin(workspaces, eq(workspaces.id, offers.workspaceId))
    .leftJoin(patterns, eq(patterns.id, offers.patternId))
    .where(and(eq(offers.id, id), eq(offers.workspaceId, ctx.workspaceId)));
  if (!found) return undefined;

  const [materials, estimatedHours] = await Promise.all([
    found.patternId ? materialCosts(ctx, found.patternId) : [],
    found.patternId
      ? hoursEstimate(ctx, found.patternId, fromDecimal(found.patternHours))
      : null,
  ]);
  const inputs: PricingInputs = {
    materialCost: materials.reduce((total, { cost }) => total + (cost ?? 0), 0),
    materialsMarkup: Number(found.materialsMarkup),
    estimatedHours,
    workspaceRate: found.workspaceRate,
    offerHours: fromDecimal(found.offerHours),
    offerRate: found.offerRate,
  };
  return { ...priceOffer(inputs), materials, inputs };
}

/**
 * What the pattern's slots cost: each slot's quantity, in its suggested
 * item's unit, at the average cost of its suggested variant, or of the
 * item across its variants when it suggests none or that one was never
 * bought.
 */
async function materialCosts(
  ctx: WorkspaceContext,
  patternId: string,
): Promise<MaterialCost[]> {
  const slots = await ctx.db
    .select({
      id: patternMaterialSlots.id,
      label: patternMaterialSlots.label,
      quantity: patternMaterialSlots.quantity,
      unit: patternMaterialSlots.unit,
      item: {
        id: items.id,
        name: items.name,
        unit: items.unit,
        gramsPerSkein: items.gramsPerSkein,
        metersPerSkein: items.metersPerSkein,
      },
      variant: { id: variants.id, name: variants.name },
    })
    .from(patternMaterialSlots)
    .leftJoin(items, eq(items.id, patternMaterialSlots.suggestedItemId))
    .leftJoin(
      variants,
      eq(variants.id, patternMaterialSlots.suggestedVariantId),
    )
    .where(
      and(
        eq(patternMaterialSlots.patternId, patternId),
        eq(patternMaterialSlots.workspaceId, ctx.workspaceId),
      ),
    )
    .orderBy(asc(patternMaterialSlots.position));

  const variantIds = slots.flatMap(({ variant }) =>
    variant ? [variant.id] : [],
  );
  const itemIds = slots.flatMap(({ item }) => (item ? [item.id] : []));
  const [stock, itemCosts] = await Promise.all([
    stockOf(ctx, variantIds),
    averageCostOfItems(ctx, itemIds),
  ]);

  return slots.map((slot): MaterialCost => {
    const base = {
      id: slot.id,
      label: slot.label,
      pricedBy: slot.item && {
        item: slot.item.name,
        variant: slot.variant?.name ?? null,
      },
      unboughtVariant: null,
      unit: slot.item?.unit ?? null,
    };
    const unpriced = (reason: UnpricedReason, quantity: number | null) => ({
      ...base,
      quantity,
      cost: null,
      unpriced: reason,
    });
    if (!slot.item) return unpriced("no-suggestion", null);
    const quantity = plannedQuantity(
      { quantity: Number(slot.quantity), unit: slot.unit },
      {
        unit: slot.item.unit,
        gramsPerSkein: fromDecimal(slot.item.gramsPerSkein),
        metersPerSkein: fromDecimal(slot.item.metersPerSkein),
      },
    );
    if (quantity === null) return unpriced("units-differ", null);
    const variantCost = slot.variant
      ? stock(slot.variant.id).averageUnitCost
      : null;
    if (variantCost !== null) {
      const cost = Math.round(quantity * variantCost);
      return { ...base, quantity, cost, unpriced: null };
    }
    const itemCost = itemCosts.get(slot.item.id);
    if (itemCost === undefined) return unpriced("never-bought", quantity);
    // Its item's typical cost, for no variant or one never bought.
    return {
      ...base,
      pricedBy: { item: slot.item.name, variant: null },
      unboughtVariant: slot.variant?.name ?? null,
      quantity,
      cost: Math.round(quantity * itemCost),
      unpriced: null,
    };
  });
}

/**
 * How long a piece from the pattern takes: the average time worked on its
 * finished (Done or Sold) projects that were timed, or else the pattern's
 * own estimate. Null when there is neither.
 */
async function hoursEstimate(
  ctx: WorkspaceContext,
  patternId: string,
  patternHours: number | null,
): Promise<EstimatedHours | null> {
  const timed = await ctx.db
    .select({
      seconds: sql<string>`sum(extract(epoch from ${workSessions.endedAt} - ${workSessions.startedAt}))`,
    })
    .from(projects)
    .innerJoin(workSessions, eq(workSessions.projectId, projects.id))
    .where(
      and(
        eq(projects.workspaceId, ctx.workspaceId),
        eq(projects.patternId, patternId),
        inArray(projects.status, [...finishedStatuses]),
        // A timer left running counts only once it is stopped.
        isNotNull(workSessions.endedAt),
      ),
    )
    .groupBy(projects.id)
    .having(
      sql`sum(extract(epoch from ${workSessions.endedAt} - ${workSessions.startedAt})) > 0`,
    );
  if (timed.length) {
    const totalSeconds = timed.reduce(
      (sum, row) => sum + Number(row.seconds),
      0,
    );
    return {
      hours: roundHours(totalSeconds / timed.length / 3600),
      source: "projects",
      projects: timed.length,
    };
  }
  return patternHours === null
    ? null
    : { hours: patternHours, source: "pattern", projects: 0 };
}
