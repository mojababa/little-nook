import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FieldValues } from "@/components/inventory/field-values";
import { LowStockBadge } from "@/components/inventory/low-stock-badge";
import {
  InventoryFilters,
  type InventorySearchParams,
} from "@/components/inventory/inventory-filters";
import { buttonVariants } from "@/components/ui/button";
import { browseInventory, fieldValueOptions } from "@/server/inventory/browse";
import { listCategories, type Category } from "@/server/inventory/categories";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.inventory");
  return { title: t("title") };
}

type SearchParams = Record<string, string | string[] | undefined>;

function parseSearchParams(params: SearchParams): InventorySearchParams {
  const one = (value: SearchParams[string]) =>
    (Array.isArray(value) ? value[0] : value) ?? "";
  const fieldValues: Record<string, string> = {};
  for (const [name, value] of Object.entries(params)) {
    if (name.startsWith("f.") && one(value)) {
      fieldValues[name.slice(2)] = one(value);
    }
  }
  return {
    q: one(params.q),
    category: one(params.category),
    fieldValues,
    archived: one(params.archived) === "1",
    lowStock: one(params.low) === "1",
  };
}

export default function InventoryPage({
  searchParams,
}: PageProps<"/[locale]/inventory">) {
  const t = useTranslations();
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("AppPages.inventory.title")}
        </h1>
        <div className="flex gap-2">
          <Link
            href="/inventory/categories"
            className={buttonVariants({ variant: "outline" })}
          >
            {t("Inventory.categories")}
          </Link>
          <Link href="/inventory/items/new" className={buttonVariants()}>
            {t("Inventory.newItem")}
          </Link>
        </div>
      </div>
      <Suspense>
        <Inventory searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Inventory({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const ctx = await requireWorkspaceContext();
  const current = parseSearchParams(await searchParams);
  const [active, archived] = await Promise.all([
    listCategories(ctx),
    listCategories(ctx, { archived: true }),
  ]);
  const categories = new Map(
    [...active, ...archived].map((category) => [category.id, category]),
  );
  const selected = categories.get(current.category);
  // Only the chosen category's field filters apply: the form may still send
  // those of the category picked before.
  const fieldValues = Object.fromEntries(
    (selected?.fields ?? []).flatMap((field) =>
      current.fieldValues[field.id]
        ? [[field.id, current.fieldValues[field.id]]]
        : [],
    ),
  );
  const [items, options] = await Promise.all([
    browseInventory(ctx, {
      search: current.q,
      categoryId: current.category || undefined,
      fieldValues,
      archived: current.archived,
      lowStock: current.lowStock,
    }),
    selected ? fieldValueOptions(ctx, selected.id) : {},
  ]);
  const filtered =
    current.q ||
    current.category ||
    Object.keys(fieldValues).length ||
    // Archived and running low: neither message alone is right.
    (current.archived && current.lowStock);

  return (
    <>
      <InventoryFilters
        key={JSON.stringify(current)}
        current={{ ...current, fieldValues }}
        // The archived view can also narrow to an archived category.
        categories={current.archived ? [...active, ...archived] : active}
        fields={selected?.fields ?? []}
        options={options}
      />
      {items.length ? (
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <InventoryItem
              key={item.id}
              item={item}
              category={categories.get(item.category.id)!}
            />
          ))}
        </ul>
      ) : (
        <EmptyInventory
          archived={current.archived}
          lowStock={current.lowStock}
          filtered={Boolean(filtered)}
        />
      )}
    </>
  );
}

function InventoryItem({
  item,
  category,
}: {
  item: Awaited<ReturnType<typeof browseInventory>>[number];
  category: Category;
}) {
  const t = useTranslations("Inventory");
  const onHand = (quantity: number) =>
    t("onHand", { quantity: t(`units.${item.unit}`, { count: quantity }) });
  const [only] = item.variants;
  // An item without variations shows its details as its own.
  const simple = !item.hasVariations;

  return (
    <li className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link
          href={`/inventory/items/${item.id}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {item.name}
        </Link>
        <span className="text-sm text-muted-foreground">
          {category.name}
          {(item.archived || item.category.archived) && ` · ${t("archived")}`}
        </span>
      </div>
      {simple ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FieldValues fields={category.fields} values={only.fieldValues} />
          <span className="flex items-center gap-2 text-sm">
            {only.lowStock && <LowStockBadge />}
            {onHand(only.onHand)}
          </span>
        </div>
      ) : (
        <ul className="flex flex-col divide-y">
          {item.variants.map((variant) => (
            <li
              key={variant.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <div className="flex flex-col gap-1">
                <span>
                  {variant.name || t("unnamed")}
                  {variant.archived && (
                    <span className="text-sm text-muted-foreground">
                      {" "}
                      · {t("archived")}
                    </span>
                  )}
                </span>
                <FieldValues
                  fields={category.fields}
                  values={variant.fieldValues}
                />
              </div>
              <span className="flex items-center gap-2 text-sm">
                {variant.lowStock && <LowStockBadge />}
                {onHand(variant.onHand)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function EmptyInventory({
  archived,
  lowStock,
  filtered,
}: {
  archived: boolean;
  lowStock: boolean;
  filtered: boolean;
}) {
  const t = useTranslations("Inventory");
  return (
    <p className="text-muted-foreground">
      {filtered
        ? t("noMatches")
        : archived
          ? t("noArchived")
          : lowStock
            ? t("noLowStock")
            : t("empty")}
    </p>
  );
}
