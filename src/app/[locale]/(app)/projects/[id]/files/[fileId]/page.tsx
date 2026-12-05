import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PdfViewer } from "@/components/patterns/pdf-viewer";
import { fileUrl } from "@/lib/files";
import { getProject } from "@/server/projects/projects";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Projects.project");
  return { title: t("files") };
}

export default function ProjectPdfPage({
  params,
}: PageProps<"/[locale]/projects/[id]/files/[fileId]">) {
  return (
    <main className="flex flex-col gap-4">
      <Suspense>
        <ProjectPdf params={params} />
      </Suspense>
    </main>
  );
}

/** One of the project's PDFs, to read in the app. */
async function ProjectPdf({
  params,
}: {
  params: Promise<{ id: string; fileId: string }>;
}) {
  const [t, ctx, { id, fileId }] = await Promise.all([
    getTranslations("Projects.project"),
    requireWorkspaceContext(),
    params,
  ]);
  const project = await getProject(ctx, id);
  const pdf = project?.attachments.find(
    (attachment) => attachment.id === fileId && attachment.kind === "pdf",
  );
  if (!project || !pdf) notFound();

  return (
    <>
      <Link
        href={`/projects/${project.id}`}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToProject")}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight break-words">
          {pdf.name}
        </h1>
        <p className="text-muted-foreground">{project.name}</p>
      </div>
      <PdfViewer
        src={fileUrl(pdf.id)}
        downloadHref={fileUrl(pdf.id, { download: true })}
      />
    </>
  );
}
