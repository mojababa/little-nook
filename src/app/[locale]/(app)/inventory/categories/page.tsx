import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { listCategories } from "@/server/inventory/categories";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory.categoryPage");
  return { title: t("title") };
}

export default function CategoriesPage({
  searchParams,
}: PageProps<"/[locale]/inventory/categories">) {
  const t = useTranslations("Inventory");
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Link
        href="/inventory"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("item.backToInventory")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("categoryPage.title")}
        </h1>
        <Link href="/inventory/categories/new" className={buttonVariants()}>
          {t("categoryPage.new")}
        </Link>
      </div>
      <Suspense>
        <Categories searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Categories({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, ctx, params] = await Promise.all([
    getTranslations("Inventory.categoryPage"),
    requireWorkspaceContext(),
    searchParams,
  ]);
  const archived = params.archived === "1";
  const categories = await listCategories(ctx, { archived });

  return (
    <>
      {categories.length ? (
        <ul className="flex flex-col divide-y rounded-lg border">
          {categories.map((category) => (
            <li
              key={category.id}
              className="flex flex-wrap items-center justify-between gap-2 p-4"
            >
              <div className="flex flex-col gap-1">
                <Link
                  href={`/inventory/categories/${category.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {category.name}
                </Link>
                <span className="text-sm text-muted-foreground">
                  {category.fields.map(({ name }) => name).join(" · ") ||
                    t("noFields")}
                </span>
              </div>
              {!archived && (
                <Link
                  href={`/inventory?category=${category.id}`}
                  className="text-sm underline-offset-4 hover:underline"
                >
                  {t("showItems")}
                </Link>
              )}
            </li>
          ))}
        </ul>
      ) : (
        archived && <p className="text-muted-foreground">{t("noArchived")}</p>
      )}
      <Link
        href={
          archived
            ? "/inventory/categories"
            : "/inventory/categories?archived=1"
        }
        className="text-sm underline-offset-4 hover:underline"
      >
        {archived ? t("showActive") : t("showArchived")}
      </Link>
    </>
  );
}
