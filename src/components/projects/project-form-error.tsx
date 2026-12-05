"use client";

import { useTranslations } from "next-intl";

import type { ProjectError } from "@/app/[locale]/(app)/projects/errors";
import { fileLimits } from "@/lib/files";

/** Why a project form was refused, if it was. */
export function ProjectFormError({ code }: { code: ProjectError | null }) {
  const t = useTranslations("Projects.errors");
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(code, fileLimits)}
    </p>
  );
}
