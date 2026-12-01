import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PatternForm } from "@/components/patterns/pattern-form";
import { PatternLifecycleButtons } from "@/components/patterns/pattern-lifecycle-buttons";
import { getPattern } from "@/server/patterns/patterns";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Patterns.pattern");
  return { title: t("editTitle") };
}

export default function EditPatternPage({
  params,
}: PageProps<"/[locale]/patterns/[id]/edit">) {
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Suspense>
        <EditPattern params={params} />
      </Suspense>
    </main>
  );
}

async function EditPattern({ params }: { params: Promise<{ id: string }> }) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Patterns"),
    requireWorkspaceContext(),
    params,
  ]);
  const pattern = await getPattern(ctx, id);
  if (!pattern) notFound();

  return (
    <>
      <Link
        href={`/patterns/${pattern.id}`}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("pattern.backToPattern")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t("pattern.editTitle")}
      </h1>
      <PatternForm pattern={pattern} />
      <section className="flex flex-col gap-3 border-t pt-6">
        <p className="text-sm text-muted-foreground">{t("lifecycle.hint")}</p>
        <PatternLifecycleButtons id={pattern.id} archived={pattern.archived} />
      </section>
    </>
  );
}
