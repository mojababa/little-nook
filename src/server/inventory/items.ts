import { and, asc, eq } from "drizzle-orm";

import { categories, items, variants } from "@/db/schema";
import { fromDecimal } from "@/lib/typed-numbers";
import { isItemUnit, type ItemUnit } from "@/lib/units";
import type { WorkspaceContext } from "@/server/context";
import { refreshLowStock } from "@/server/notifications/notifications";
import { stockOf, type Stock } from "@/server/ledger/stock";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

import { getCategory, type Category } from "./categories";
import { deleteUnlessInHistory } from "@/server/history";
import { lowStockOf, type LowStock, type Thresholds } from "./low-stock";
import { isId, normalizeFieldValues, parseDecimal } from "./values";

export type Variant = {
  id: string;
  /** Empty for the default variant of an item without variations. */
  name: string;
  /** By field id; blank values are left out. */
  fieldValues: Record<string, string>;
  archived: boolean;
} & Stock &
  LowStock;

export type Item = {
  id: string;
  name: string;
  unit: ItemUnit;
  gramsPerSkein: number | null;
  metersPerSkein: number | null;
  archived: boolean;
  category: Category;
  /** Oldest first: an item without variations has just its default one. */
  variants: Variant[];
};

type ItemDetails = {
  name: string;
  unit: string;
  /** Kept only for items counted in skeins; blank for none. */
  gramsPerSkein?: string;
  metersPerSkein?: string;
};

/** Refusals of the inputs an item's details are typed into. */
type ItemInputError = "name-required" | "invalid-skein-size";

/**
 * The item's details as stored, or, with the field errors of every wrong
 * input, undefined. A unit that isn't one (only a hand-made form sends
 * one) is refused for the whole form.
 */
function validateItemDetails(input: ItemDetails): {
  details?: {
    name: string;
    unit: ItemUnit;
    gramsPerSkein: string | null;
    metersPerSkein: string | null;
  };
  fieldErrors: FieldErrors<ItemInputError>;
  error?: "invalid-unit";
} {
  const fieldErrors: FieldErrors<ItemInputError> = {};
  const name = input.name.trim();
  if (!name) fieldErrors.name = "name-required";
  if (!isItemUnit(input.unit)) return { fieldErrors, error: "invalid-unit" };
  const unit = input.unit;
  const gramsPerSkein = skeinSize(unit, input.gramsPerSkein);
  if (gramsPerSkein === false) fieldErrors.gramsPerSkein = "invalid-skein-size";
  const metersPerSkein = skeinSize(unit, input.metersPerSkein);
  if (metersPerSkein === false) {
    fieldErrors.metersPerSkein = "invalid-skein-size";
  }
  if (!name || gramsPerSkein === false || metersPerSkein === false) {
    return { fieldErrors };
  }
  return {
    details: { name, unit, gramsPerSkein, metersPerSkein },
    fieldErrors,
  };
}

/** The stored size, null for none, or false when `input` isn't a valid one. */
function skeinSize(unit: ItemUnit, input = ""): string | null | false {
  if (unit !== "skein" || !input.trim()) return null;
  const size = parseDecimal(input);
  if (size === undefined || size <= 0 || size >= 1e8) return false;
  return String(size);
}

/**
 * Adds an item to a category, with the default variant every item starts
 * with holding `fieldValues`. Items without variations keep just that one.
 */
export async function createItem(
  ctx: WorkspaceContext,
  input: ItemDetails & {
    categoryId: string;
    fieldValues?: Record<string, string>;
  },
): Promise<
  Result<
    { id: string; variantId: string },
    "invalid-unit" | "category-not-found" | "category-archived",
    ItemInputError | "invalid-number"
  >
> {
  const { details, ...detailsRefused } = validateItemDetails(input);
  const category = isId(input.categoryId)
    ? await getCategory(ctx, input.categoryId)
    : undefined;
  const categoryError = !category
    ? "category-not-found"
    : category.archived
      ? "category-archived"
      : undefined;
  const fieldValues = normalizeFieldValues(
    category?.fields ?? [],
    input.fieldValues,
  );
  const refused = refuseFields(
    { ...detailsRefused.fieldErrors, ...fieldValues.fieldErrors },
    detailsRefused.error ?? categoryError,
  );
  if (refused) return refused;

  const created = await ctx.db.transaction(async (tx) => {
    const [item] = await tx
      .insert(items)
      .values({
        workspaceId: ctx.workspaceId,
        categoryId: category!.id,
        ...details!,
      })
      .returning({ id: items.id });
    const [variant] = await tx
      .insert(variants)
      .values({
        workspaceId: ctx.workspaceId,
        itemId: item.id,
        fieldValues: fieldValues.normalized,
      })
      .returning({ id: variants.id });
    return { id: item.id, variantId: variant.id };
  });
  // It starts out of stock, which may already be low.
  await refreshLowStock(ctx, [created.variantId]);
  return ok(created);
}

/** Changes an item's name, unit and skein size. Its category stays. */
export async function updateItem(
  ctx: WorkspaceContext,
  input: ItemDetails & { id: string },
): Promise<Result<undefined, "invalid-unit" | "not-found", ItemInputError>> {
  const { details, fieldErrors, error } = validateItemDetails(input);
  const refused = refuseFields(
    fieldErrors,
    error ?? (isId(input.id) ? undefined : "not-found"),
  );
  if (refused) return refused;

  const [updated] = await ctx.db
    .update(items)
    .set(details!)
    .where(and(eq(items.id, input.id), eq(items.workspaceId, ctx.workspaceId)))
    .returning({ id: items.id });
  return updated ? ok() : err("not-found");
}

/** One of the workspace's items with its category and all its variants. */
export async function getItem(
  ctx: WorkspaceContext,
  id: string,
): Promise<Item | undefined> {
  if (!isId(id)) return undefined;
  const [row] = await ctx.db
    .select({
      id: items.id,
      name: items.name,
      unit: items.unit,
      gramsPerSkein: items.gramsPerSkein,
      metersPerSkein: items.metersPerSkein,
      archivedAt: items.archivedAt,
      categoryId: items.categoryId,
    })
    .from(items)
    .innerJoin(categories, eq(categories.id, items.categoryId))
    .where(and(eq(items.id, id), eq(items.workspaceId, ctx.workspaceId)));
  if (!row) return undefined;

  const [category, variantRows] = await Promise.all([
    getCategory(ctx, row.categoryId),
    ctx.db
      .select({
        id: variants.id,
        name: variants.name,
        fieldValues: variants.fieldValues,
        lowStockThreshold: variants.lowStockThreshold,
        archivedAt: variants.archivedAt,
      })
      .from(variants)
      .where(
        and(
          eq(variants.workspaceId, ctx.workspaceId),
          eq(variants.itemId, row.id),
        ),
      )
      .orderBy(asc(variants.createdAt), asc(variants.id)),
  ]);
  const stock = await stockOf(
    ctx,
    variantRows.map((variant) => variant.id),
  );
  return {
    id: row.id,
    name: row.name,
    unit: row.unit,
    gramsPerSkein: fromDecimal(row.gramsPerSkein),
    metersPerSkein: fromDecimal(row.metersPerSkein),
    archived: row.archivedAt !== null,
    category: category!,
    variants: variantRows.map(({ archivedAt, lowStockThreshold, ...variant }) =>
      variantWithStock(
        { ...variant, archived: archivedAt !== null },
        stock(variant.id),
        {
          own: fromDecimal(lowStockThreshold),
          categoryDefault: category!.defaultLowStockThreshold,
        },
      ),
    ),
  };
}

/**
 * Whether the variant takes new stock: neither it, its item nor its category
 * is archived. Recording a transaction checks the same.
 */
export function takesNewStock(item: Item, variant: Variant): boolean {
  return !variant.archived && !item.archived && !item.category.archived;
}

/** A variant as read, with its stock and whether it runs low. */
export function variantWithStock(
  variant: Pick<Variant, "id" | "name" | "fieldValues" | "archived">,
  stock: Stock,
  thresholds: Thresholds,
): Variant {
  return { ...variant, ...stock, ...lowStockOf(stock.available, thresholds) };
}

/**
 * Hides the item with its variants, keeping them for history. Archived items
 * take no new variants.
 */
export function archiveItem(ctx: WorkspaceContext, id: string) {
  return setItemArchived(ctx, id, new Date());
}

/** Brings an archived item back. */
export function restoreItem(ctx: WorkspaceContext, id: string) {
  return setItemArchived(ctx, id, null);
}

async function setItemArchived(
  ctx: WorkspaceContext,
  id: string,
  archivedAt: Date | null,
): Promise<Result<undefined, "not-found">> {
  if (!isId(id)) return err("not-found");
  const [updated] = await ctx.db
    .update(items)
    .set({ archivedAt })
    .where(and(eq(items.id, id), eq(items.workspaceId, ctx.workspaceId)))
    .returning({ id: items.id });
  return updated ? ok() : err("not-found");
}

/**
 * Deletes the item with its variants. Refused when history refers to any of
 * them: archive it instead.
 */
export function deleteItem(ctx: WorkspaceContext, id: string) {
  return deleteUnlessInHistory(
    async (): Promise<Result<undefined, "not-found">> => {
      if (!isId(id)) return err("not-found");
      const [deleted] = await ctx.db
        .delete(items)
        .where(and(eq(items.id, id), eq(items.workspaceId, ctx.workspaceId)))
        .returning({ id: items.id });
      return deleted ? ok() : err("not-found");
    },
  );
}
