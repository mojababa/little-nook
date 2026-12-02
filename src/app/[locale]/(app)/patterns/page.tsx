import { Image as ImageIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import {
  PatternFilters,
  type PatternSearchParams,
} from "@/components/patterns/pattern-filters";
import { PatternFacts } from "@/components/patterns/pattern-facts";
import { buttonVariants } from "@/components/ui/button";
import { browsePatterns, type BrowsedPattern } from "@/server/patterns/browse";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.patterns");
  return { title: t("title") };
}

type SearchParams = Record<string, string | string[] | undefined>;

function parseSearchParams(params: SearchParams): PatternSearchParams {
  const one = (value: SearchParams[string]) =>
    (Array.isArray(value) ? value[0] : value) ?? "";
  return {
    q: one(params.q),
    content: one(params.content),
    archived: one(params.archived) === "1",
  };
}

export default function PatternsPage({
  searchParams,
}: PageProps<"/[locale]/patterns">) {
  const t = useTranslations();
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("AppPages.patterns.title")}
        </h1>
        <Link href="/patterns/new" className={buttonVariants()}>
          {t("Patterns.newPattern")}
        </Link>
      </div>
      <Suspense>
        <Patterns searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Patterns({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [t, ctx, params] = await Promise.all([
    getTranslations("Patterns"),
    requireWorkspaceContext(),
    searchParams,
  ]);
  const current = parseSearchParams(params);
  const patterns = await browsePatterns(ctx, {
    search: current.q,
    contentType: current.content,
    archived: current.archived,
  });

  return (
    <>
      <PatternFilters key={JSON.stringify(current)} current={current} />
      {patterns.length ? (
        <ul className="flex flex-col gap-3">
          {patterns.map((pattern) => (
            <PatternEntry key={pattern.id} pattern={pattern} />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          {current.q || current.content
            ? t("noMatches")
            : current.archived
              ? t("noArchived")
              : t("empty")}
        </p>
      )}
    </>
  );
}

function PatternEntry({ pattern }: { pattern: BrowsedPattern }) {
  const t = useTranslations("Patterns");
  return (
    <li className="flex items-start gap-3 rounded-lg border p-3 sm:p-4">
      {pattern.coverId ? (
        // Served by our own route, which redirects to storage: next/image
        // can't optimise it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/files/${pattern.coverId}`}
          alt=""
          loading="lazy"
          className="size-16 shrink-0 rounded-md border object-cover"
        />
      ) : (
        <span className="flex size-16 shrink-0 items-center justify-center rounded-md border bg-muted">
          <ImageIcon aria-hidden className="size-6 text-muted-foreground" />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Link
            href={`/patterns/${pattern.id}`}
            className="font-medium underline-offset-4 hover:underline"
          >
            {pattern.name}
          </Link>
          <span className="text-sm text-muted-foreground">
            {[
              ...pattern.contents.map((type) => t(`contentTypes.${type}`)),
              ...(pattern.archived ? [t("archived")] : []),
            ].join(" · ")}
          </span>
        </div>
        <PatternFacts pattern={pattern} />
      </div>
    </li>
  );
}
