"use client";

import { cn } from "cn";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Star,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import {
  addPhotoAction,
  photoAction,
  preparePhotoUploadAction,
  type FormState,
} from "@/app/[locale]/(app)/projects/actions";
import type { ProjectError } from "@/app/[locale]/(app)/projects/errors";
import {
  UploadQueue,
  uploadFile,
  useUploadQueue,
} from "@/components/app/file-uploads";
import { StoredImage } from "@/components/app/stored-image";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { acceptedTypes, fileLimits } from "@/lib/files";
import { projectPhotoKinds } from "@/lib/projects";
import type { ProjectPhoto } from "@/server/projects/projects";

import { ProjectFormError } from "./project-form-error";

const initialState: FormState = { error: null };

/**
 * The project's photos: progress shots and the finished piece. Several are
 * added at once, from the gallery or, on a phone, the camera; each opens
 * full size, to page through, make the cover or delete.
 */
export function ProjectPhotos({
  projectId,
  photos,
}: {
  projectId: string;
  photos: ProjectPhoto[];
}) {
  const t = useTranslations("Projects.photos");
  const tErrors = useTranslations("Projects.errors");
  const { uploads, uploading, upload } = useUploadQueue<ProjectError>(
    (file) =>
      uploadFile(file, projectPhotoKinds, {
        prepare: (request) => preparePhotoUploadAction(projectId, request),
        record: (stored) => addPhotoAction(projectId, stored),
      }),
    "upload-failed",
  );
  const [openId, setOpenId] = useState<string>();
  /** The photo shown full size; -1 when none is. */
  const openIndex = photos.findIndex((photo) => photo.id === openId);

  const picker = (camera: boolean) => (
    <label
      className={buttonVariants({
        variant: camera ? "outline" : "default",
        className: cn(
          "has-disabled:opacity-50",
          // Only phones and tablets take a photo there and then.
          camera && "hidden pointer-coarse:inline-flex",
        ),
      })}
    >
      {camera ? <Camera aria-hidden /> : <ImagePlus aria-hidden />}
      {t(camera ? "takePhoto" : "add")}
      <input
        type="file"
        multiple={!camera}
        capture={camera ? "environment" : undefined}
        accept={acceptedTypes(projectPhotoKinds)}
        className="sr-only"
        disabled={uploading}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void upload(files);
        }}
      />
    </label>
  );

  return (
    <section aria-label={t("title")} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {picker(false)}
          {picker(true)}
        </div>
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
      </div>
      {photos.length === 0 ? (
        <p className="text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative">
              <button
                type="button"
                aria-label={t("open", { number: index + 1, name: photo.name })}
                className="block w-full overflow-hidden rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setOpenId(photo.id)}
              >
                <StoredImage
                  fileId={photo.id}
                  alt=""
                  loading="lazy"
                  className="aspect-square w-full object-cover"
                />
              </button>
              {photo.cover && (
                <span className="pointer-events-none absolute bottom-1 left-1 flex items-center gap-1 rounded bg-background/90 px-1.5 py-0.5 text-xs font-medium">
                  <Star aria-hidden className="size-3" />
                  {t("cover")}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={openIndex >= 0}
        onOpenChange={(next) => {
          if (!next) setOpenId(undefined);
        }}
      >
        {openIndex >= 0 && (
          <PhotoViewer
            photos={photos}
            index={openIndex}
            onShow={(index) => setOpenId(photos[index].id)}
          />
        )}
      </Dialog>
    </section>
  );
}

/** One photo full size, with the way to the others and what to do with it. */
function PhotoViewer({
  photos,
  index,
  onShow,
}: {
  photos: ProjectPhoto[];
  index: number;
  onShow: (index: number) => void;
}) {
  const t = useTranslations("Projects.photos");
  const photo = photos[index];
  const count = photos.length;

  return (
    <DialogContent
      showCloseButton={false}
      className="sm:max-w-3xl"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" && index > 0) onShow(index - 1);
        if (event.key === "ArrowRight" && index < count - 1) onShow(index + 1);
      }}
    >
      <div className="flex items-baseline justify-between gap-3 pr-1">
        <DialogTitle className="truncate">{photo.name}</DialogTitle>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {t("position", { number: index + 1, count })}
        </span>
      </div>
      <StoredImage
        key={photo.id}
        fileId={photo.id}
        alt={photo.name}
        className="max-h-[65vh] w-full rounded-md bg-muted object-contain"
      />
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("previous")}
          disabled={index === 0}
          onClick={() => onShow(index - 1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <PhotoActions key={photo.id} photo={photo} />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("next")}
          disabled={index === count - 1}
          onClick={() => onShow(index + 1)}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <DialogClose render={<Button type="button" variant="outline" />}>
        {t("close")}
      </DialogClose>
    </DialogContent>
  );
}

/**
 * Makes the photo the cover, or deletes it. Each photo has its own, so a
 * refusal shows beside the photo it was for.
 */
function PhotoActions({ photo }: { photo: ProjectPhoto }) {
  const t = useTranslations("Projects.photos");
  const [state, act, acting] = useActionState(photoAction, initialState);
  return (
    <div className="flex flex-col items-center gap-2">
      <form action={act} className="flex flex-wrap justify-center gap-2">
        <input type="hidden" name="id" value={photo.id} />
        {photo.cover ? (
          <span className="flex items-center gap-1 px-2 text-muted-foreground">
            <Star aria-hidden className="size-4" />
            {t("cover")}
          </span>
        ) : (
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
          value="delete"
          variant="destructive"
          size="sm"
          disabled={acting}
          onClick={(event) => {
            if (!window.confirm(t("confirmDelete"))) event.preventDefault();
          }}
        >
          <Trash2 aria-hidden />
          {t("delete")}
        </Button>
      </form>
      <ProjectFormError code={state.error} />
    </div>
  );
}
