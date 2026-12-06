import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { StoredImage } from "@/components/app/stored-image";
import { PatternViewer } from "@/components/patterns/pattern-viewer";
import {
  ProjectLifecycleButtons,
  ProjectMove,
} from "@/components/projects/project-actions";
import {
  ProgressTracker,
  RowCounter,
} from "@/components/projects/progress-tracker";
import { ProjectConsumption } from "@/components/projects/project-consumption";
import { ProjectMaterials } from "@/components/projects/project-materials";
import { ProjectPhotos } from "@/components/projects/project-photos";
import {
  ProjectFiles,
  trackedParts,
} from "@/components/projects/project-snapshot";
import { WorkTimer } from "@/components/projects/work-timer";
import { buttonVariants } from "@/components/ui/button";
import { startOfDay } from "@/lib/dates";
import { embedUrl, linkSite } from "@/lib/pattern-links";
import { fromMinorUnits, moneyFormat } from "@/lib/money";
import { isFinished, reserves } from "@/lib/projects";
import { getStitchTerminology } from "@/server/accounts/preferences";
import { getWorkspace } from "@/server/accounts/workspaces";
import {
  getProjectMaterials,
  getVariantChoices,
} from "@/server/projects/materials";
import { getProjectConsumption } from "@/server/projects/consumption";
import { getProject } from "@/server/projects/projects";
import { getProjectSale } from "@/server/projects/sales";
import { getWorkTime, runningTimer } from "@/server/projects/work-sessions";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.projects");
  return { title: t("title") };
}

export default function ProjectPage({
  params,
}: PageProps<"/[locale]/projects/[id]">) {
  const t = useTranslations("Projects.project");
  return (
    <main className="flex flex-col gap-6">
      <Link
        href="/projects"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToProjects")}
      </Link>
      <Suspense>
        <ProjectDetails params={params} />
      </Suspense>
    </main>
  );
}

async function ProjectDetails({ params }: { params: Promise<{ id: string }> }) {
  const [t, tFiles, format, ctx, { id }] = await Promise.all([
    getTranslations("Projects"),
    getTranslations("Patterns.files"),
    getFormatter(),
    requireWorkspaceContext(),
    params,
  ]);
  const [
    project,
    workspace,
    terminology,
    workTime,
    running,
    materials,
    choices,
    consumption,
    sale,
  ] = await Promise.all([
    getProject(ctx, id),
    getWorkspace(ctx),
    getStitchTerminology(ctx),
    getWorkTime(ctx, id),
    runningTimer(ctx),
    getProjectMaterials(ctx, id),
    getVariantChoices(ctx),
    getProjectConsumption(ctx, id),
    getProjectSale(ctx, id),
  ]);
  if (!project || !workTime) notFound();
  // The maker's own cover photo, else the pattern's cover.
  const cover =
    project.photos.find((photo) => photo.cover) ??
    project.attachments.find((attachment) => attachment.cover);
  const commission = [
    project.clientName && {
      term: t("project.client"),
      value: project.clientName,
    },
    project.dueDate && {
      term: t("project.due"),
      value: format.dateTime(startOfDay(project.dueDate), {
        dateStyle: "long",
        timeZone: "UTC",
      }),
    },
    project.agreedPrice !== null && {
      term: t("project.price"),
      value: format.number(
        fromMinorUnits(project.agreedPrice, workspace.currency),
        moneyFormat(workspace.currency),
      ),
    },
    sale && {
      term: t("project.sold"),
      value: t("project.soldValue", {
        price: format.number(
          fromMinorUnits(sale.amount, workspace.currency),
          moneyFormat(workspace.currency),
        ),
        date: format.dateTime(startOfDay(sale.date), {
          dateStyle: "long",
          timeZone: "UTC",
        }),
      }),
    },
    sale?.buyer && { term: t("project.soldTo"), value: sale.buyer },
  ].filter((fact) => !!fact);

  return (
    <PatternViewer
      links={project.links.map((link) => ({
        id: link.id,
        url: link.url,
        title: link.label || linkSite(link.url),
        embed: embedUrl(link.url),
      }))}
    >
      {cover && (
        <StoredImage
          fileId={cover.id}
          alt={tFiles("coverOf", { name: project.name })}
          className="max-h-80 w-full rounded-lg border object-cover"
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {project.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t(`statuses.${project.status}`)}
            {" · "}
            {project.pattern ? (
              <>
                {t("project.fromPattern")}{" "}
                <Link
                  href={`/patterns/${project.pattern.id}`}
                  className="underline underline-offset-4"
                >
                  {project.pattern.name}
                </Link>
                {project.pattern.archived &&
                  ` (${t("project.archivedPattern")})`}
              </>
            ) : (
              t("project.freeformWork")
            )}
            {project.offer && (
              <>
                {" · "}
                {t("project.forOffer")}{" "}
                <Link
                  href={`/offers/${project.offer.id}`}
                  className="underline underline-offset-4"
                >
                  {project.offer.name}
                </Link>
                {project.offer.archived && ` (${t("project.archivedOffer")})`}
              </>
            )}
          </p>
        </div>
        <Link
          href={`/projects/${project.id}/edit`}
          className={buttonVariants({ variant: "outline" })}
        >
          {t("project.edit")}
        </Link>
      </div>
      <ProjectMove
        id={project.id}
        name={project.name}
        status={project.status}
      />
      {project.progress.rows === 0 && (
        <RowCounter projectId={project.id} count={project.rowCounter} />
      )}
      <WorkTimer
        projectId={project.id}
        sessions={workTime.sessions}
        totalMs={workTime.totalMs}
        running={running}
      />
      {commission.length > 0 && (
        <dl className="grid gap-x-6 gap-y-1 rounded-lg border px-4 py-3 sm:grid-cols-[auto_1fr]">
          {commission.map((fact) => (
            <div key={fact.term} className="contents">
              <dt className="text-sm text-muted-foreground">{fact.term}</dt>
              <dd className="mb-2 break-words sm:mb-0">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <ProjectMaterials
        projectId={project.id}
        materials={materials}
        choices={choices}
        reserving={reserves(project.status)}
        finished={isFinished(project.status)}
      />
      {isFinished(project.status) && (
        <ProjectConsumption
          consumption={consumption}
          currency={workspace.currency}
        />
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {t("project.notes")}
        </h2>
        {project.notes ? (
          <p className="whitespace-pre-wrap">{project.notes}</p>
        ) : (
          <p className="text-muted-foreground">{t("project.noNotes")}</p>
        )}
      </section>
      {project.overview && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("project.overview")}
          </h2>
          <p className="whitespace-pre-wrap">{project.overview}</p>
        </section>
      )}
      {project.progress.rows > 0 && (
        <section
          aria-label={t("project.instructions")}
          className="flex flex-col gap-3"
        >
          <h2 className="text-lg font-semibold tracking-tight">
            {t("project.instructions")}
          </h2>
          <ProgressTracker
            parts={trackedParts(project.parts, terminology, (name, number) =>
              t("project.instance", { name, number }),
            )}
          />
        </section>
      )}
      <ProjectPhotos projectId={project.id} photos={project.photos} />
      {project.attachments.length > 0 && (
        <ProjectFiles
          projectId={project.id}
          attachments={project.attachments}
        />
      )}
      <ProjectLifecycleButtons id={project.id} />
    </PatternViewer>
  );
}
