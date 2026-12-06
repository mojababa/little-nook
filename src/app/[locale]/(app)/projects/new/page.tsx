import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ProjectForm } from "@/components/projects/project-form";
import { getWorkspace } from "@/server/accounts/workspaces";
import { offerChoices } from "@/server/offers/offers";
import { browsePatterns } from "@/server/patterns/browse";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Projects.project");
  return { title: t("newTitle") };
}

export default function NewProjectPage({
  searchParams,
}: PageProps<"/[locale]/projects/new">) {
  const t = useTranslations("Projects.project");
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Link
        href="/projects"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToProjects")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t("newTitle")}</h1>
      <Suspense>
        <NewProject searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/**
 * The form, with the pattern from `?pattern=` picked, if any, or the offer
 * from `?offer=` and the pattern it is made from.
 */
async function NewProject({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, params] = await Promise.all([
    requireWorkspaceContext(),
    searchParams,
  ]);
  const [patterns, offers, workspace] = await Promise.all([
    browsePatterns(ctx),
    offerChoices(ctx),
    getWorkspace(ctx),
  ]);
  const offer = offers.find(({ id }) => id === params.offer);
  const pattern = typeof params.pattern === "string" ? params.pattern : "";
  return (
    <ProjectForm
      patterns={patterns.map(({ id, name }) => ({ id, name }))}
      patternId={offer?.patternId ?? pattern}
      offers={offers}
      offerId={offer?.id}
      currency={workspace.currency}
    />
  );
}
