import { and, asc, eq, isNotNull } from "drizzle-orm";

import { items, projectMaterials, transactions, variants } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { fromDecimal, maxQuantity, parseQuantity } from "@/lib/typed-numbers";
import { quantityDigits } from "@/lib/units";
import type { WorkspaceScope } from "@/server/context";
import { stockOf } from "@/server/ledger/stock";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

import type { Supply } from "./materials";

// What a finished project used: its materials' actual quantities, recorded
// as Consumption transactions when it moves to Done. Each lowers On hand
// and freezes the variant's average unit cost at that moment, so restocking
// later doesn't change what the project cost. Reopening the project deletes
// them again, and its materials reserve as before (docs/adr/0002).

/** A material to confirm the use of when finishing a project. */
export type FinishMaterial = {
  /** The project material's id. */
  id: string;
  /** The slot's label; empty for an extra. */
  label: string;
  supply: Supply;
  /** What it reserves, in the supply's unit: what was planned. */
  reserved: number;
};

/**
 * The materials of the project `projectId` to confirm the use of when it
 * is finished: those with a variant, in order. A slot left unmapped
 * reserves nothing and has nothing to consume.
 */
export async function finishMaterials(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<FinishMaterial[]> {
  const rows = await ctx.db
    .select({
      id: projectMaterials.id,
      label: projectMaterials.label,
      quantity: projectMaterials.quantity,
      supply: {
        id: variants.id,
        name: variants.name,
        itemName: items.name,
        unit: items.unit,
      },
    })
    .from(projectMaterials)
    .innerJoin(variants, eq(variants.id, projectMaterials.variantId))
    .innerJoin(items, eq(items.id, variants.itemId))
    .where(
      and(
        eq(projectMaterials.projectId, projectId),
        eq(projectMaterials.workspaceId, ctx.workspaceId),
        isNotNull(projectMaterials.quantity),
      ),
    )
    .orderBy(asc(projectMaterials.position));
  return rows.map(({ quantity, ...material }) => ({
    ...material,
    reserved: Number(quantity),
  }));
}

/** How much of one material was actually used, as typed. */
export type UsedInput = {
  materialId: string;
  /** In its supply's unit; 0 when none of it was used. */
  quantity: string;
};

/**
 * The refusal of a quantity used as typed, keyed `used.<material id>`:
 * each wrong one is refused at once.
 */
export type ConsumptionInputError = "invalid-used-quantity";

/** Refusal of what was used as a whole: it no longer fits the project. */
export type ConsumptionError = "materials-changed";

/** How much of each material was used, as stored, by material id. */
export type UsedQuantities = Map<string, string>;

/**
 * `used` checked, each quantity 0 or more: every wrong one is refused at
 * once. A material named twice means the materials changed since the user
 * was asked.
 */
export function parseUsed(
  used: UsedInput[],
  typedIn?: Locale,
): Result<UsedQuantities, ConsumptionError, ConsumptionInputError> {
  const fieldErrors: FieldErrors<ConsumptionInputError> = {};
  const quantities: UsedQuantities = new Map();
  const named = new Set<string>();
  let namedTwice = false;
  for (const { materialId, quantity: typed } of used) {
    if (named.has(materialId)) namedTwice = true;
    named.add(materialId);
    const quantity = parseQuantity(typed, typedIn);
    if (
      quantity === undefined ||
      Number(quantity) < 0 ||
      Number(quantity) >= maxQuantity
    ) {
      fieldErrors[`used.${materialId}`] = "invalid-used-quantity";
    } else {
      quantities.set(materialId, quantity);
    }
  }
  const refused = refuseFields(
    fieldErrors,
    namedTwice ? "materials-changed" : undefined,
  );
  return refused ?? ok(quantities);
}

/**
 * Records what the project `projectId` used of `materials`, as
 * `quantities` says (checked by `parseUsed`): one Consumption per material
 * used, at its variant's average unit cost now, dated `date`. `quantities`
 * names each of `materials`; when it doesn't, they changed since the user
 * was asked. Returns the variants whose stock changed, a variant once per
 * material.
 */
export async function recordConsumption(
  ctx: WorkspaceScope,
  {
    projectId,
    materials,
    quantities,
    date,
  }: {
    projectId: string;
    materials: FinishMaterial[];
    quantities: UsedQuantities;
    date: string;
  },
): Promise<Result<string[], ConsumptionError>> {
  if (
    quantities.size !== materials.length ||
    materials.some((material) => !quantities.has(material.id))
  ) {
    return err("materials-changed");
  }

  const consumed = materials.filter(
    (material) => Number(quantities.get(material.id)) > 0,
  );
  const stock = await stockOf(
    ctx,
    consumed.map((material) => material.supply.id),
  );
  if (consumed.length) {
    await ctx.db.insert(transactions).values(
      consumed.map((material) => {
        const quantity = quantities.get(material.id)!;
        // Without a purchase, the stock cost nothing to come by.
        const unitCost = stock(material.supply.id).averageUnitCost ?? 0;
        return {
          workspaceId: ctx.workspaceId,
          type: "consumption" as const,
          variantId: material.supply.id,
          projectId,
          quantity: `-${quantity}`,
          unitCost: unitCost.toFixed(6),
          amount: Math.round(unitCost * Number(quantity)),
          date,
        };
      }),
    );
  }
  return ok(consumed.map((material) => material.supply.id));
}

/**
 * Deletes the Consumption transactions of the project `projectId`, so what
 * it used is back on hand. Returns the variants whose stock changed, a
 * variant once per transaction.
 */
export async function deleteConsumption(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<string[]> {
  const deleted = await ctx.db
    .delete(transactions)
    .where(consumptionOf(ctx, projectId))
    .returning({ variantId: transactions.variantId });
  return deleted.map((row) => row.variantId!);
}

/** The condition picking the Consumption transactions of `projectId`. */
function consumptionOf(ctx: WorkspaceScope, projectId: string) {
  return and(
    eq(transactions.workspaceId, ctx.workspaceId),
    eq(transactions.projectId, projectId),
    eq(transactions.type, "consumption"),
  )!;
}

/** What a finished project used of one variant. */
export type ConsumedSupply = Supply & {
  /** In the supply's unit, above 0. */
  quantity: number;
  /**
   * Its average unit cost when the project was finished, in minor units of
   * the workspace currency (may have a fraction).
   */
  unitCost: number;
  /** What it cost, in minor units. */
  cost: number;
};

/** What a project used and what that cost: its actual material cost. */
export type ProjectConsumption = {
  /** By item and variant name. */
  supplies: ConsumedSupply[];
  /** The actual material cost, in minor units of the workspace currency. */
  total: number;
};

/**
 * What the project `projectId` used, from its Consumption transactions:
 * none unless it is finished.
 */
export async function getProjectConsumption(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<ProjectConsumption> {
  const rows = await ctx.db
    .select({
      id: variants.id,
      name: variants.name,
      itemName: items.name,
      unit: items.unit,
      quantity: transactions.quantity,
      unitCost: transactions.unitCost,
      cost: transactions.amount,
    })
    .from(transactions)
    .innerJoin(variants, eq(variants.id, transactions.variantId))
    .innerJoin(items, eq(items.id, variants.itemId))
    .where(consumptionOf(ctx, projectId))
    .orderBy(
      asc(items.name),
      asc(variants.name),
      asc(transactions.createdAt),
      asc(transactions.id),
    );
  // One entry per variant: two materials may have used the same one, at
  // the same frozen unit cost.
  const byVariant = new Map<string, ConsumedSupply>();
  for (const { quantity, unitCost, cost, ...supply } of rows) {
    const entry = byVariant.get(supply.id);
    if (entry) {
      // Exact to the counted decimals, so 0.1 + 0.2 isn't 0.30000….
      const scale = 10 ** quantityDigits;
      entry.quantity =
        Math.round((entry.quantity - fromDecimal(quantity)!) * scale) / scale;
      entry.cost += cost!;
    } else {
      byVariant.set(supply.id, {
        ...supply,
        quantity: -fromDecimal(quantity)!,
        unitCost: fromDecimal(unitCost)!,
        cost: cost!,
      });
    }
  }
  const supplies = [...byVariant.values()];
  return {
    supplies,
    total: supplies.reduce((sum, supply) => sum + supply.cost, 0),
  };
}
