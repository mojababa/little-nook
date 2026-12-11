import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  categories,
  items,
  patternMaterialSlots,
  projectMaterials,
  projects,
  variants,
} from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { plannedQuantity } from "@/lib/materials";
import { isFinished, reserves, type ProjectStatus } from "@/lib/projects";
import { fromDecimal, maxQuantity, parseQuantity } from "@/lib/typed-numbers";
import type { ItemUnit } from "@/lib/units";
import type { WorkspaceContext, WorkspaceScope } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { isReserving, stockOf, type Stock } from "@/server/ledger/stock";
import { refreshLowStock } from "@/server/notifications/notifications";
import { err, ok, refuseFields, type Result } from "@/server/result";

// A project's materials: its pattern's material slots, each mapped to the
// variant used this time with a planned quantity, and extras the pattern
// doesn't list. While the project is in a reserving status
// (`reservingStatuses`), its materials reserve those quantities: see
// `stockOf` for Reserved and Available.

/**
 * A variant as a project's materials name it: "Cotton DK – Green" (see
 * `supplyName`), counted in its item's unit.
 */
export type Supply = {
  id: string;
  /** Empty for the default variant of an item without variations. */
  name: string;
  itemName: string;
  unit: ItemUnit;
};

export type ProjectMaterial = {
  id: string;
  /** The slot's label, e.g. Color A – main; empty for an extra. */
  label: string;
  /** The slot's, e.g. DK cotton. */
  description: string;
  /** What the pattern asks for; null for an extra. */
  slot: {
    category: { id: string; name: string };
    /** For one piece, in `unit`. */
    quantity: number;
    unit: ItemUnit;
  } | null;
  /** The variant used, with its stock; null for a slot not mapped yet. */
  variant:
    | (Supply & {
        itemId: string;
        gramsPerSkein: number | null;
        metersPerSkein: number | null;
        /** Whether it, its item or its category is archived. */
        archived: boolean;
        onHand: number;
        reserved: number;
        available: number;
      })
    | null;
  /** Planned, in the variant's item's unit; null without a variant. */
  quantity: number | null;
};

/** A material as copied into a new project. */
export type MaterialCopy = Omit<
  typeof projectMaterials.$inferInsert,
  "id" | "workspaceId" | "projectId" | "position" | "createdAt" | "updatedAt"
>;

/**
 * The materials a project started from the pattern `patternId` begins
 * with: one per slot, mapped to the variant the slot suggests (or the
 * suggested item's only one, for an item without variations) when it's in
 * use and the slot's amount relates to how the item is counted.
 */
export async function patternMaterials(
  ctx: WorkspaceScope,
  patternId: string,
): Promise<MaterialCopy[]> {
  const slots = await ctx.db
    .select({
      label: patternMaterialSlots.label,
      categoryId: patternMaterialSlots.categoryId,
      description: patternMaterialSlots.description,
      quantity: patternMaterialSlots.quantity,
      unit: patternMaterialSlots.unit,
      suggestedVariantId: patternMaterialSlots.suggestedVariantId,
      item: {
        id: items.id,
        unit: items.unit,
        gramsPerSkein: items.gramsPerSkein,
        metersPerSkein: items.metersPerSkein,
        archivedAt: items.archivedAt,
      },
    })
    .from(patternMaterialSlots)
    .leftJoin(
      items,
      and(
        eq(items.id, patternMaterialSlots.suggestedItemId),
        eq(items.workspaceId, ctx.workspaceId),
      ),
    )
    .where(
      and(
        eq(patternMaterialSlots.patternId, patternId),
        eq(patternMaterialSlots.workspaceId, ctx.workspaceId),
      ),
    )
    .orderBy(asc(patternMaterialSlots.position));

  const itemIds = slots.flatMap((slot) => (slot.item ? [slot.item.id] : []));
  const usable = itemIds.length
    ? await ctx.db
        .select({
          id: variants.id,
          name: variants.name,
          itemId: variants.itemId,
        })
        .from(variants)
        .where(
          and(
            eq(variants.workspaceId, ctx.workspaceId),
            inArray(variants.itemId, itemIds),
            isNull(variants.archivedAt),
          ),
        )
    : [];

  return slots.map((slot) => {
    const copy: MaterialCopy = {
      label: slot.label,
      categoryId: slot.categoryId,
      description: slot.description,
      slotQuantity: slot.quantity,
      slotUnit: slot.unit,
    };
    const { item } = slot;
    if (!item || item.archivedAt) return copy;
    const ofItem = usable.filter((variant) => variant.itemId === item.id);
    const variant = slot.suggestedVariantId
      ? ofItem.find((each) => each.id === slot.suggestedVariantId)
      : // An item without variations: its only variant is the item.
        ofItem.length === 1 && ofItem[0].name === ""
        ? ofItem[0]
        : undefined;
    const quantity = plannedQuantity(
      { quantity: fromDecimal(slot.quantity)!, unit: slot.unit },
      {
        unit: item.unit,
        gramsPerSkein: fromDecimal(item.gramsPerSkein),
        metersPerSkein: fromDecimal(item.metersPerSkein),
      },
    );
    return variant && quantity !== null
      ? { ...copy, variantId: variant.id, quantity: String(quantity) }
      : copy;
  });
}

/** The materials of the project `projectId`, to copy into another. */
export async function projectMaterialCopies(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<MaterialCopy[]> {
  return ctx.db
    .select({
      label: projectMaterials.label,
      categoryId: projectMaterials.categoryId,
      description: projectMaterials.description,
      slotQuantity: projectMaterials.slotQuantity,
      slotUnit: projectMaterials.slotUnit,
      variantId: projectMaterials.variantId,
      quantity: projectMaterials.quantity,
    })
    .from(projectMaterials)
    .where(materialsOf(ctx, projectId))
    .orderBy(asc(projectMaterials.position));
}

/** Gives the new project `projectId` the materials `copies`, in order. */
export async function writeMaterials(
  ctx: WorkspaceScope,
  projectId: string,
  copies: MaterialCopy[],
): Promise<void> {
  if (!copies.length) return;
  await ctx.db.insert(projectMaterials).values(
    copies.map((copy, position) => ({
      ...copy,
      workspaceId: ctx.workspaceId,
      projectId,
      position,
    })),
  );
}

/** The condition picking the workspace's project `id`. */
function projectWith(ctx: WorkspaceScope, id: string) {
  return and(eq(projects.id, id), eq(projects.workspaceId, ctx.workspaceId))!;
}

/** The condition picking the workspace's materials of `projectId`. */
function materialsOf(ctx: WorkspaceScope, projectId: string) {
  return and(
    eq(projectMaterials.projectId, projectId),
    eq(projectMaterials.workspaceId, ctx.workspaceId),
  )!;
}

/**
 * The materials of the workspace's project `projectId`, in order, with
 * their variants' stock. Empty for a project without any, or no project.
 */
export async function getProjectMaterials(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<ProjectMaterial[]> {
  const rows = await ctx.db
    .select({
      id: projectMaterials.id,
      label: projectMaterials.label,
      description: projectMaterials.description,
      slotQuantity: projectMaterials.slotQuantity,
      slotUnit: projectMaterials.slotUnit,
      quantity: projectMaterials.quantity,
      category: { id: categories.id, name: categories.name },
      variant: {
        id: variants.id,
        name: variants.name,
        archivedAt: variants.archivedAt,
      },
      item: {
        id: items.id,
        name: items.name,
        unit: items.unit,
        gramsPerSkein: items.gramsPerSkein,
        metersPerSkein: items.metersPerSkein,
        archivedAt: items.archivedAt,
      },
      variantCategoryArchivedAt: variantCategories.archivedAt,
    })
    .from(projectMaterials)
    .leftJoin(categories, eq(categories.id, projectMaterials.categoryId))
    .leftJoin(variants, eq(variants.id, projectMaterials.variantId))
    .leftJoin(items, eq(items.id, variants.itemId))
    .leftJoin(variantCategories, eq(variantCategories.id, items.categoryId))
    .where(materialsOf(ctx, projectId))
    .orderBy(asc(projectMaterials.position));

  const stock = await stockOf(
    ctx,
    rows.flatMap((row) => (row.variant ? [row.variant.id] : [])),
  );
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    description: row.description,
    slot: row.category && {
      category: row.category,
      quantity: fromDecimal(row.slotQuantity)!,
      unit: row.slotUnit!,
    },
    variant:
      row.variant && row.item
        ? {
            id: row.variant.id,
            name: row.variant.name,
            itemId: row.item.id,
            itemName: row.item.name,
            unit: row.item.unit,
            gramsPerSkein: fromDecimal(row.item.gramsPerSkein),
            metersPerSkein: fromDecimal(row.item.metersPerSkein),
            archived:
              row.variant.archivedAt !== null ||
              row.item.archivedAt !== null ||
              row.variantCategoryArchivedAt !== null,
            ...withoutCost(stock(row.variant.id)),
          }
        : null,
    quantity: fromDecimal(row.quantity),
  }));
}

/** The category of a material's variant, apart from the slot's own. */
const variantCategories = alias(categories, "variant_categories");

/** `stock` without its cost, which a project's materials don't show. */
function withoutCost({ onHand, reserved, available }: Stock) {
  return { onHand, reserved, available };
}

/**
 * A variant a project reserves more of than is free: how much of what the
 * project reserves isn't there, as a quantity to buy. A warning, not a
 * refusal.
 */
export type Shortfall = Supply & {
  /**
   * Above 0, in `unit`: how far Available is below 0, but no more than
   * the project reserves of it, so another project's deficit isn't
   * reported as this one's.
   */
  short: number;
};

/**
 * The shortfalls of the variants the project `projectId` reserves (only
 * those among `variantIds`, when given), by item and variant name. None
 * while it doesn't reserve its materials.
 */
export async function projectShortfalls(
  ctx: WorkspaceScope,
  projectId: string,
  variantIds?: string[],
): Promise<Shortfall[]> {
  if (variantIds?.length === 0) return [];
  const [project] = await ctx.db
    .select({ status: projects.status })
    .from(projects)
    .where(projectWith(ctx, projectId));
  if (!project || !reserves(project.status)) return [];
  const used = await ctx.db
    .select({
      id: variants.id,
      name: variants.name,
      itemName: items.name,
      unit: items.unit,
      reserved: sql<string>`sum(${projectMaterials.quantity})`,
    })
    .from(projectMaterials)
    .innerJoin(variants, eq(variants.id, projectMaterials.variantId))
    .innerJoin(items, eq(items.id, variants.itemId))
    .where(
      and(
        materialsOf(ctx, projectId),
        variantIds && inArray(variants.id, variantIds),
      ),
    )
    .groupBy(variants.id, items.id)
    .orderBy(asc(items.name), asc(variants.name));
  const stock = await stockOf(
    ctx,
    used.map((variant) => variant.id),
  );
  return used.flatMap(({ reserved, ...supply }) => {
    const { available } = stock(supply.id);
    if (available >= 0) return [];
    return [{ ...supply, short: Math.min(-available, Number(reserved)) }];
  });
}

/** A material's variant and planned quantity, as typed in its form. */
type VariantInput = {
  /** Blank to leave a slot unmapped. */
  variantId: string;
  /** In the variant's item's unit; ignored without a variant. */
  quantity: string;
  /** The language the quantity was typed in. */
  typedIn?: Locale;
};

/** The refusal of a material's planned quantity, keyed `quantity`. */
export type MaterialInputError = "invalid-quantity";

/** The refusal of a material's planned quantity as typed. */
const invalidQuantity = () =>
  refuseFields<MaterialInputError>({ quantity: "invalid-quantity" })!;

/** The planned quantity typed, as stored: above 0. */
function validQuantity(input: VariantInput) {
  const quantity = parseQuantity(input.quantity, input.typedIn);
  return quantity !== undefined &&
    Number(quantity) > 0 &&
    Number(quantity) < maxQuantity
    ? quantity
    : undefined;
}

/**
 * Whether the workspace's variant `variantId` can be a material's: in use
 * (it, its item and its category not archived) unless the material has it
 * already (`kept`), and of the slot's category when given.
 */
async function usableVariant(
  ctx: WorkspaceScope,
  variantId: string,
  { kept, categoryId }: { kept: string | null; categoryId: string | null },
): Promise<boolean> {
  if (!isId(variantId)) return false;
  const [found] = await ctx.db
    .select({
      variantArchivedAt: variants.archivedAt,
      itemArchivedAt: items.archivedAt,
      categoryId: categories.id,
      categoryArchivedAt: categories.archivedAt,
    })
    .from(variants)
    .innerJoin(items, eq(items.id, variants.itemId))
    .innerJoin(categories, eq(categories.id, items.categoryId))
    .where(
      and(
        eq(variants.id, variantId),
        eq(variants.workspaceId, ctx.workspaceId),
      ),
    );
  if (!found) return false;
  if (categoryId !== null && found.categoryId !== categoryId) return false;
  return (
    variantId === kept ||
    (!found.variantArchivedAt &&
      !found.itemArchivedAt &&
      !found.categoryArchivedAt)
  );
}

/**
 * Locks the project `projectId` for the rest of the transaction, so its
 * materials change one at a time and not while it moves. Its status, or
 * undefined when the workspace has no such project.
 */
async function lockProject(ctx: WorkspaceScope, projectId: string) {
  const [project] = await ctx.db
    .select({ status: projects.status })
    .from(projects)
    .where(projectWith(ctx, projectId))
    .for("update");
  return project;
}

/**
 * The workspace's material `id`, with its project locked, and whether
 * that project is finished. Undefined when there is no such material.
 */
async function lockMaterial(ctx: WorkspaceScope, id: string) {
  if (!isId(id)) return undefined;
  const [found] = await ctx.db
    .select({ projectId: projectMaterials.projectId })
    .from(projectMaterials)
    .where(materialWith(ctx, id));
  if (!found) return undefined;
  const project = await lockProject(ctx, found.projectId);
  if (!project) return undefined;
  // Read again under the lock: it may have changed or gone meanwhile.
  const [material] = await ctx.db
    .select({
      id: projectMaterials.id,
      projectId: projectMaterials.projectId,
      categoryId: projectMaterials.categoryId,
      variantId: projectMaterials.variantId,
      position: projectMaterials.position,
    })
    .from(projectMaterials)
    .where(materialWith(ctx, id));
  return material && { ...material, finished: isFinished(project.status) };
}

/** The condition picking the workspace's material `id`. */
function materialWith(ctx: WorkspaceScope, id: string) {
  return and(
    eq(projectMaterials.id, id),
    eq(projectMaterials.workspaceId, ctx.workspaceId),
  )!;
}

/** What a change to a project's materials leaves it short of. */
type WithShortfalls = { shortfalls: Shortfall[] };

/**
 * Sets the variant a material uses and how much of it is planned: for a
 * slot, blank `variantId` leaves it unmapped again; an extra keeps one.
 * While the project reserves its materials, the reservation follows, and
 * the result warns of what it is now short of.
 */
export async function setMaterialVariant(
  ctx: WorkspaceContext,
  input: VariantInput & { id: string },
): Promise<
  Result<
    WithShortfalls,
    "variant-not-found" | "variant-required" | "not-found" | "project-finished",
    MaterialInputError
  >
> {
  const variantId = input.variantId.trim() || null;
  const quantity = variantId === null ? null : validQuantity(input);
  if (quantity === undefined) return invalidQuantity();

  const result = await ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    const material = await lockMaterial(scope, input.id);
    if (!material) return err("not-found");
    if (material.finished) return err("project-finished");
    if (variantId === null && material.categoryId === null) {
      return err("variant-required");
    }
    if (
      variantId !== null &&
      !(await usableVariant(scope, variantId, {
        kept: material.variantId,
        categoryId: material.categoryId,
      }))
    ) {
      return err("variant-not-found");
    }
    await tx
      .update(projectMaterials)
      .set({ variantId, quantity })
      .where(materialWith(scope, material.id));
    return ok({
      changed: [material.variantId, variantId],
      shortfalls: await projectShortfalls(
        scope,
        material.projectId,
        distinctIds([variantId]),
      ),
    });
  });
  if (!result.ok) return result;
  await refreshLowStock(ctx, distinctIds(result.value.changed));
  return ok({ shortfalls: result.value.shortfalls });
}

/** The distinct ids among `ids`, without the nulls. */
function distinctIds(ids: (string | null)[]): string[] {
  return [...new Set(ids.filter((id) => id !== null))];
}

/**
 * Adds a material the pattern doesn't list to the project, after the
 * others: a variant of any kind of supply, and how much of it is planned.
 */
export async function addExtraMaterial(
  ctx: WorkspaceContext,
  input: VariantInput & { projectId: string },
): Promise<
  Result<
    { id: string } & WithShortfalls,
    "variant-not-found" | "not-found" | "project-finished",
    MaterialInputError
  >
> {
  const variantId = input.variantId.trim();
  const quantity = validQuantity(input);
  if (quantity === undefined) return invalidQuantity();
  if (!isId(input.projectId)) return err("not-found");

  const result = await ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    const project = await lockProject(scope, input.projectId);
    if (!project) return err("not-found");
    if (isFinished(project.status)) return err("project-finished");
    if (
      !(await usableVariant(scope, variantId, { kept: null, categoryId: null }))
    ) {
      return err("variant-not-found");
    }
    const [{ value: position }] = await tx
      .select({ value: count() })
      .from(projectMaterials)
      .where(materialsOf(scope, input.projectId));
    const [material] = await tx
      .insert(projectMaterials)
      .values({
        workspaceId: ctx.workspaceId,
        projectId: input.projectId,
        variantId,
        quantity,
        position,
      })
      .returning({ id: projectMaterials.id });
    return ok({
      id: material.id,
      shortfalls: await projectShortfalls(scope, input.projectId, [variantId]),
    });
  });
  if (result.ok) await refreshLowStock(ctx, [variantId]);
  return result;
}

/**
 * Removes an extra material from its project, releasing what it reserved.
 * A slot of the pattern stays: unmap it instead.
 */
export async function removeMaterial(
  ctx: WorkspaceContext,
  id: string,
): Promise<
  Result<undefined, "not-found" | "from-pattern" | "project-finished">
> {
  const result = await ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    const material = await lockMaterial(scope, id);
    if (!material) return err("not-found");
    if (material.finished) return err("project-finished");
    if (material.categoryId !== null) return err("from-pattern");
    await tx.delete(projectMaterials).where(materialWith(scope, material.id));
    await tx
      .update(projectMaterials)
      .set({ position: sql`${projectMaterials.position} - 1` })
      .where(
        and(
          materialsOf(scope, material.projectId),
          gt(projectMaterials.position, material.position),
        ),
      );
    return ok({ variantId: material.variantId });
  });
  if (!result.ok) return result;
  await refreshLowStock(ctx, distinctIds([result.value.variantId]));
  return ok();
}

/** The variants the project `projectId`'s materials use. */
export async function usedVariants(
  ctx: WorkspaceScope,
  projectId: string,
): Promise<string[]> {
  const rows = await ctx.db
    .selectDistinct({ id: projectMaterials.variantId })
    .from(projectMaterials)
    .where(materialsOf(ctx, projectId));
  return distinctIds(rows.map((row) => row.id));
}

/** What one project reserves of a variant. */
export type Reservation = {
  projectId: string;
  projectName: string;
  status: ProjectStatus;
  /** Over all its materials using the variant, in its item's unit. */
  quantity: number;
};

/**
 * The workspace's projects reserving its variant `variantId`: those in a
 * reserving status whose materials use it, the latest moved first.
 */
export async function getReservations(
  ctx: WorkspaceScope,
  variantId: string,
): Promise<Reservation[]> {
  if (!isId(variantId)) return [];
  const rows = await ctx.db
    .select({
      projectId: projects.id,
      projectName: projects.name,
      status: projects.status,
      quantity: sql<string>`sum(${projectMaterials.quantity})`,
    })
    .from(projectMaterials)
    .innerJoin(projects, eq(projects.id, projectMaterials.projectId))
    .where(
      and(
        eq(projectMaterials.workspaceId, ctx.workspaceId),
        eq(projectMaterials.variantId, variantId),
        isReserving(),
      ),
    )
    .groupBy(projects.id)
    .orderBy(desc(projects.movedAt), asc(projects.id));
  return rows.map((row) => ({ ...row, quantity: Number(row.quantity) }));
}

/** A variant a material can use, as its form offers it. */
export type VariantChoice = Supply & {
  itemId: string;
  gramsPerSkein: number | null;
  metersPerSkein: number | null;
  categoryId: string;
  available: number;
};

/**
 * The workspace's variants in use (they, their items and categories not
 * archived), by category, item and variant name, with what's available.
 */
export async function getVariantChoices(
  ctx: WorkspaceContext,
): Promise<VariantChoice[]> {
  const rows = await ctx.db
    .select({
      id: variants.id,
      name: variants.name,
      itemId: items.id,
      itemName: items.name,
      unit: items.unit,
      gramsPerSkein: items.gramsPerSkein,
      metersPerSkein: items.metersPerSkein,
      categoryId: categories.id,
    })
    .from(variants)
    .innerJoin(items, eq(items.id, variants.itemId))
    .innerJoin(categories, eq(categories.id, items.categoryId))
    .where(
      and(
        eq(variants.workspaceId, ctx.workspaceId),
        isNull(variants.archivedAt),
        isNull(items.archivedAt),
        isNull(categories.archivedAt),
      ),
    )
    .orderBy(
      asc(sql`lower(${categories.name})`),
      asc(sql`lower(${items.name})`),
      asc(items.id),
      asc(sql`lower(${variants.name})`),
      asc(variants.id),
    );
  const stock = await stockOf(
    ctx,
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    ...row,
    gramsPerSkein: fromDecimal(row.gramsPerSkein),
    metersPerSkein: fromDecimal(row.metersPerSkein),
    available: stock(row.id).available,
  }));
}
