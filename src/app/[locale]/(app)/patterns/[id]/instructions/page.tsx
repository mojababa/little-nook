import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { InstructionsEditor } from "@/components/patterns/instructions-editor";
import { getStitchTerminology } from "@/server/accounts/preferences";
import { getInstructions } from "@/server/patterns/instructions";
import { getPattern } from "@/server/patterns/patterns";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Patterns.instructions");
  return { title: t("editTitle") };
}

export default function EditInstructionsPage({
  params,
}: PageProps<"/[locale]/patterns/[id]/instructions">) {
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Suspense>
        <EditInstructions params={params} />
      </Suspense>
    </main>
  );
}

async function EditInstructions({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Patterns"),
    requireWorkspaceContext(),
    params,
  ]);
  const [pattern, parts, terminology] = await Promise.all([
    getPattern(ctx, id),
    getInstructions(ctx, id),
    getStitchTerminology(ctx.db, ctx.userId),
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
          {t("instructions.editTitle")}
        </h1>
        <p className="text-muted-foreground">{pattern.name}</p>
      </div>
      <p className="text-sm text-muted-foreground">{t("instructions.intro")}</p>
      <InstructionsEditor
        patternId={pattern.id}
        parts={parts}
        terminology={terminology}
      />
    </>
  );
}
