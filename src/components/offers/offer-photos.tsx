"use client";

import { useTranslations } from "next-intl";

import {
  addOfferPhotoAction,
  offerPhotoAction,
  prepareOfferPhotoUploadAction,
} from "@/app/[locale]/(app)/offers/actions";
import { PhotoGallery } from "@/components/app/photo-gallery";
import { fileLimits } from "@/lib/files";
import { offerPhotoKinds } from "@/lib/offers";
import type { OfferPhoto } from "@/server/offers/offers";

/** The offer's photos: pictures of the product for the catalogue. */
export function OfferPhotos({
  offerId,
  photos,
}: {
  offerId: string;
  photos: OfferPhoto[];
}) {
  const t = useTranslations("Offers");
  return (
    <PhotoGallery
      title={t("photos.title")}
      hint={t("photos.hint")}
      photos={photos}
      kinds={offerPhotoKinds}
      actions={{
        prepare: (request) => prepareOfferPhotoUploadAction(offerId, request),
        record: (upload) => addOfferPhotoAction(offerId, upload),
        act: offerPhotoAction,
        describe: (error) => t(`errors.${error}`, fileLimits),
      }}
    />
  );
}
