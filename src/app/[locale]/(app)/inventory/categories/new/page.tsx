import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { SessionGate } from "@/components/app/session-gate";
import { CategoryForm } from "@/components/inventory/category-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Inventory.categoryPage");
  return { title: t("newTitle") };
}

export default function NewCategoryPage() {
  const t = useTranslations("Inventory.categoryPage");
  return (
    <main className="flex max-w-xl flex-col gap-6">
      <Link
        href="/inventory/categories"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToCategories")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t("newTitle")}</h1>
      <Suspense>
        <SessionGate>
          <CategoryForm />
        </SessionGate>
      </Suspense>
    </main>
  );
}
