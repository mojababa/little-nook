import { useTranslations } from "next-intl";

import { RowText } from "@/components/patterns/instructions-view";
import { AttachmentLists } from "@/components/patterns/pattern-files";
import type {
  ProjectAttachment,
  ProjectPart,
} from "@/server/projects/projects";

/** A part instance's name: Arm #2 for the second of two arms. */
export function PartInstanceName({ part }: { part: ProjectPart }) {
  const t = useTranslations("Projects.project");
  return part.instance === null
    ? part.name
    : t("instance", { name: part.name, number: part.instance });
}

/** The project's part instances, row by row. */
export function ProjectInstructions({ parts }: { parts: ProjectPart[] }) {
  return (
    <div className="flex flex-col gap-5">
      {parts.map((part) => (
        <section key={part.id} className="flex flex-col gap-2">
          <h3 className="font-semibold break-words">
            <PartInstanceName part={part} />
          </h3>
          {part.rows.length > 0 && (
            <ol className="flex flex-col gap-1.5">
              {part.rows.map((row, index) => (
                <li key={row.id} className="flex gap-3">
                  <RowText row={{ ...row, number: index + 1 }} />
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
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
