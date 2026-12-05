import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { StoredImage } from "@/components/app/stored-image";
import { InstructionsView } from "@/components/patterns/instructions-view";
import { MaterialsList } from "@/components/patterns/materials-list";
import { PatternFacts } from "@/components/patterns/pattern-facts";
import { PatternFiles } from "@/components/patterns/pattern-files";
import { PatternViewer } from "@/components/patterns/pattern-viewer";
import { buttonVariants } from "@/components/ui/button";
import { embedUrl, linkSite } from "@/lib/pattern-links";
import { getAttachments } from "@/server/patterns/attachments";
import { getInstructions } from "@/server/patterns/instructions";
import { getMaterialSlots } from "@/server/patterns/materials";
import { getPattern } from "@/server/patterns/patterns";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.patterns");
  return { title: t("title") };
}

export default function PatternPage({
  params,
}: PageProps<"/[locale]/patterns/[id]">) {
  const t = useTranslations("Patterns.pattern");
  return (
    <main className="flex flex-col gap-6">
      <Link
        href="/patterns"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToPatterns")}
      </Link>
      <Suspense>
        <PatternDetails params={params} />
      </Suspense>
    </main>
  );
}

async function PatternDetails({ params }: { params: Promise<{ id: string }> }) {
  const [t, tMaterials, tInstructions, tFiles, ctx, { id }] = await Promise.all(
    [
      getTranslations("Patterns.pattern"),
      getTranslations("Patterns.materials"),
      getTranslations("Patterns.instructions"),
      getTranslations("Patterns.files"),
      requireWorkspaceContext(),
      params,
    ],
  );
  const [pattern, slots, parts, attachments] = await Promise.all([
    getPattern(ctx, id),
    getMaterialSlots(ctx, id),
    getInstructions(ctx, id),
    getAttachments(ctx, id),
  ]);
  if (!pattern) notFound();
  const cover = attachments.find((attachment) => attachment.cover);

  return (
    <PatternViewer
      links={pattern.links.map((link) => ({
        id: link.id,
        url: link.url,
        title: link.label || linkSite(link.url),
        embed: embedUrl(link.url),
      }))}
    >
      {cover && (
        <StoredImage
          fileId={cover.id}
          alt={tFiles("coverOf", { name: pattern.name })}
          className="max-h-80 w-full rounded-lg border object-cover"
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {pattern.name}
          </h1>
          <PatternFacts pattern={pattern} />
        </div>
        <div className="flex flex-wrap gap-2">
          {!pattern.archived && (
            <Link
              href={`/projects/new?pattern=${pattern.id}`}
              className={buttonVariants()}
            >
              {t("startProject")}
            </Link>
          )}
          <Link
            href={`/patterns/${pattern.id}/edit`}
            className={buttonVariants({ variant: "outline" })}
          >
            {t("edit")}
          </Link>
        </div>
      </div>
      {pattern.archived && (
        <p className="rounded-lg border bg-muted px-4 py-3 text-sm">
          {t("archivedNotice")}
        </p>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {t("overview")}
        </h2>
        {pattern.overview ? (
          <p className="whitespace-pre-wrap">{pattern.overview}</p>
        ) : (
          <p className="text-muted-foreground">{t("noOverview")}</p>
        )}
      </section>
      <section aria-label={tMaterials("title")} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">
            {tMaterials("title")}
          </h2>
          <Link
            href={`/patterns/${pattern.id}/materials`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {slots.length ? tMaterials("edit") : tMaterials("list")}
          </Link>
        </div>
        {slots.length ? (
          <MaterialsList slots={slots} />
        ) : (
          <p className="text-muted-foreground">{tMaterials("none")}</p>
        )}
      </section>
      <section
        aria-label={tInstructions("title")}
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">
            {tInstructions("title")}
          </h2>
          <Link
            href={`/patterns/${pattern.id}/instructions`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {parts.length ? tInstructions("edit") : tInstructions("write")}
          </Link>
        </div>
        {parts.length ? (
          <InstructionsView parts={parts} />
        ) : (
          <p className="text-muted-foreground">{tInstructions("none")}</p>
        )}
      </section>
      <PatternFiles patternId={pattern.id} attachments={attachments} />
    </PatternViewer>
  );
}
