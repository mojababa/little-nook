import { and, count, eq, isNull, ne } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { items, variants } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import type { WorkspaceContext } from "@/server/context";
import { refreshLowStock } from "@/server/notifications/notifications";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

import { getCategory } from "./categories";
import { getItem, type Item, type Variant } from "./items";
import { deleteUnlessInHistory } from "@/server/history";
import { parseThreshold } from "./low-stock";
import { isId, normalizeFieldValues } from "./values";

/** A workspace context whose queries may run inside a transaction. */
type Scope = { db: Executor; workspaceId: string };

/** One of the workspace's items, with what its variants are checked against. */
async function findItem(ctx: WorkspaceContext, itemId: string) {
  if (!isId(itemId)) return undefined;
  const [item] = await ctx.db
    .select({
      id: items.id,
      categoryId: items.categoryId,
      archivedAt: items.archivedAt,
    })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.workspaceId, ctx.workspaceId)));
  if (!item) return undefined;
  const category = await getCategory(ctx, item.categoryId);
  return {
    ...item,
    fields: category!.fields,
    categoryArchived: category!.archived,
  };
}

/** Refusals of a variant's inputs: its name and its field values. */
type VariantFieldError = "name-required" | "invalid-number";

/**
 * Adds a variant to an item, e.g. another colour of a yarn. Added variants
 * need a name to tell them apart.
 */
export async function addVariant(
  ctx: WorkspaceContext,
  input: { itemId: string; name: string; fieldValues?: Record<string, string> },
): Promise<
  Result<
    { id: string },
    "item-not-found" | "item-archived" | "category-archived",
    VariantFieldError
  >
> {
  const name = input.name.trim();
  const item = await findItem(ctx, input.itemId);
  const fieldValues = normalizeFieldValues(
    item?.fields ?? [],
    input.fieldValues,
  );
  const fieldErrors: FieldErrors<VariantFieldError> = fieldValues.fieldErrors;
  if (!name) fieldErrors.name = "name-required";
  const refused = refuseFields(
    fieldErrors,
    !item
      ? "item-not-found"
      : item.archivedAt
        ? "item-archived"
        : item.categoryArchived
          ? "category-archived"
          : undefined,
  );
  if (refused) return refused;

  const [variant] = await ctx.db
    .insert(variants)
    .values({
      workspaceId: ctx.workspaceId,
      itemId: item!.id,
      name,
      fieldValues: fieldValues.normalized,
    })
    .returning({ id: variants.id });
  // It starts out of stock, which may already be low.
  await refreshLowStock(ctx, [variant.id]);
  return ok({ id: variant.id });
}

/**
 * Changes a variant's name and field values. The only variant of an item may
 * stay unnamed; once there are others, each needs a name.
 */
export async function updateVariant(
  ctx: WorkspaceContext,
  input: { id: string; name: string; fieldValues: Record<string, string> },
): Promise<Result<undefined, "not-found", VariantFieldError>> {
  const variant = await findVariant(ctx, input.id);
  if (!variant) return err("not-found");
  const item = await findItem(ctx, variant.itemId);
  const fieldValues = normalizeFieldValues(item!.fields, input.fieldValues);
  const fieldErrors: FieldErrors<VariantFieldError> = fieldValues.fieldErrors;
  const name = input.name.trim();
  if (!name && (await otherVariantCount(ctx, variant)) > 0) {
    fieldErrors.name = "name-required";
  }
  const refused = refuseFields(fieldErrors);
  if (refused) return refused;

  await ctx.db
    .update(variants)
    .set({ name, fieldValues: fieldValues.normalized })
    .where(theVariant(ctx, variant.id));
  return ok();
}

/**
 * Sets the variant's low-stock threshold, in its item's unit: blank to use
 * its category's default. Its low-stock alert follows.
 */
export async function setLowStockThreshold(
  ctx: WorkspaceContext,
  input: { id: string; threshold: string; typedIn?: Locale },
): Promise<Result<undefined, "not-found", "invalid-threshold">> {
  const threshold = parseThreshold(input.threshold, input.typedIn);
  if (!threshold.ok)
    return { ok: false, fieldErrors: { threshold: threshold.error } };
  if (!isId(input.id)) return err("not-found");
  const [updated] = await ctx.db
    .update(variants)
    .set({ lowStockThreshold: threshold.value })
    .where(theVariant(ctx, input.id))
    .returning({ id: variants.id });
  if (!updated) return err("not-found");
  await refreshLowStock(ctx, [updated.id]);
  return ok();
}

/** One of the workspace's variants with its stock, and its item. */
export async function getVariant(
  ctx: WorkspaceContext,
  id: string,
): Promise<{ item: Item; variant: Variant } | undefined> {
  const found = await findVariant(ctx, id);
  const item = found && (await getItem(ctx, found.itemId));
  const variant = item?.variants.find((each) => each.id === found!.id);
  return variant && { item: item!, variant };
}

/** The condition picking one of the workspace's variants. */
function theVariant(scope: Scope, id: string) {
  return and(eq(variants.id, id), eq(variants.workspaceId, scope.workspaceId));
}

async function findVariant(scope: Scope, id: string) {
  if (!isId(id)) return undefined;
  const [variant] = await scope.db
    .select({
      id: variants.id,
      itemId: variants.itemId,
      archivedAt: variants.archivedAt,
    })
    .from(variants)
    .where(theVariant(scope, id));
  return variant;
}

/** How many other variants the variant's item has (`active`: not archived). */
async function otherVariantCount(
  scope: Scope,
  variant: { id: string; itemId: string },
  { active = false } = {},
) {
  const [{ value }] = await scope.db
    .select({ value: count() })
    .from(variants)
    .where(
      and(
        eq(variants.workspaceId, scope.workspaceId),
        eq(variants.itemId, variant.itemId),
        ne(variants.id, variant.id),
        active ? isNull(variants.archivedAt) : undefined,
      ),
    );
  return value;
}

/**
 * Hides the variant, keeping it for history. An item keeps at least one
 * variant that isn't archived: archive the item instead.
 */
export async function archiveVariant(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found" | "last-variant">> {
  return ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    const variant = await lockVariantItem(scope, id);
    if (!variant) return err("not-found");
    if (!(await otherVariantCount(scope, variant, { active: true }))) {
      return err("last-variant");
    }
    await tx
      .update(variants)
      .set({ archivedAt: new Date() })
      .where(theVariant(scope, variant.id));
    return ok();
  });
}

/** Brings an archived variant back. */
export async function restoreVariant(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found">> {
  const variant = await findVariant(ctx, id);
  if (!variant) return err("not-found");
  await ctx.db
    .update(variants)
    .set({ archivedAt: null })
    .where(theVariant(ctx, variant.id));
  return ok();
}

/**
 * Deletes the variant. Refused when history refers to it (archive it
 * instead), and for an item's last variant that isn't archived (delete the
 * item instead).
 */
export function deleteVariant(ctx: WorkspaceContext, id: string) {
  return deleteUnlessInHistory(() =>
    ctx.db.transaction(
      async (tx): Promise<Result<undefined, "not-found" | "last-variant">> => {
        const scope = { db: tx, workspaceId: ctx.workspaceId };
        const variant = await lockVariantItem(scope, id);
        if (!variant) return err("not-found");
        // An archived variant can go: the item keeps its active ones.
        const active = !variant.archivedAt;
        if (!(await otherVariantCount(scope, variant, { active }))) {
          return err("last-variant");
        }
        await tx.delete(variants).where(theVariant(scope, variant.id));
        return ok();
      },
    ),
  );
}

/**
 * Finds the variant and locks its item, so checks on the item's variants
 * and the change that depends on them happen one at a time.
 */
async function lockVariantItem(scope: Scope, id: string) {
  const variant = await findVariant(scope, id);
  if (!variant) return undefined;
  await scope.db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        eq(items.id, variant.itemId),
        eq(items.workspaceId, scope.workspaceId),
      ),
    )
    .for("update");
  return variant;
}
