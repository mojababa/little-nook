import { useFormatter, useTranslations } from "next-intl";

import type { PatternPart, PatternRow } from "@/server/patterns/instructions";

/** A part's name, with how many to make when more than one. */
export function PartHeading({
  part,
  as: Heading = "h3",
}: {
  part: Pick<PatternPart, "name" | "repeatCount">;
  as?: "h2" | "h3";
}) {
  const t = useTranslations("Patterns.instructions");
  return (
    <Heading className="flex flex-wrap items-baseline gap-x-2 font-semibold">
      <span className="break-words">{part.name}</span>
      {part.repeatCount > 1 && (
        <span className="text-sm font-normal text-muted-foreground">
          {t("make", { count: part.repeatCount })}
        </span>
      )}
    </Heading>
  );
}

/** A row's number, instruction, stitch count and note. */
export function RowText({ row }: { row: PatternRow }) {
  const t = useTranslations("Patterns.instructions");
  const format = useFormatter();
  return (
    <>
      <span
        aria-hidden
        className="w-8 shrink-0 text-right text-muted-foreground tabular-nums"
      >
        {format.number(row.number)}.
      </span>
      <span className="sr-only">{t("row", { number: row.number })}:</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words whitespace-pre-wrap">
          {row.instruction}
          {row.stitchCount !== null && (
            <>
              {" "}
              <span aria-hidden className="text-muted-foreground tabular-nums">
                ({format.number(row.stitchCount)})
              </span>
              <span className="sr-only">
                {t("stitches", { count: row.stitchCount })}
              </span>
            </>
          )}
        </span>
        {row.note && (
          <span className="text-sm break-words whitespace-pre-wrap text-muted-foreground">
            {row.note}
          </span>
        )}
      </span>
    </>
  );
}

/** A pattern's written instructions, row by row, grouped by part. */
export function InstructionsView({ parts }: { parts: PatternPart[] }) {
  return (
    <div className="flex flex-col gap-5">
      {parts.map((part) => (
        <section key={part.id} className="flex flex-col gap-2">
          <PartHeading part={part} />
          {part.rows.length > 0 && (
            <ol className="flex flex-col gap-1.5">
              {part.rows.map((row) => (
                <li key={row.id} className="flex gap-3">
                  <RowText row={row} />
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}
