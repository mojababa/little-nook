import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PdfViewer } from "@/components/patterns/pdf-viewer";
import { fileUrl } from "@/lib/files";
import { getAttachments } from "@/server/patterns/attachments";
import { getPattern } from "@/server/patterns/patterns";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Patterns.files");
  return { title: t("title") };
}

export default function PatternPdfPage({
  params,
}: PageProps<"/[locale]/patterns/[id]/files/[fileId]">) {
  return (
    <main className="flex flex-col gap-4">
      <Suspense>
        <PatternPdf params={params} />
      </Suspense>
    </main>
  );
}

/** One of the pattern's PDFs, to read in the app. */
async function PatternPdf({
  params,
}: {
  params: Promise<{ id: string; fileId: string }>;
}) {
  const [t, ctx, { id, fileId }] = await Promise.all([
    getTranslations("Patterns.pattern"),
    requireWorkspaceContext(),
    params,
  ]);
  const [pattern, attachments] = await Promise.all([
    getPattern(ctx, id),
    getAttachments(ctx, id),
  ]);
  const pdf = attachments.find(
    (attachment) => attachment.id === fileId && attachment.kind === "pdf",
  );
  if (!pattern || !pdf) notFound();

  return (
    <>
      <Link
        href={`/patterns/${pattern.id}`}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToPattern")}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight break-words">
          {pdf.name}
        </h1>
        <p className="text-muted-foreground">{pattern.name}</p>
      </div>
      <PdfViewer
        src={fileUrl(pdf.id)}
        downloadHref={fileUrl(pdf.id, { download: true })}
      />
    </>
  );
}
