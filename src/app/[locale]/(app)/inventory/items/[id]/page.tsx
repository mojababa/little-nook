import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FieldValues } from "@/components/inventory/field-values";
import { ItemForm } from "@/components/inventory/item-form";
import { LifecycleButtons } from "@/components/inventory/lifecycle-buttons";
import { VariantForm } from "@/components/inventory/variant-form";
import {
  StockSummary,
  VariantStock,
} from "@/components/inventory/variant-stock";
import type { Currency } from "@/lib/currencies";
import { getWorkspace } from "@/server/accounts/workspaces";
import { fieldValueOptions } from "@/server/inventory/browse";
import { getItem, takesNewStock, type Item } from "@/server/inventory/items";
import { listVariantTransactions } from "@/server/ledger/transactions";
import { getReservations } from "@/server/projects/materials";
import { requireWorkspaceContext } from "@/server/session";

import { itemLifecycleAction, variantLifecycleAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.inventory");
  return { title: t("title") };
}

export default function ItemPage({
  params,
}: PageProps<"/[locale]/inventory/items/[id]">) {
  const t = useTranslations("Inventory.item");
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Link
        href="/inventory"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToInventory")}
      </Link>
      <Suspense>
        <ItemDetails params={params} />
      </Suspense>
    </main>
  );
}

async function ItemDetails({ params }: { params: Promise<{ id: string }> }) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Inventory"),
    requireWorkspaceContext(),
    params,
  ]);
  const item = await getItem(ctx, id);
  if (!item) notFound();
  const [only] = item.variants;
  // An item without variations edits its details and stock as its own.
  const simple = item.variants.length === 1 && !only.name;
  const [suggestions, workspace, history, reservations] = await Promise.all([
    fieldValueOptions(ctx, item.category.id),
    getWorkspace(ctx),
    simple ? listVariantTransactions(ctx, only.id) : [],
    simple ? getReservations(ctx, only.id) : [],
  ]);

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{item.name}</h1>
        <p className="text-muted-foreground">
          {item.category.name} ·{" "}
          {t("onHand", {
            quantity: t(`units.${item.unit}`, {
              count: item.variants
                .filter((variant) => !variant.archived)
                .reduce((sum, variant) => sum + variant.onHand, 0),
            }),
          })}
        </p>
      </div>
      {item.archived && <Notice>{t("item.archivedNotice")}</Notice>}
      {item.category.archived && (
        <Notice>{t("item.categoryArchivedNotice")}</Notice>
      )}

      {simple && (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("stock.title")}
          </h2>
          <VariantStock
            variant={only}
            unit={item.unit}
            currency={workspace.currency}
            categoryDefault={item.category.defaultLowStockThreshold}
            active={takesNewStock(item, only)}
            reservations={reservations}
            history={history}
          />
        </section>
      )}

      <section className="flex flex-col gap-4">
        <ItemForm mode="edit" item={item} />
      </section>

      {simple && item.category.fields.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("item.details")}
          </h2>
          <VariantForm
            target={{ variantId: only.id }}
            fields={item.category.fields}
            suggestions={suggestions}
            named={false}
            defaults={only}
          />
        </section>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("variants.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("variants.intro")}</p>
        </div>
        {!simple && (
          <VariantList
            item={item}
            suggestions={suggestions}
            currency={workspace.currency}
          />
        )}
        {!item.archived && (
          <div className="rounded-lg border p-4">
            <VariantForm
              target={{ itemId: item.id }}
              fields={item.category.fields}
              suggestions={suggestions}
              defaults={{ name: "", fieldValues: only.fieldValues }}
            />
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 border-t pt-6">
        <p className="text-sm text-muted-foreground">{t("lifecycle.hint")}</p>
        <LifecycleButtons
          id={item.id}
          archived={item.archived}
          action={itemLifecycleAction}
          confirmDelete={t("lifecycle.confirmDeleteItem")}
        />
      </section>
    </>
  );
}

function VariantList({
  item,
  suggestions,
  currency,
}: {
  item: Item;
  suggestions: Record<string, string[]>;
  currency: Currency;
}) {
  const t = useTranslations("Inventory");
  return (
    <ul className="flex flex-col gap-3">
      {item.variants.map((variant) => (
        <li
          key={variant.id}
          className="flex flex-col gap-2 rounded-lg border p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-medium">
              {variant.name || t("unnamed")}
              {variant.archived && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · {t("archived")}
                </span>
              )}
            </span>
            <Link
              href={`/inventory/variants/${variant.id}`}
              className="text-sm underline-offset-4 hover:underline"
            >
              {t("stock.stockAndHistory")}
            </Link>
          </div>
          <StockSummary
            variant={variant}
            unit={item.unit}
            currency={currency}
          />
          <FieldValues
            fields={item.category.fields}
            values={variant.fieldValues}
          />
          <details className="group">
            <summary className="cursor-pointer text-sm underline-offset-4 hover:underline">
              {t("variants.edit")}
            </summary>
            <div className="flex flex-col gap-4 pt-4">
              <VariantForm
                target={{ variantId: variant.id }}
                fields={item.category.fields}
                suggestions={suggestions}
                defaults={variant}
              />
              <LifecycleButtons
                id={variant.id}
                archived={variant.archived}
                action={variantLifecycleAction}
                confirmDelete={t("lifecycle.confirmDeleteVariant")}
                size="sm"
              />
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border bg-muted px-4 py-3 text-sm">{children}</p>
  );
}
