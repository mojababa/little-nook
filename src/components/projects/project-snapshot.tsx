import { useTranslations } from "next-intl";

import { AttachmentLists } from "@/components/patterns/pattern-files";
import {
  loopLabels,
  parseCrochetRow,
  stitchLabel,
} from "@/lib/notation/crochet";
import type { Terminology } from "@/lib/notation/terminology";
import type {
  ProjectAttachment,
  ProjectPart,
} from "@/server/projects/projects";

import type { TrackedPart } from "./progress-tracker";

/**
 * The project's part instances as the progress tracker shows them: each
 * row's stitch tokens read in the user's `terminology`, and each part
 * named by `instanceName` (Arm #2 for the second of two arms).
 */
export function trackedParts(
  parts: ProjectPart[],
  terminology: Terminology,
  instanceName: (name: string, number: number) => string,
): TrackedPart[] {
  return parts.map((part) => ({
    id: part.id,
    name:
      part.instance === null
        ? part.name
        : instanceName(part.name, part.instance),
    progress: part.progress,
    rows: part.rows.map((row) => {
      const parsed = parseCrochetRow(row.instruction, terminology);
      return {
        ...row,
        parsed: parsed.status === "parsed",
        tokens:
          parsed.status === "parsed"
            ? parsed.tokens.map((token) => ({
                label: [
                  stitchLabel(token, terminology),
                  token.loop && loopLabels[token.loop],
                ]
                  .filter(Boolean)
                  .join(" "),
                empty: token.count === 0,
              }))
            : parsed.tokens.map((word) => ({ label: word.text, empty: false })),
      };
    }),
  }));
}

/**
 * The project's copies of its pattern's PDFs, each opening in the app's
 * viewer, and images.
 */
export function ProjectFiles({
  projectId,
  attachments,
}: {
  projectId: string;
  attachments: ProjectAttachment[];
}) {
  const t = useTranslations("Projects.project");
  return (
    <section aria-label={t("files")} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold tracking-tight">{t("files")}</h2>
      <AttachmentLists
        attachments={attachments}
        pdfHref={(id) => `/projects/${projectId}/files/${id}`}
      />
    </section>
  );
}
