import { useTranslations } from "next-intl";

import type { Pattern } from "@/server/patterns/patterns";

/** A pattern's difficulty and estimated hours, those it has. */
export function PatternFacts({
  pattern,
}: {
  pattern: Pick<Pattern, "difficulty" | "estimatedHours">;
}) {
  const t = useTranslations("Patterns");
  const facts = [
    pattern.difficulty && t(`difficulties.${pattern.difficulty}`),
    pattern.estimatedHours !== null &&
      t("hours", { count: pattern.estimatedHours }),
  ].filter(Boolean);
  if (!facts.length) return null;
  return <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>;
}
