import {
  and,
  asc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { categories, categoryFields, items, variants } from "@/db/schema";
import type { WorkspaceContext } from "@/server/context";
import { stockOf } from "@/server/ledger/stock";
import { containing } from "@/server/search";
import { fromDecimal } from "@/server/typed-numbers";

import { getCategory } from "./categories";
import { variantWithStock, type Item, type Variant } from "./items";
import { isId, parseDecimal } from "./values";

export type BrowseFilter = {
  /** Part of an item or variant name. */
  search?: string;
  categoryId?: string;
  /** Wanted values by field id, e.g. Color: red. Blank ones are ignored. */
  fieldValues?: Record<string, string>;
  /**
   * Show only what's archived (a variant, or its item or category) instead
   * of only what isn't.
   */
  archived?: boolean;
  /** Show only variants running low (see ./low-stock.ts). */
  lowStock?: boolean;
};

export type BrowsedItem = Pick<Item, "id" | "name" | "unit" | "archived"> & {
  category: { id: string; name: string; archived: boolean };
  /**
   * Whether it has variations, i.e. named variants, even when only its
   * unnamed one matches the filter.
   */
  hasVariations: boolean;
  /** The item's variants that match the filter. */
  variants: Variant[];
};

/**
 * The workspace's inventory, by item name: the items with at least one
 * variant matching `filter`, each with those variants. A search matching an
 * item's name matches all its variants.
 */
export async function browseInventory(
  ctx: WorkspaceContext,
  filter: BrowseFilter = {},
): Promise<BrowsedItem[]> {
  const conditions = await filterConditions(ctx, filter);
  if (!conditions) return [];

  const rows = await ctx.db
    .select({
      item: {
        id: items.id,
        name: items.name,
        unit: items.unit,
        archivedAt: items.archivedAt,
        // Besides its default variant, every variant has a name.
        hasVariations: sql<boolean>`exists (select 1 from ${variants} as all_variants where all_variants.item_id = ${items.id} and all_variants.name <> '')`,
      },
      category: {
        id: categories.id,
        name: categories.name,
        defaultLowStockThreshold: categories.defaultLowStockThreshold,
        archivedAt: categories.archivedAt,
      },
      variant: {
        id: variants.id,
        name: variants.name,
        fieldValues: variants.fieldValues,
        lowStockThreshold: variants.lowStockThreshold,
        archivedAt: variants.archivedAt,
      },
    })
    .from(variants)
    .innerJoin(items, eq(items.id, variants.itemId))
    .innerJoin(categories, eq(categories.id, items.categoryId))
    .where(and(eq(variants.workspaceId, ctx.workspaceId), ...conditions))
    .orderBy(
      asc(sql`lower(${items.name})`),
      asc(items.id),
      asc(variants.createdAt),
      asc(variants.id),
    );

  const stock = await stockOf(
    ctx,
    rows.map((row) => row.variant.id),
  );
  const byItem = new Map<string, BrowsedItem>();
  for (const { item, category, variant } of rows) {
    let browsed = byItem.get(item.id);
    if (!browsed) {
      browsed = {
        id: item.id,
        name: item.name,
        unit: item.unit,
        archived: item.archivedAt !== null,
        hasVariations: item.hasVariations,
        category: {
          id: category.id,
          name: category.name,
          archived: category.archivedAt !== null,
        },
        variants: [],
      };
      byItem.set(item.id, browsed);
    }
    browsed.variants.push(
      variantWithStock(
        {
          id: variant.id,
          name: variant.name,
          fieldValues: variant.fieldValues,
          archived: variant.archivedAt !== null,
        },
        stock(variant.id),
        {
          own: fromDecimal(variant.lowStockThreshold),
          categoryDefault: fromDecimal(category.defaultLowStockThreshold),
        },
      ),
    );
  }
  const browsed = [...byItem.values()];
  if (!filter.lowStock) return browsed;
  // Whether a variant runs low depends on its stock, known only now.
  return browsed.flatMap((item) => {
    const low = item.variants.filter((variant) => variant.lowStock);
    return low.length ? [{ ...item, variants: low }] : [];
  });
}

/** The query conditions for `filter`, or undefined when nothing can match. */
async function filterConditions(
  ctx: WorkspaceContext,
  filter: BrowseFilter,
): Promise<SQL[] | undefined> {
  const conditions: SQL[] = [
    filter.archived
      ? or(
          isNotNull(variants.archivedAt),
          isNotNull(items.archivedAt),
          isNotNull(categories.archivedAt),
        )!
      : and(
          isNull(variants.archivedAt),
          isNull(items.archivedAt),
          isNull(categories.archivedAt),
        )!,
  ];

  const search = filter.search?.trim();
  if (search) {
    const pattern = containing(search);
    conditions.push(
      or(ilike(items.name, pattern), ilike(variants.name, pattern))!,
    );
  }

  if (filter.categoryId) {
    if (!isId(filter.categoryId)) return undefined;
    conditions.push(eq(items.categoryId, filter.categoryId));
  }

  const wanted = Object.entries(filter.fieldValues ?? {})
    .map(([fieldId, value]) => [fieldId, value.trim()] as const)
    .filter(([, value]) => value);
  if (wanted.length) {
    const fieldIds = wanted.map(([fieldId]) => fieldId);
    if (!fieldIds.every(isId)) return undefined;
    const fields = await ctx.db
      .select({ id: categoryFields.id, kind: categoryFields.kind })
      .from(categoryFields)
      .innerJoin(categories, eq(categories.id, categoryFields.categoryId))
      .where(
        and(
          inArray(categoryFields.id, fieldIds),
          eq(categories.workspaceId, ctx.workspaceId),
        ),
      );
    const kinds = new Map(fields.map((field) => [field.id, field.kind]));
    for (const [fieldId, value] of wanted) {
      const kind = kinds.get(fieldId);
      if (!kind) return undefined;
      const stored = variantFieldValue(fieldId);
      if (kind === "number") {
        const number = parseDecimal(value);
        if (number === undefined) return undefined;
        conditions.push(sql`${stored} = ${String(number)}`);
      } else {
        conditions.push(sql`lower(${stored}) = lower(${value})`);
      }
    }
  }
  return conditions;
}

function variantFieldValue(fieldId: string): SQL {
  return sql`${variants.fieldValues} ->> ${fieldId}`;
}

/**
 * The values in use for each of a category's fields, among variants that
 * aren't archived: what its field filters offer. Sorted, each once (ignoring
 * case).
 */
export async function fieldValueOptions(
  ctx: WorkspaceContext,
  categoryId: string,
): Promise<Record<string, string[]>> {
  const category = await getCategory(ctx, categoryId);
  if (!category) return {};
  const rows = await ctx.db
    .select({ fieldValues: variants.fieldValues })
    .from(variants)
    .innerJoin(items, eq(items.id, variants.itemId))
    .where(
      and(
        eq(items.workspaceId, ctx.workspaceId),
        eq(items.categoryId, category.id),
        isNull(items.archivedAt),
        isNull(variants.archivedAt),
      ),
    );

  const options: Record<string, string[]> = {};
  for (const field of category.fields) {
    const byKey = new Map<string, string>();
    for (const { fieldValues } of rows) {
      const value = fieldValues[field.id];
      if (value && !byKey.has(value.toLowerCase())) {
        byKey.set(value.toLowerCase(), value);
      }
    }
    if (byKey.size) {
      options[field.id] = [...byKey.values()].sort((a, b) =>
        field.kind === "number" ? Number(a) - Number(b) : a.localeCompare(b),
      );
    }
  }
  return options;
}
