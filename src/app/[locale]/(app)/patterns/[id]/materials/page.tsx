import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { MaterialsEditor } from "@/components/patterns/materials-editor";
import {
  getMaterialChoices,
  getMaterialSlots,
} from "@/server/patterns/materials";
import { getPattern } from "@/server/patterns/patterns";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Patterns.materials");
  return { title: t("editTitle") };
}

export default function EditMaterialsPage({
  params,
}: PageProps<"/[locale]/patterns/[id]/materials">) {
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Suspense>
        <EditMaterials params={params} />
      </Suspense>
    </main>
  );
}

async function EditMaterials({ params }: { params: Promise<{ id: string }> }) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Patterns"),
    requireWorkspaceContext(),
    params,
  ]);
  const [pattern, slots, choices] = await Promise.all([
    getPattern(ctx, id),
    getMaterialSlots(ctx, id),
    getMaterialChoices(ctx),
  ]);
  if (!pattern) notFound();

  return (
    <>
      <Link
        href={`/patterns/${pattern.id}`}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("pattern.backToPattern")}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("materials.editTitle")}
        </h1>
        <p className="text-muted-foreground">{pattern.name}</p>
      </div>
      <p className="text-sm text-muted-foreground">{t("materials.intro")}</p>
      <MaterialsEditor patternId={pattern.id} slots={slots} choices={choices} />
    </>
  );
}
