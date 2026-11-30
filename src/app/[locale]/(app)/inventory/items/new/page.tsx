import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ItemForm } from "@/components/inventory/item-form";
import { buttonVariants } from "@/components/ui/button";
import { fieldValueOptions } from "@/server/inventory/browse";
import { listCategories } from "@/server/inventory/categories";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory.item");
  return { title: t("newTitle") };
}

/** Adding an item: first its category (`?category=`), then its details. */
export default function NewItemPage({
  searchParams,
}: PageProps<"/[locale]/inventory/items/new">) {
  const t = useTranslations("Inventory.item");
  return (
    <main className="flex max-w-xl flex-col gap-6">
      <Link
        href="/inventory"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToInventory")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t("newTitle")}</h1>
      <Suspense>
        <NewItem searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NewItem({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, ctx, params] = await Promise.all([
    getTranslations("Inventory"),
    requireWorkspaceContext(),
    searchParams,
  ]);
  const categories = await listCategories(ctx);
  const category = categories.find(({ id }) => id === params.category);

  if (!category) {
    return (
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {t("item.chooseCategory")}
        </h2>
        {categories.length ? (
          <ul className="flex flex-wrap gap-2">
            {categories.map(({ id, name }) => (
              <li key={id}>
                <Link
                  href={`/inventory/items/new?category=${id}`}
                  className={buttonVariants({ variant: "outline", size: "lg" })}
                >
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            {t("item.noCategories")}{" "}
            <Link
              href="/inventory/categories/new"
              className="underline underline-offset-4"
            >
              {t("categoryPage.new")}
            </Link>
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        {t("category")}: {category.name} ·{" "}
        <Link
          href="/inventory/items/new"
          className="underline underline-offset-4"
        >
          {t("item.chooseCategory")}
        </Link>
      </p>
      <ItemForm
        mode="create"
        categoryId={category.id}
        fields={category.fields}
        suggestions={await fieldValueOptions(ctx, category.id)}
      />
    </section>
  );
}
