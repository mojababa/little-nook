import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { categories, categoryFields, items, variants } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { fromDecimal } from "@/lib/typed-numbers";
import type { WorkspaceContext } from "@/server/context";
import { refreshCategoryLowStock } from "@/server/notifications/notifications";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

import { deleteUnlessInHistory } from "@/server/history";
import { parseThreshold } from "./low-stock";
import { isId } from "./values";

export type FieldKind = (typeof categoryFields.$inferSelect)["kind"];
export const fieldKinds: readonly FieldKind[] = ["text", "number"];

function isFieldKind(value: string): value is FieldKind {
  return (fieldKinds as readonly string[]).includes(value);
}

export type CategoryField = { id: string; name: string; kind: FieldKind };

export type Category = {
  id: string;
  name: string;
  /**
   * The low-stock threshold of its variants that set none of their own, in
   * each item's unit; null for none.
   */
  defaultLowStockThreshold: number | null;
  archived: boolean;
  /** In display order. */
  fields: CategoryField[];
};

/** A field as sent in: its kind is checked to be one of `fieldKinds`. */
type FieldInput = { name: string; kind: string };

/** A category's details as sent in. */
type CategoryInput<F extends FieldInput> = {
  name: string;
  fields: F[];
  /** Blank for none. Left out, an existing category keeps its own. */
  defaultLowStockThreshold?: string;
  /** The language the threshold was typed in. */
  typedIn?: Locale;
};

/**
 * Refusals of a category's inputs: its name, its default threshold, and its
 * field rows' names, keyed `fieldName.<position>` (in `fields`).
 */
type CategoryInputError =
  | "name-required"
  | "field-name-required"
  | "duplicate-field-name"
  | "invalid-threshold";

/**
 * Trims the names and checks them: names are required, fields unique and of
 * a known kind. Every wrong input is refused at once; a kind that isn't one
 * (only a hand-made form sends one) is refused for the whole form. The
 * default threshold is undefined when left out.
 */
function validateCategory<F extends FieldInput>(
  input: CategoryInput<F>,
): Result<
  {
    name: string;
    fields: (F & { kind: FieldKind })[];
    defaultLowStockThreshold: string | null | undefined;
  },
  "invalid-field-kind",
  CategoryInputError
> {
  const fieldErrors: FieldErrors<CategoryInputError> = {};
  const name = input.name.trim();
  if (!name) fieldErrors.name = "name-required";

  const fields = input.fields.map((field) => ({
    ...field,
    name: field.name.trim(),
  }));
  const positions = new Map<string, number[]>();
  for (const [position, field] of fields.entries()) {
    if (!field.name) {
      fieldErrors[`fieldName.${position}`] = "field-name-required";
      continue;
    }
    const key = field.name.toLowerCase();
    positions.set(key, [...(positions.get(key) ?? []), position]);
  }
  for (const same of positions.values()) {
    if (same.length < 2) continue;
    for (const position of same) {
      fieldErrors[`fieldName.${position}`] = "duplicate-field-name";
    }
  }

  let defaultLowStockThreshold: string | null | undefined;
  if (input.defaultLowStockThreshold !== undefined) {
    const threshold = parseThreshold(
      input.defaultLowStockThreshold,
      input.typedIn,
    );
    if (threshold.ok) defaultLowStockThreshold = threshold.value;
    else fieldErrors.defaultLowStockThreshold = threshold.error;
  }

  const kindsKnown = fields.every((field) => isFieldKind(field.kind));
  const refused = refuseFields(
    fieldErrors,
    kindsKnown ? undefined : "invalid-field-kind",
  );
  if (refused) return refused;
  return ok({
    name,
    fields: fields as (F & { kind: FieldKind })[],
    defaultLowStockThreshold,
  });
}

/** Adds a category whose items record `fields` (in that order). */
export async function createCategory(
  ctx: WorkspaceContext,
  input: CategoryInput<FieldInput>,
): Promise<Result<{ id: string }, "invalid-field-kind", CategoryInputError>> {
  const valid = validateCategory(input);
  if (!valid.ok) return valid;
  const { name, fields, defaultLowStockThreshold } = valid.value;

  const id = await ctx.db.transaction(async (tx) => {
    const [category] = await tx
      .insert(categories)
      .values({ workspaceId: ctx.workspaceId, name, defaultLowStockThreshold })
      .returning({ id: categories.id });
    if (fields.length) {
      await tx.insert(categoryFields).values(
        fields.map((field, position) => ({
          categoryId: category.id,
          name: field.name,
          kind: field.kind,
          position,
        })),
      );
    }
    return category.id;
  });
  return ok({ id });
}

/**
 * Renames the category and saves its fields as listed: fields with an `id`
 * are kept (renamed, moved), ones without are added, and ones left out are
 * removed. A field's kind can't change once it exists. Low-stock alerts of
 * its variants follow a new default threshold.
 */
export async function updateCategory(
  ctx: WorkspaceContext,
  input: CategoryInput<FieldInput & { id?: string }> & { id: string },
): Promise<
  Result<undefined, "invalid-field-kind" | "not-found", CategoryInputError>
> {
  const valid = validateCategory(input);
  if (!valid.ok) return valid;
  const { name, fields, defaultLowStockThreshold } = valid.value;
  if (!isId(input.id)) return err("not-found");

  const result = await saveCategory(ctx, {
    id: input.id,
    name,
    fields,
    defaultLowStockThreshold,
  });
  if (!result.ok) return result;
  if (result.value.defaultChanged) {
    await refreshCategoryLowStock(ctx, input.id);
  }
  return ok();
}

async function saveCategory(
  ctx: WorkspaceContext,
  {
    id,
    name,
    fields,
    defaultLowStockThreshold,
  }: {
    id: string;
    name: string;
    fields: (FieldInput & { id?: string; kind: FieldKind })[];
    defaultLowStockThreshold: string | null | undefined;
  },
): Promise<Result<{ defaultChanged: boolean }, "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const [previous] = await tx
      .select({ defaultLowStockThreshold: categories.defaultLowStockThreshold })
      .from(categories)
      .where(
        and(eq(categories.id, id), eq(categories.workspaceId, ctx.workspaceId)),
      )
      .for("update");
    if (!previous) return err("not-found");
    const [category] = await tx
      .update(categories)
      .set({ name, defaultLowStockThreshold })
      .where(
        and(eq(categories.id, id), eq(categories.workspaceId, ctx.workspaceId)),
      )
      .returning({ id: categories.id });
    if (!category) return err("not-found");

    const existing = await tx
      .select({ id: categoryFields.id })
      .from(categoryFields)
      .where(eq(categoryFields.categoryId, category.id));
    const existingIds = new Set(existing.map((field) => field.id));
    const keptIds = new Set(
      fields.flatMap((field) =>
        field.id && existingIds.has(field.id) ? [field.id] : [],
      ),
    );

    const removedIds = [...existingIds].filter((id) => !keptIds.has(id));
    if (removedIds.length) {
      await tx
        .delete(categoryFields)
        .where(
          and(
            eq(categoryFields.categoryId, category.id),
            inArray(categoryFields.id, removedIds),
          ),
        );
      const removedKeys = sql`array[${sql.join(
        removedIds.map((id) => sql`${id}`),
        sql`, `,
      )}]::text[]`;
      await tx
        .update(variants)
        .set({ fieldValues: sql`${variants.fieldValues} - ${removedKeys}` })
        .where(
          and(
            eq(variants.workspaceId, ctx.workspaceId),
            inArray(
              variants.itemId,
              tx
                .select({ id: items.id })
                .from(items)
                .where(
                  and(
                    eq(items.workspaceId, ctx.workspaceId),
                    eq(items.categoryId, category.id),
                  ),
                ),
            ),
          ),
        );
    }
    for (const [position, field] of fields.entries()) {
      if (field.id && keptIds.has(field.id)) {
        await tx
          .update(categoryFields)
          .set({ name: field.name, position })
          .where(
            and(
              eq(categoryFields.categoryId, category.id),
              eq(categoryFields.id, field.id),
            ),
          );
      } else {
        await tx.insert(categoryFields).values({
          categoryId: category.id,
          name: field.name,
          kind: field.kind,
          position,
        });
      }
    }
    return ok({
      defaultChanged:
        defaultLowStockThreshold !== undefined &&
        fromDecimal(defaultLowStockThreshold) !==
          fromDecimal(previous.defaultLowStockThreshold),
    });
  });
}

/** One of the workspace's categories, archived or not. */
export async function getCategory(
  ctx: WorkspaceContext,
  id: string,
): Promise<Category | undefined> {
  if (!isId(id)) return undefined;
  const [row] = await ctx.db
    .select({
      id: categories.id,
      name: categories.name,
      defaultLowStockThreshold: categories.defaultLowStockThreshold,
      archivedAt: categories.archivedAt,
    })
    .from(categories)
    .where(
      and(eq(categories.id, id), eq(categories.workspaceId, ctx.workspaceId)),
    );
  if (!row) return undefined;
  const fields = await fieldsOf(ctx, [row.id]);
  return {
    id: row.id,
    name: row.name,
    defaultLowStockThreshold: fromDecimal(row.defaultLowStockThreshold),
    archived: row.archivedAt !== null,
    fields: fields.get(row.id) ?? [],
  };
}

/**
 * The workspace's categories by name, with their fields. Archived ones are
 * left out, or listed alone with `archived: true`.
 */
export async function listCategories(
  ctx: WorkspaceContext,
  filter: { archived?: boolean } = {},
): Promise<Category[]> {
  const rows = await ctx.db
    .select({
      id: categories.id,
      name: categories.name,
      defaultLowStockThreshold: categories.defaultLowStockThreshold,
      archivedAt: categories.archivedAt,
    })
    .from(categories)
    .where(
      and(
        eq(categories.workspaceId, ctx.workspaceId),
        filter.archived
          ? isNotNull(categories.archivedAt)
          : isNull(categories.archivedAt),
      ),
    )
    .orderBy(asc(categories.name));
  const fields = await fieldsOf(
    ctx,
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    defaultLowStockThreshold: fromDecimal(row.defaultLowStockThreshold),
    archived: row.archivedAt !== null,
    fields: fields.get(row.id) ?? [],
  }));
}

/** The fields of the given categories of the workspace, in display order. */
async function fieldsOf(
  ctx: WorkspaceContext,
  categoryIds: string[],
): Promise<Map<string, CategoryField[]>> {
  const byCategory = new Map<string, CategoryField[]>();
  if (!categoryIds.length) return byCategory;
  const rows = await ctx.db
    .select({
      id: categoryFields.id,
      categoryId: categoryFields.categoryId,
      name: categoryFields.name,
      kind: categoryFields.kind,
    })
    .from(categoryFields)
    .innerJoin(categories, eq(categories.id, categoryFields.categoryId))
    .where(
      and(
        eq(categories.workspaceId, ctx.workspaceId),
        inArray(categoryFields.categoryId, categoryIds),
      ),
    )
    .orderBy(asc(categoryFields.position));
  for (const { categoryId, ...field } of rows) {
    byCategory.set(categoryId, [...(byCategory.get(categoryId) ?? []), field]);
  }
  return byCategory;
}

/**
 * Hides the category and its items, keeping them for history. Archived
 * categories take no new items.
 */
export function archiveCategory(ctx: WorkspaceContext, id: string) {
  return setCategoryArchived(ctx, id, new Date());
}

/** Brings an archived category back. */
export function restoreCategory(ctx: WorkspaceContext, id: string) {
  return setCategoryArchived(ctx, id, null);
}

async function setCategoryArchived(
  ctx: WorkspaceContext,
  id: string,
  archivedAt: Date | null,
): Promise<Result<undefined, "not-found">> {
  if (!isId(id)) return err("not-found");
  const [updated] = await ctx.db
    .update(categories)
    .set({ archivedAt })
    .where(
      and(eq(categories.id, id), eq(categories.workspaceId, ctx.workspaceId)),
    )
    .returning({ id: categories.id });
  return updated ? ok() : err("not-found");
}

/**
 * Deletes the category with its items and their variants. Refused when
 * history refers to any of them: archive it instead.
 */
export function deleteCategory(ctx: WorkspaceContext, id: string) {
  return deleteUnlessInHistory(
    async (): Promise<Result<undefined, "not-found">> => {
      if (!isId(id)) return err("not-found");
      const [deleted] = await ctx.db
        .delete(categories)
        .where(
          and(
            eq(categories.id, id),
            eq(categories.workspaceId, ctx.workspaceId),
          ),
        )
        .returning({ id: categories.id });
      return deleted ? ok() : err("not-found");
    },
  );
}
