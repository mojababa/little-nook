"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import {
  setStitchTerminologyAction,
  type FormState,
} from "@/app/[locale]/(app)/settings/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import { Button } from "@/components/ui/button";
import { terminologies, type Terminology } from "@/lib/notation/terminology";

import {
  SettingsFormError,
  SettingsNoticeText,
  SettingsSection,
} from "./settings-form-parts";

const initialState: FormState = { error: null };

/** The stitch names the user writes and reads rows in: US or UK. */
export function StitchTerminologySection({
  terminology,
}: {
  terminology: Terminology;
}) {
  const t = useTranslations("AppPages.settings.stitches");
  const [state, save, saving] = useActionState(
    setStitchTerminologyAction,
    initialState,
  );
  const sent = useSentValues(state);
  const chosen = sent.value("terminology") ?? terminology;
  const hintId = useId();

  return (
    <SettingsSection title={t("title")}>
      <form key={sent.key} action={save} className="flex flex-col gap-3">
        <fieldset aria-describedby={hintId} className="flex flex-col gap-2">
          <legend className="sr-only">{t("title")}</legend>
          {terminologies.map((option) => (
            <label
              key={option}
              className="flex items-center gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-muted"
            >
              <input
                type="radio"
                name="terminology"
                value={option}
                // Back to the saved choice whenever it changes.
                key={terminology}
                defaultChecked={option === chosen}
                className="size-4 accent-primary"
              />
              <span className="flex flex-col">
                <span className="font-medium">{t(option)}</span>
                <span className="text-sm text-muted-foreground">
                  {t(`${option}Example`)}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <p id={hintId} className="text-sm text-muted-foreground">
          {t("hint")}
        </p>
        <SettingsFormError code={state.error} />
        {state.saved && <SettingsNoticeText>{t("saved")}</SettingsNoticeText>}
        <Button type="submit" className="self-start" disabled={saving}>
          {saving ? t("saving") : t("save")}
        </Button>
      </form>
    </SettingsSection>
  );
}
