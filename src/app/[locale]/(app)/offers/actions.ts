"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { inputsRefusal, refusal, type Refusable } from "@/lib/sent-values";
import type {
  PreparedUpload,
  Upload,
  UploadRequest,
} from "@/server/files/files";
import {
  archiveOffer,
  createOffer,
  deleteOffer,
  restoreOffer,
  updateOffer,
  type OfferInputError,
} from "@/server/offers/offers";
import {
  addOfferPhoto,
  deleteOfferPhoto,
  prepareOfferPhotoUpload,
  setOfferCoverPhoto,
} from "@/server/offers/photos";
import type { FieldErrors, Result } from "@/server/result";
import {
  requireStorageContext,
  requireUser,
  requireWorkspaceContext,
} from "@/server/session";

import type { OfferError } from "./errors";

// The offers' server actions: each checks the session, calls the offers
// module and reports its refusal, if any, as error codes the form shows
// (messages in `Offers.errors`): one for the whole form, and, from the
// offer form, one for each refused input, keyed by the name it is sent
// under. Every action is reachable by a direct POST, so nothing here
// trusts the form beyond what the module checks.

export type FormState = Refusable & {
  error: OfferError | null;
  /** Why each refused input was refused, by the name it is sent under. */
  fieldErrors?: FieldErrors<OfferInputError>;
};

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/** The offer form's details as the offers module takes them. */
async function offerInput(form: FormData) {
  const { locale } = await requireUser();
  return {
    name: text(form, "name"),
    description: text(form, "description"),
    patternId: text(form, "patternId"),
    listedPrice: text(form, "listedPrice"),
    hourlyRate: text(form, "hourlyRate"),
    estimatedHours: text(form, "estimatedHours"),
    typedIn: locale,
  };
}

export async function createOfferAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await createOffer(ctx, await offerInput(form));
  if (!result.ok) return inputsRefusal(result, form);
  redirect(`/offers/${result.value.id}`);
}

export async function updateOfferAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const result = await updateOffer(ctx, { id, ...(await offerInput(form)) });
  if (!result.ok) return inputsRefusal(result, form);
  redirect(`/offers/${id}`);
}

/** Archives, restores or deletes (`intent`) the offer `id`. */
export async function offerLifecycleAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const intent = text(form, "intent");
  if (intent === "delete") {
    const result = await deleteOffer(await requireStorageContext(), id);
    if (!result.ok) return refusal(result.error, form);
    redirect("/offers");
  }
  const result =
    intent === "restore"
      ? await restoreOffer(ctx, id)
      : await archiveOffer(ctx, id);
  if (!result.ok) return refusal(result.error, form);
  redirect(`/offers/${id}`);
}

// ── Photos ────────────────────────────────────────────────────────────────────

/**
 * Where the browser uploads `file` to add to the offer `offerId`'s photos,
 * or why it can't. Once uploaded, `addOfferPhotoAction` adds it.
 */
export async function prepareOfferPhotoUploadAction(
  offerId: string,
  file: UploadRequest,
): Promise<Result<PreparedUpload, OfferError>> {
  const ctx = await requireStorageContext();
  return prepareOfferPhotoUpload(ctx, String(offerId), {
    name: String(file?.name ?? ""),
    contentType: String(file?.contentType ?? ""),
    size: Number(file?.size),
  });
}

/** Adds the photo uploaded to `upload.key` to the offer `offerId`. */
export async function addOfferPhotoAction(
  offerId: string,
  upload: Upload,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  const result = await addOfferPhoto(ctx, String(offerId), {
    key: String(upload?.key ?? ""),
    name: String(upload?.name ?? ""),
  });
  if (!result.ok) return { error: result.error };
  refresh();
  return { error: null };
}

/** Makes the photo `id` its offer's cover, or deletes it (`intent`). */
export async function offerPhotoAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  const id = text(form, "id");
  const intent = text(form, "intent");
  if (intent !== "cover" && intent !== "delete") return { error: null };
  const result =
    intent === "cover"
      ? await setOfferCoverPhoto(ctx, id)
      : await deleteOfferPhoto(ctx, id);
  if (!result.ok) return refusal(result.error, form);
  refresh();
  return { error: null };
}
