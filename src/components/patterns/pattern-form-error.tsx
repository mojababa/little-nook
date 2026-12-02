"use client";

import { useTranslations } from "next-intl";

import type { PatternError } from "@/app/[locale]/(app)/patterns/errors";
import { fileKinds, megabytes } from "@/lib/files";

/** The size limits the upload refusals name. */
export const fileLimits = {
  pdfMb: megabytes(fileKinds.pdf.maxBytes),
  imageMb: megabytes(fileKinds.image.maxBytes),
};

/** Why a pattern form was refused, if it was. */
export function PatternFormError({ code }: { code: PatternError | null }) {
  const t = useTranslations("Patterns.errors");
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(code, fileLimits)}
    </p>
  );
}
