import { FileText } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { StoredImage } from "@/components/app/stored-image";
import { buttonVariants } from "@/components/ui/button";
import { fileUrl } from "@/lib/files";
import type { PatternAttachment } from "@/server/patterns/attachments";

/**
 * A pattern's PDFs, each opening in the app's viewer, and its images, each
 * opening on its own.
 */
export function PatternFiles({
  patternId,
  attachments,
}: {
  patternId: string;
  attachments: PatternAttachment[];
}) {
  const t = useTranslations("Patterns.files");
  return (
    <section aria-label={t("title")} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">{t("title")}</h2>
        <Link
          href={`/patterns/${patternId}/files`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          {attachments.length ? t("manage") : t("add")}
        </Link>
      </div>
      {!attachments.length && (
        <p className="text-muted-foreground">{t("none")}</p>
      )}
      <AttachmentLists
        attachments={attachments}
        pdfHref={(id) => `/patterns/${patternId}/files/${id}`}
      />
    </section>
  );
}

/**
 * Attached PDFs, each opening at `pdfHref` (the app's viewer), and
 * images, each opening on its own.
 */
export function AttachmentLists({
  attachments,
  pdfHref,
}: {
  attachments: Pick<PatternAttachment, "id" | "name" | "kind">[];
  pdfHref: (fileId: string) => string;
}) {
  const t = useTranslations("Patterns.files");
  const pdfs = attachments.filter((attachment) => attachment.kind === "pdf");
  const images = attachments.filter(
    (attachment) => attachment.kind === "image",
  );
  return (
    <>
      {pdfs.length > 0 && (
        <ul className="flex flex-col gap-2">
          {pdfs.map((pdf) => (
            <li key={pdf.id}>
              <Link
                href={pdfHref(pdf.id)}
                className="flex items-center gap-3 rounded-lg border px-4 py-3 font-medium underline-offset-4 hover:underline"
              >
                <FileText aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0 truncate">{pdf.name}</span>
              </Link>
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
    </>
  );
}
