"use client";

import { useTranslations } from "next-intl";

import {
  addPhotoAction,
  photoAction,
  preparePhotoUploadAction,
} from "@/app/[locale]/(app)/projects/actions";
import { PhotoGallery } from "@/components/app/photo-gallery";
import { fileLimits } from "@/lib/files";
import { projectPhotoKinds } from "@/lib/projects";
import type { ProjectPhoto } from "@/server/projects/projects";

/** The project's photos: progress shots and the finished piece. */
export function ProjectPhotos({
  projectId,
  photos,
}: {
  projectId: string;
  photos: ProjectPhoto[];
}) {
  const t = useTranslations("Projects");
  return (
    <PhotoGallery
      title={t("photos.title")}
      hint={t("photos.hint")}
      photos={photos}
      kinds={projectPhotoKinds}
      actions={{
        prepare: (request) => preparePhotoUploadAction(projectId, request),
        record: (upload) => addPhotoAction(projectId, upload),
        act: photoAction,
        describe: (error) => t(`errors.${error}`, fileLimits),
      }}
    />
  );
}
