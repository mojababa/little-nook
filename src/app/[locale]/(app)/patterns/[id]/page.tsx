import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PatternFacts } from "@/components/patterns/pattern-facts";
import { PatternViewer } from "@/components/patterns/pattern-viewer";
import { buttonVariants } from "@/components/ui/button";
import { embedUrl, linkSite } from "@/lib/pattern-links";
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
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Patterns.pattern"),
    requireWorkspaceContext(),
    params,
  ]);
  const pattern = await getPattern(ctx, id);
  if (!pattern) notFound();

  return (
    <PatternViewer
      links={pattern.links.map((link) => ({
        id: link.id,
        url: link.url,
        title: link.label || linkSite(link.url),
        embed: embedUrl(link.url),
      }))}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {pattern.name}
          </h1>
          <PatternFacts pattern={pattern} />
        </div>
        <Link
          href={`/patterns/${pattern.id}/edit`}
          className={buttonVariants({ variant: "outline" })}
        >
          {t("edit")}
        </Link>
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
    </PatternViewer>
  );
}
