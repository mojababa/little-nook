import { and, asc, eq, isNull, ne, type SQL } from "drizzle-orm";

import type { Tx } from "@/db/client";
import { categories, items, patternMaterialSlots, variants } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { fromDecimal, parseQuantity } from "@/lib/typed-numbers";
import { isItemUnit, type ItemUnit } from "@/lib/units";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

import {
  clampedPosition,
  countAmong,
  moveWithin,
  shiftAfter,
} from "./ordering";
import { lockPattern } from "./pattern-lock";

// A pattern's material slots: what one piece takes, e.g. Color A – main,
// DK cotton, 100 g. A slot names a kind of supply (an inventory category)
// and may suggest an item or variant that fits; projects map each slot to
// the variant they actually use.

/** The workspace context of a transaction in progress. */
type TxContext = { db: Tx; workspaceId: string };

/** The workspace's slots of the pattern `patternId`. */
const slotsOf = (ctx: TxContext, patternId: string) =>
  and(
    eq(patternMaterialSlots.patternId, patternId),
    eq(patternMaterialSlots.workspaceId, ctx.workspaceId),
  )!;

/** The workspace's slot `id`. */
const slotWith = (ctx: TxContext, id: string) =>
  and(
    eq(patternMaterialSlots.id, id),
    eq(patternMaterialSlots.workspaceId, ctx.workspaceId),
  )!;

/** An inventory record a slot refers to, archived or not. */
type InventoryRef = { id: string; name: string; archived: boolean };

export type MaterialSlot = {
  id: string;
  /** e.g. Color A – main. */
  label: string;
  category: InventoryRef;
  /** e.g. DK cotton. */
  description: string;
  /** Above 0, in `unit`. */
  quantity: number;
  /**
   * As the pattern states it, which may differ from how the suggested item
   * is counted, e.g. 100 grams of a yarn counted in skeins.
   */
  unit: ItemUnit;
  suggestedItem: InventoryRef | null;
  /** Only with `suggestedItem`: one of its variations. */
  suggestedVariant: InventoryRef | null;
};

/** A slot's details as typed in its form. */
type SlotInput = {
  label: string;
  categoryId: string;
  description: string;
  quantity: string;
  unit: string;
  /** Blank for none. */
  suggestedItemId: string;
  /** Blank for none; needs a suggested item. */
  suggestedVariantId: string;
  /** The language the quantity was typed in. */
  typedIn?: Locale;
};

/** Refusals of the inputs a slot's details are typed or chosen in. */
export type SlotInputError =
  "label-required" | "category-required" | "invalid-quantity";

/** Refusals of a slot as a whole: about stale or hand-made choices. */
type SlotError = "invalid-unit" | "category-not-found" | "invalid-suggestion";

type ValidSlot = {
  label: string;
  categoryId: string;
  description: string;
  quantity: string;
  unit: ItemUnit;
  suggestedItemId: string | null;
  suggestedVariantId: string | null;
};

/**
 * `input` checked: every wrong input is refused at once. A unit that isn't
 * one, or a variant suggested without its item (only a hand-made form sends
 * either), is refused for the whole form. What the slot refers to in the
 * inventory is checked once its inputs pass (`checkReferences`).
 */
function validateSlot(
  input: SlotInput,
): Result<ValidSlot, "invalid-unit" | "invalid-suggestion", SlotInputError> {
  const fieldErrors: FieldErrors<SlotInputError> = {};
  const label = input.label.trim();
  if (!label) fieldErrors.label = "label-required";
  const categoryId = input.categoryId.trim();
  if (!categoryId) fieldErrors.categoryId = "category-required";
  const quantity = parseQuantity(input.quantity, input.typedIn);
  if (quantity === undefined || !(Number(quantity) > 0)) {
    fieldErrors.quantity = "invalid-quantity";
  }
  const unit = input.unit;
  const suggestedItemId = input.suggestedItemId.trim() || null;
  const suggestedVariantId = input.suggestedVariantId.trim() || null;
  const refused = refuseFields(
    fieldErrors,
    !isItemUnit(unit)
      ? "invalid-unit"
      : suggestedVariantId && !suggestedItemId
        ? "invalid-suggestion"
        : undefined,
  );
  if (refused) return refused;
  return ok({
    label,
    categoryId,
    description: input.description.trim(),
    quantity: quantity!,
    unit: unit as ItemUnit,
    suggestedItemId,
    suggestedVariantId,
  });
}

/** What a slot refers to in the inventory. */
type SlotReferences = Pick<
  ValidSlot,
  "categoryId" | "suggestedItemId" | "suggestedVariantId"
>;

/**
 * Whether the slot's category is the workspace's, its suggested item one
 * of that category's and its suggested variant a variation of that item.
 * Archived ones take no new slots, as the forms offer only those in use,
 * but a slot keeps those it refers to already (`current`).
 */
async function checkReferences(
  ctx: TxContext,
  slot: SlotReferences,
  current?: SlotReferences,
): Promise<Result<undefined, "category-not-found" | "invalid-suggestion">> {
  /** Whether `table` has the workspace's `id`, usable and meeting `fits`. */
  async function usable(
    table: typeof categories | typeof items | typeof variants,
    id: string,
    kept: string | null | undefined,
    fits?: SQL,
  ) {
    if (!isId(id)) return false;
    const found = await ctx.db
      .select({ id: table.id })
      .from(table)
      .where(
        and(
          eq(table.id, id),
          eq(table.workspaceId, ctx.workspaceId),
          id === kept ? undefined : isNull(table.archivedAt),
          fits,
        ),
      );
    return found.length > 0;
  }

  if (!(await usable(categories, slot.categoryId, current?.categoryId))) {
    return err("category-not-found");
  }
  const itemFits =
    !slot.suggestedItemId ||
    (await usable(
      items,
      slot.suggestedItemId,
      current?.suggestedItemId,
      eq(items.categoryId, slot.categoryId),
    ));
  const variantFits =
    !slot.suggestedVariantId ||
    (slot.suggestedItemId !== null &&
      (await usable(
        variants,
        slot.suggestedVariantId,
        current?.suggestedVariantId,
        // An item's unnamed default variant is the item, not a variation.
        and(eq(variants.itemId, slot.suggestedItemId), ne(variants.name, "")),
      )));
  return itemFits && variantFits ? ok() : err("invalid-suggestion");
}

/** Adds a slot at the end of the pattern's materials. */
export async function addMaterialSlot(
  ctx: WorkspaceContext,
  input: SlotInput & { patternId: string },
): Promise<Result<{ id: string }, SlotError | "not-found", SlotInputError>> {
  const valid = validateSlot(input);
  if (!valid.ok) return valid;
  if (!isId(input.patternId)) return err("not-found");

  return ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    if (!(await lockPattern(txCtx, input.patternId))) return err("not-found");
    const references = await checkReferences(txCtx, valid.value);
    if (!references.ok) return references;
    const count = await countAmong(
      tx,
      patternMaterialSlots,
      slotsOf(txCtx, input.patternId),
    );
    const [slot] = await tx
      .insert(patternMaterialSlots)
      .values({
        workspaceId: ctx.workspaceId,
        patternId: input.patternId,
        ...valid.value,
        position: count,
      })
      .returning({ id: patternMaterialSlots.id });
    return ok({ id: slot.id });
  });
}

/** A category a slot can take, with the items it can suggest. */
export type MaterialChoice = {
  id: string;
  name: string;
  /** By name. */
  items: {
    id: string;
    name: string;
    unit: ItemUnit;
    /** By name; none for an item without variations. */
    variants: { id: string; name: string }[];
  }[];
};

/**
 * What the slot forms offer: the workspace's categories by name, with their
 * items and those items' variations. Archived ones are left out.
 */
export async function getMaterialChoices(
  ctx: WorkspaceContext,
): Promise<MaterialChoice[]> {
  const rows = await ctx.db
    .select({
      category: { id: categories.id, name: categories.name },
      item: { id: items.id, name: items.name, unit: items.unit },
      // Only named variants are variations: an item without them has just
      // its unnamed default one.
      variant: { id: variants.id, name: variants.name },
    })
    .from(categories)
    .leftJoin(
      items,
      and(eq(items.categoryId, categories.id), isNull(items.archivedAt)),
    )
    .leftJoin(
      variants,
      and(
        eq(variants.itemId, items.id),
        isNull(variants.archivedAt),
        ne(variants.name, ""),
      ),
    )
    .where(
      and(
        eq(categories.workspaceId, ctx.workspaceId),
        isNull(categories.archivedAt),
      ),
    )
    .orderBy(asc(categories.name), asc(items.name), asc(variants.name));

  const choices: MaterialChoice[] = [];
  for (const { category, item, variant } of rows) {
    let choice = choices.at(-1);
    if (choice?.id !== category.id) {
      choice = { ...category, items: [] };
      choices.push(choice);
    }
    if (!item) continue;
    let itemChoice = choice.items.at(-1);
    if (itemChoice?.id !== item.id) {
      itemChoice = { ...item, variants: [] };
      choice.items.push(itemChoice);
    }
    if (variant) itemChoice.variants.push(variant);
  }
  return choices;
}

/**
 * The workspace's slot `id`, locking its pattern for the rest of `tx`.
 * Undefined when there is no such slot.
 */
async function lockSlot(ctx: TxContext, id: string) {
  if (!isId(id)) return undefined;
  const [slot] = await ctx.db
    .select({ patternId: patternMaterialSlots.patternId })
    .from(patternMaterialSlots)
    .where(slotWith(ctx, id));
  if (!slot || !(await lockPattern(ctx, slot.patternId))) return undefined;
  // Read again under the lock: it may have moved or gone meanwhile.
  const [locked] = await ctx.db
    .select({
      id: patternMaterialSlots.id,
      patternId: patternMaterialSlots.patternId,
      position: patternMaterialSlots.position,
      categoryId: patternMaterialSlots.categoryId,
      suggestedItemId: patternMaterialSlots.suggestedItemId,
      suggestedVariantId: patternMaterialSlots.suggestedVariantId,
    })
    .from(patternMaterialSlots)
    .where(slotWith(ctx, id));
  return locked;
}

/** Changes a slot's details; it keeps its place. */
export async function updateMaterialSlot(
  ctx: WorkspaceContext,
  input: SlotInput & { id: string },
): Promise<Result<undefined, SlotError | "not-found", SlotInputError>> {
  const valid = validateSlot(input);
  if (!valid.ok) return valid;

  return ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    const slot = await lockSlot(txCtx, input.id);
    if (!slot) return err("not-found");
    const references = await checkReferences(txCtx, valid.value, slot);
    if (!references.ok) return references;
    await tx
      .update(patternMaterialSlots)
      .set(valid.value)
      .where(slotWith(txCtx, slot.id));
    return ok();
  });
}

/**
 * Moves the slot to place `to` among its pattern's slots, counted from 1,
 * or as far as it goes.
 */
export async function moveMaterialSlot(
  ctx: WorkspaceContext,
  { id, to }: { id: string; to: number },
): Promise<Result<undefined, "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    const slot = await lockSlot(txCtx, id);
    if (!slot) return err("not-found");
    const among = slotsOf(txCtx, slot.patternId);
    const count = await countAmong(tx, patternMaterialSlots, among);
    await moveWithin(tx, patternMaterialSlots, among, {
      id: slot.id,
      from: slot.position,
      to: clampedPosition(to, count),
    });
    return ok();
  });
}

/** Deletes the slot; the slots after it move up. */
export async function deleteMaterialSlot(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    const slot = await lockSlot(txCtx, id);
    if (!slot) return err("not-found");
    await tx.delete(patternMaterialSlots).where(slotWith(txCtx, slot.id));
    const among = slotsOf(txCtx, slot.patternId);
    await shiftAfter(tx, patternMaterialSlots, among, slot.position, -1);
    return ok();
  });
}

/**
 * The material slots of the workspace's pattern `patternId`, in order.
 * Empty when it has none, or there is no such pattern.
 */
export async function getMaterialSlots(
  ctx: WorkspaceContext,
  patternId: string,
): Promise<MaterialSlot[]> {
  if (!isId(patternId)) return [];
  const rows = await ctx.db
    .select({
      id: patternMaterialSlots.id,
      label: patternMaterialSlots.label,
      description: patternMaterialSlots.description,
      quantity: patternMaterialSlots.quantity,
      unit: patternMaterialSlots.unit,
      category: {
        id: categories.id,
        name: categories.name,
        archivedAt: categories.archivedAt,
      },
      item: { id: items.id, name: items.name, archivedAt: items.archivedAt },
      variant: {
        id: variants.id,
        name: variants.name,
        archivedAt: variants.archivedAt,
      },
    })
    .from(patternMaterialSlots)
    .innerJoin(categories, eq(categories.id, patternMaterialSlots.categoryId))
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

  const ref = (record: {
    id: string;
    name: string;
    archivedAt: Date | null;
  }) => ({
    id: record.id,
    name: record.name,
    archived: record.archivedAt !== null,
  });
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    category: ref(row.category),
    description: row.description,
    quantity: fromDecimal(row.quantity)!,
    unit: row.unit,
    suggestedItem: row.item && ref(row.item),
    suggestedVariant: row.variant && ref(row.variant),
  }));
}
