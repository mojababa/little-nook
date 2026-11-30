import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { CategoryForm } from "@/components/inventory/category-form";
import { LifecycleButtons } from "@/components/inventory/lifecycle-buttons";
import { getCategory } from "@/server/inventory/categories";
import { requireWorkspaceContext } from "@/server/session";

import { categoryLifecycleAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory.categoryPage");
  return { title: t("editTitle") };
}

export default function CategoryPage({
  params,
}: PageProps<"/[locale]/inventory/categories/[id]">) {
  const t = useTranslations("Inventory.categoryPage");
  return (
    <main className="flex max-w-xl flex-col gap-6">
      <Link
        href="/inventory/categories"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToCategories")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t("editTitle")}
      </h1>
      <Suspense>
        <EditCategory params={params} />
      </Suspense>
    </main>
  );
}

async function EditCategory({ params }: { params: Promise<{ id: string }> }) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Inventory"),
    requireWorkspaceContext(),
    params,
  ]);
  const category = await getCategory(ctx, id);
  if (!category) notFound();

  return (
    <>
      {category.archived && (
        <p className="rounded-lg border bg-muted px-4 py-3 text-sm">
          {t("categoryPage.archivedNotice")}
        </p>
      )}
      <CategoryForm key={JSON.stringify(category)} category={category} />
      <section className="flex flex-col gap-3 border-t pt-6">
        <p className="text-sm text-muted-foreground">{t("lifecycle.hint")}</p>
        <LifecycleButtons
          id={category.id}
          archived={category.archived}
          action={categoryLifecycleAction}
          confirmDelete={t("lifecycle.confirmDeleteCategory")}
        />
      </section>
    </>
  );
}
