import { FileText } from "lucide-react";
import { useTranslations } from "next-intl";

import { StoredImage } from "@/components/app/stored-image";
import { RowText } from "@/components/patterns/instructions-view";
import { fileUrl } from "@/lib/files";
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

/** The project's copies of its pattern's PDFs and images. */
export function ProjectFiles({
  attachments,
}: {
  attachments: ProjectAttachment[];
}) {
  const t = useTranslations("Patterns.files");
  const tProject = useTranslations("Projects.project");
  const pdfs = attachments.filter((attachment) => attachment.kind === "pdf");
  const images = attachments.filter(
    (attachment) => attachment.kind === "image",
  );

  return (
    <section aria-label={tProject("files")} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold tracking-tight">
        {tProject("files")}
      </h2>
      {pdfs.length > 0 && (
        <ul className="flex flex-col gap-2">
          {pdfs.map((pdf) => (
            <li key={pdf.id}>
              <a
                href={fileUrl(pdf.id)}
                target="_blank"
                rel="noopener"
                className="flex items-center gap-3 rounded-lg border px-4 py-3 font-medium underline-offset-4 hover:underline"
              >
                <FileText aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0 truncate">{pdf.name}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {images.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {images.map((image) => (
            <li key={image.id}>
              <a
                href={fileUrl(image.id)}
                target="_blank"
                rel="noopener"
                aria-label={t("openImage", { name: image.name })}
                className="block"
              >
                <StoredImage
                  fileId={image.id}
                  alt={image.name}
                  loading="lazy"
                  className="aspect-square w-full rounded-lg border object-cover"
                />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
