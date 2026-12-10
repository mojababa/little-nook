"use server";

import { refresh } from "next/cache";

import { inputsRefusal, type Refusable } from "@/lib/sent-values";
import { setStitchTerminology } from "@/server/accounts/preferences";
import {
  prepareAvatarUpload,
  removeAvatar,
  renameUser,
  setAvatar,
} from "@/server/accounts/profile";
import {
  changeWorkspaceCurrency,
  renameWorkspace,
  setWorkspacePricing,
} from "@/server/accounts/workspaces";
import type {
  PreparedUpload,
  Upload,
  UploadRequest,
} from "@/server/files/files";
import type { FieldErrors, Result } from "@/server/result";
import {
  requireProfileContext,
  requireUser,
  requireWorkspaceContext,
} from "@/server/session";

import type { SettingsError } from "./errors";

// The settings page's server actions for the profile and workspace (what
// Better Auth doesn't do from the browser): each checks the session, calls
// the accounts module and reports its refusal, if any, as error codes the
// form shows (messages in `AppPages.settings.errors`): one for the whole
// form, or one for each refused input, keyed by the name it is sent under.

export type FormState = Refusable & {
  error: SettingsError | null;
  /** Why each refused input was refused, by the name it is sent under. */
  fieldErrors?: FieldErrors<SettingsError>;
  saved?: boolean;
};

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/**
 * The form's state once the module's `result` is in: refreshing on
 * success, or with what `form`, if any, sent when it was refused.
 */
function settled(
  result: Result<unknown, SettingsError, SettingsError>,
  form?: FormData,
): FormState {
  if (!result.ok) {
    return form
      ? inputsRefusal(result, form)
      : { error: result.error ?? null, fieldErrors: result.fieldErrors };
  }
  refresh();
  return { error: null, saved: true };
}

export async function renameUserAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireProfileContext();
  return settled(await renameUser(ctx, { name: text(form, "name") }), form);
}

/**
 * Where the browser uploads `file` to make the user's avatar, or why it
 * can't. Once uploaded, `setAvatarAction` makes it the avatar.
 */
export async function prepareAvatarUploadAction(
  file: UploadRequest,
): Promise<Result<PreparedUpload, SettingsError>> {
  const ctx = await requireProfileContext();
  return prepareAvatarUpload(ctx, {
    name: String(file?.name ?? ""),
    contentType: String(file?.contentType ?? ""),
    size: Number(file?.size),
  });
}

/** Makes the file uploaded to `upload.key` the user's avatar. */
export async function setAvatarAction(upload: Upload): Promise<FormState> {
  const ctx = await requireProfileContext();
  return settled(
    await setAvatar(ctx, {
      key: String(upload?.key ?? ""),
      name: String(upload?.name ?? ""),
    }),
  );
}

export async function removeAvatarAction(): Promise<FormState> {
  const ctx = await requireProfileContext();
  return settled(await removeAvatar(ctx));
}

export async function renameWorkspaceAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  return settled(
    await renameWorkspace(ctx, { name: text(form, "name") }),
    form,
  );
}

export async function changeCurrencyAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  return settled(
    await changeWorkspaceCurrency(ctx, { currency: text(form, "currency") }),
    form,
  );
}

/** The hourly rate and materials markup offers are priced at. */
export async function setWorkspacePricingAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const { locale } = await requireUser();
  return settled(
    await setWorkspacePricing(ctx, {
      hourlyRate: text(form, "hourlyRate"),
      materialsMarkup: text(form, "materialsMarkup"),
      typedIn: locale,
    }),
    form,
  );
}

export async function setStitchTerminologyAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireProfileContext();
  return settled(
    await setStitchTerminology(ctx, { terminology: text(form, "terminology") }),
    form,
  );
}
