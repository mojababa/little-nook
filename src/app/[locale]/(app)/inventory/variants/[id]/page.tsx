import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FieldValues } from "@/components/inventory/field-values";
import { VariantStock } from "@/components/inventory/variant-stock";
import { getWorkspace } from "@/server/accounts/workspaces";
import { takesNewStock } from "@/server/inventory/items";
import { getVariant } from "@/server/inventory/variants";
import { listVariantTransactions } from "@/server/ledger/transactions";
import { getReservations } from "@/server/projects/materials";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.inventory");
  return { title: t("title") };
}

export default function VariantPage({
  params,
}: PageProps<"/[locale]/inventory/variants/[id]">) {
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
        <VariantDetails params={params} />
      </Suspense>
    </main>
  );
}

/** A variant's details, stock, transaction history and reservations. */
async function VariantDetails({ params }: { params: Promise<{ id: string }> }) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Inventory"),
    requireWorkspaceContext(),
    params,
  ]);
  const [found, history, workspace, reservations] = await Promise.all([
    getVariant(ctx, id),
    listVariantTransactions(ctx, id),
    getWorkspace(ctx),
    getReservations(ctx, id),
  ]);
  if (!found) notFound();
  const { item, variant } = found;
  const active = takesNewStock(item, variant);

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {/* An item without variations: its only variant is the item. */}
          {variant.name ||
            (item.variants.length === 1 ? item.name : t("unnamed"))}
        </h1>
        <p className="text-muted-foreground">
          <Link
            href={`/inventory/items/${item.id}`}
            className="underline-offset-4 hover:underline"
          >
            {item.name}
          </Link>{" "}
          · {item.category.name}
        </p>
        <FieldValues
          fields={item.category.fields}
          values={variant.fieldValues}
        />
      </div>
      {!active && (
        <p className="rounded-lg border bg-muted px-4 py-3 text-sm">
          {t("stock.archivedNotice")}
        </p>
      )}
      <VariantStock
        variant={variant}
        unit={item.unit}
        currency={workspace.currency}
        categoryDefault={item.category.defaultLowStockThreshold}
        active={active}
        reservations={reservations}
        history={history}
      />
    </>
  );
}
