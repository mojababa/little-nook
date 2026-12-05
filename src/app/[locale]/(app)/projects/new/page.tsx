import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { ProjectForm } from "@/components/projects/project-form";
import { getWorkspace } from "@/server/accounts/workspaces";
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

/** The form, with the pattern from `?pattern=` picked, if any. */
async function NewProject({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, params] = await Promise.all([
    requireWorkspaceContext(),
    searchParams,
  ]);
  const [patterns, workspace] = await Promise.all([
    browsePatterns(ctx),
    getWorkspace(ctx),
  ]);
  const pattern = params.pattern;
  return (
    <ProjectForm
      patterns={patterns.map(({ id, name }) => ({ id, name }))}
      patternId={typeof pattern === "string" ? pattern : ""}
      currency={workspace.currency}
    />
  );
}
