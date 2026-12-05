import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PdfViewer } from "@/components/patterns/pdf-viewer";
import { RowCounter } from "@/components/projects/progress-tracker";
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

/**
 * One of the project's PDFs, to read in the app. A project without written
 * rows is followed from its PDF: its row counter and notes stay at hand
 * beside it, or below it on narrow screens.
 */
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
      {project.progress.rows === 0 ? (
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <PdfViewer
            src={fileUrl(pdf.id)}
            downloadHref={fileUrl(pdf.id, { download: true })}
          />
          {/* Above the tab bar phones show at the bottom. */}
          <aside className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 flex flex-col gap-3 bg-background pt-2 md:bottom-0 lg:top-6 lg:bottom-auto lg:pt-0">
            <RowCounter
              projectId={project.id}
              count={project.rowCounter}
              compact
            />
            {project.notes && (
              <section className="hidden flex-col gap-1 rounded-lg border px-4 py-3 lg:flex">
                <h2 className="font-semibold">{t("notes")}</h2>
                <p className="text-sm whitespace-pre-wrap">{project.notes}</p>
              </section>
            )}
          </aside>
        </div>
      ) : (
        <PdfViewer
          src={fileUrl(pdf.id)}
          downloadHref={fileUrl(pdf.id, { download: true })}
        />
      )}
    </>
  );
}
