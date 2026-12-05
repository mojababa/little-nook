"use client";

import { FileText, ImagePlus, Star, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import {
  attachmentAction,
  attachUploadAction,
  prepareAttachmentUploadAction,
  type FormState,
} from "@/app/[locale]/(app)/patterns/actions";
import type { PatternError } from "@/app/[locale]/(app)/patterns/errors";
import {
  UploadQueue,
  uploadFile,
  useUploadQueue,
} from "@/components/app/file-uploads";
import { StoredImage } from "@/components/app/stored-image";
import { Button, buttonVariants } from "@/components/ui/button";
import { acceptedTypes, fileLimits } from "@/lib/files";
import { patternAttachmentKinds } from "@/lib/patterns";
import type { PatternAttachment } from "@/server/patterns/attachments";

import { PatternFormError } from "./pattern-form-error";

const initialState: FormState = { error: null };

/**
 * A pattern's PDFs and images: add several at once, pick the cover, remove
 * one. Uploads go one after another, each listed until it is attached.
 */
export function AttachmentsEditor({
  patternId,
  attachments,
}: {
  patternId: string;
  attachments: PatternAttachment[];
}) {
  const t = useTranslations("Patterns.files");
  const tErrors = useTranslations("Patterns.errors");
  const inputId = useId();
  const { uploads, uploading, upload } = useUploadQueue<PatternError>(
    (file) =>
      uploadFile(file, patternAttachmentKinds, {
        prepare: (request) => prepareAttachmentUploadAction(patternId, request),
        record: (stored) => attachUploadAction(patternId, stored),
      }),
    "upload-failed",
  );
  const [state, act, acting] = useActionState(attachmentAction, initialState);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2 rounded-lg border border-dashed p-3 sm:p-4">
        <label
          htmlFor={inputId}
          className={buttonVariants({
            className: "self-start has-disabled:opacity-50",
          })}
        >
          <ImagePlus aria-hidden />
          {t("choose")}
        </label>
        <input
          id={inputId}
          type="file"
          multiple
          accept={acceptedTypes(patternAttachmentKinds)}
          className="sr-only"
          disabled={uploading}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            void upload(files);
          }}
        />
        <p className="text-sm text-muted-foreground">
          {t("limits", fileLimits)}
        </p>
        <UploadQueue
          uploads={uploads}
          uploadingLabel={(name) => t("uploading", { name })}
          failedLabel={(name, error) =>
            t("failed", { name, reason: tErrors(error, fileLimits) })
          }
        />
      </section>

      <PatternFormError code={state.error} />
      {attachments.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {attachments.map((attachment) => (
            <li
              key={attachment.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
            >
              <AttachmentPreview attachment={attachment} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{attachment.name}</span>
                {attachment.cover && (
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    <Star aria-hidden className="size-3.5" />
                    {t("cover")}
                  </span>
                )}
              </div>
              <form
                action={act}
                role="group"
                aria-label={t("fileActions", { name: attachment.name })}
                className="flex flex-wrap gap-2"
              >
                <input type="hidden" name="id" value={attachment.id} />
                {attachment.kind === "image" && !attachment.cover && (
                  <Button
                    type="submit"
                    name="intent"
                    value="cover"
                    variant="outline"
                    size="sm"
                    disabled={acting}
                  >
                    <Star aria-hidden />
                    {t("useAsCover")}
                  </Button>
                )}
                <Button
                  type="submit"
                  name="intent"
                  value="remove"
                  variant="destructive"
                  size="sm"
                  disabled={acting}
                  onClick={(event) => {
                    if (
                      !window.confirm(
                        t("confirmRemove", { name: attachment.name }),
                      )
                    ) {
                      event.preventDefault();
                    }
                  }}
                >
                  <Trash2 aria-hidden />
                  {t("remove")}
                </Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A thumbnail of an image, or a PDF icon. */
export function AttachmentPreview({
  attachment,
}: {
  attachment: Pick<PatternAttachment, "id" | "kind">;
}) {
  if (attachment.kind === "image") {
    return (
      <StoredImage
        fileId={attachment.id}
        alt=""
        loading="lazy"
        className="size-14 shrink-0 rounded-md border object-cover"
      />
    );
  }
  return (
    <span className="flex size-14 shrink-0 items-center justify-center rounded-md border bg-muted">
      <FileText aria-hidden className="size-6 text-muted-foreground" />
    </span>
  );
}
