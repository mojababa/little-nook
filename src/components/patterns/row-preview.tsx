"use client";

import { cn } from "cn";
import { TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import {
  loopLabels,
  stitchLabel,
  type ParsedRow,
} from "@/lib/notation/crochet";
import type { Terminology } from "@/lib/notation/terminology";

/** The stitches a row adds up to, and the different count expected of it. */
export type CountMismatch = { parsed: number; expected: number };

/**
 * The stitches `row` adds up to and the `expected` count, when the row was
 * read as stitches and they differ.
 */
export function countMismatch(
  row: ParsedRow,
  expected: number | null,
): CountMismatch | null {
  if (row.status !== "parsed" || expected === null) return null;
  if (row.stitchCount === expected) return null;
  return { parsed: row.stitchCount, expected };
}

/** A warning that a row's stitches don't add up to its expected count. */
export function CountMismatchWarning({
  id,
  mismatch,
  className,
}: {
  id?: string;
  mismatch: CountMismatch;
  className?: string;
}) {
  const t = useTranslations("Patterns.instructions");
  const format = useFormatter();
  return (
    <p
      id={id}
      className={cn(
        "flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400",
        className,
      )}
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      {t("mismatch", {
        parsed: format.number(mismatch.parsed),
        expected: format.number(mismatch.expected),
      })}
    </p>
  );
}

/**
 * The stitches a row's instruction reads as, one by one, and how many it
 * leaves; or that it isn't read as stitches.
 */
export function RowPreview({
  row,
  terminology,
}: {
  row: ParsedRow;
  terminology: Terminology;
}) {
  const t = useTranslations("Patterns.instructions");
  if (row.status === "unparseable") {
    return (
      <p className="text-sm text-muted-foreground">
        {row.tokens.length > 0 && t("notRead")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm text-muted-foreground">
        {t("readsAs", { count: row.stitchCount })}
      </p>
      <ol aria-label={t("preview")} className="flex flex-wrap gap-1">
        {row.tokens.map((token, index) => (
          <li
            key={index}
            className={cn(
              "rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-xs",
              // Leaves no stitch of its own (a ring, chain or slip stitch).
              token.count === 0 && "border-dashed bg-transparent",
            )}
          >
            {stitchLabel(token, terminology)}
            {token.loop && (
              <span className="ml-1 text-muted-foreground">
                {loopLabels[token.loop]}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
