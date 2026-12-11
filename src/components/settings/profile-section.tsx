"use client";

import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState, useTransition } from "react";

import {
  prepareAvatarUploadAction,
  removeAvatarAction,
  renameUserAction,
  setAvatarAction,
  type FormState,
} from "@/app/[locale]/(app)/settings/actions";
import type { SettingsError } from "@/app/[locale]/(app)/settings/errors";
import { uploadFile } from "@/components/app/file-uploads";
import { StoredImage } from "@/components/app/stored-image";
import { useSentValues } from "@/components/app/use-sent-values";
import { LabeledInput } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button, buttonVariants } from "@/components/ui/button";
import { acceptedTypes, fileLimits } from "@/lib/files";

import {
  SettingsFormError,
  SettingsNoticeText,
  SettingsSection,
} from "./settings-form-parts";

const initialState: FormState = { error: null };

/** Uploads `file` straight to storage and makes it the avatar. */
const uploadAvatar = (file: File) =>
  uploadFile<SettingsError>(file, ["image"], {
    prepare: prepareAvatarUploadAction,
    record: setAvatarAction,
  });

/** The user's picture and name. */
export function ProfileSection({
  name,
  avatarId,
}: {
  name: string;
  /** The avatar's file id, or null when they have none. */
  avatarId: string | null;
}) {
  const t = useTranslations("AppPages.settings.profile");
  const [state, rename, renaming] = useActionState(
    renameUserAction,
    initialState,
  );

  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(
    state.fieldErrors,
    useTranslations("AppPages.settings.errors"),
  );

  return (
    <SettingsSection title={t("title")}>
      <AvatarEditor name={name} avatarId={avatarId} />
      <form
        key={sent.key}
        ref={formRef}
        action={rename}
        className="flex flex-col gap-3"
      >
        <LabeledInput
          label={t("name")}
          name="name"
          defaultValue={sent.value("name") ?? name}
          autoComplete="name"
          error={errors.name}
          required
        />
        <SettingsFormError code={state.error} />
        {state.saved && <SettingsNoticeText>{t("saved")}</SettingsNoticeText>}
        <Button type="submit" className="self-start" disabled={renaming}>
          {renaming ? t("saving") : t("save")}
        </Button>
      </form>
    </SettingsSection>
  );
}

function AvatarEditor({
  name,
  avatarId,
}: {
  name: string;
  avatarId: string | null;
}) {
  const t = useTranslations("AppPages.settings.profile");
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<SettingsError | null>(null);
  const [removing, startRemoving] = useTransition();
  const busy = uploading || removing;

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    // A dropped connection fails the upload, not the page.
    setError(
      await uploadAvatar(file).catch((): SettingsError => "upload-failed"),
    );
    setUploading(false);
  }

  return (
    <div className="flex flex-col gap-3">
      <span className="text-sm font-medium">{t("picture")}</span>
      <div className="flex flex-wrap items-center gap-4">
        {avatarId ? (
          <StoredImage
            fileId={avatarId}
            alt={t("picture")}
            className="size-20 shrink-0 rounded-full border object-cover"
          />
        ) : (
          <span
            role="img"
            aria-label={t("noPicture")}
            className="flex size-20 shrink-0 items-center justify-center rounded-full border bg-muted text-2xl font-semibold text-muted-foreground"
          >
            {name.trim().charAt(0).toUpperCase()}
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          <label
            htmlFor={inputId}
            className={buttonVariants({
              variant: "outline",
              className: "has-disabled:opacity-50",
            })}
          >
            {uploading ? (
              <Loader2 aria-hidden className="animate-spin" />
            ) : (
              <ImagePlus aria-hidden />
            )}
            {uploading
              ? t("uploading")
              : avatarId
                ? t("changePicture")
                : t("choosePicture")}
          </label>
          <input
            id={inputId}
            type="file"
            accept={acceptedTypes(["image"])}
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
          {avatarId && (
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t("confirmRemovePicture"))) return;
                setError(null);
                startRemoving(async () => {
                  setError((await removeAvatarAction()).error);
                });
              }}
            >
              <Trash2 aria-hidden />
              {t("removePicture")}
            </Button>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("pictureLimits", fileLimits)}
      </p>
      <SettingsFormError code={error} />
    </div>
  );
}
