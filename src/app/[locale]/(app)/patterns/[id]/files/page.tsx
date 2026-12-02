import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { AttachmentsEditor } from "@/components/patterns/attachments-editor";
import { getAttachments } from "@/server/patterns/attachments";
import { getPattern } from "@/server/patterns/patterns";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Patterns.files");
  return { title: t("editTitle") };
}

export default function PatternFilesPage({
  params,
}: PageProps<"/[locale]/patterns/[id]/files">) {
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Suspense>
        <PatternFiles params={params} />
      </Suspense>
    </main>
  );
}

async function PatternFiles({ params }: { params: Promise<{ id: string }> }) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Patterns"),
    requireWorkspaceContext(),
    params,
  ]);
  const [pattern, attachments] = await Promise.all([
    getPattern(ctx, id),
    getAttachments(ctx, id),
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
          {t("files.editTitle")}
        </h1>
        <p className="text-muted-foreground">{pattern.name}</p>
      </div>
      <p className="text-sm text-muted-foreground">{t("files.intro")}</p>
      <AttachmentsEditor patternId={pattern.id} attachments={attachments} />
    </>
  );
}
