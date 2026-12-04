"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  changeCurrencyAction,
  renameWorkspaceAction,
  type FormState,
} from "@/app/[locale]/(app)/settings/actions";
import { CurrencyField, Field } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import type { Currency } from "@/lib/currencies";

import {
  SettingsFormError,
  SettingsNoticeText,
  SettingsSection,
} from "./settings-form-parts";

const initialState: FormState = { error: null };

/**
 * The workspace's name, and its currency: changeable only until its first
 * transaction, after which the picker is shown locked.
 */
export function WorkspaceSection({
  name,
  currency,
  currencyLocked,
}: {
  name: string;
  currency: Currency;
  currencyLocked: boolean;
}) {
  const t = useTranslations("AppPages.settings.workspace");
  const [renameState, rename, renaming] = useActionState(
    renameWorkspaceAction,
    initialState,
  );
  const [currencyState, change, changing] = useActionState(
    changeCurrencyAction,
    initialState,
  );

  return (
    <SettingsSection title={t("title")}>
      <form action={rename} className="flex flex-col gap-3">
        <Field label={t("name")} name="name" defaultValue={name} required />
        <SettingsFormError code={renameState.error} />
        {renameState.saved && (
          <SettingsNoticeText>{t("saved")}</SettingsNoticeText>
        )}
        <Button type="submit" className="self-start" disabled={renaming}>
          {renaming ? t("saving") : t("save")}
        </Button>
      </form>

      <form action={change} className="flex flex-col gap-3">
        <CurrencyField
          // Back to the saved currency whenever it changes.
          key={currency}
          defaultValue={currency}
          disabled={currencyLocked}
          hint={
            currencyLocked
              ? t("currencyLocked", { currency })
              : t("currencyHint")
          }
        />
        <SettingsFormError code={currencyState.error} />
        {currencyState.saved && (
          <SettingsNoticeText>{t("currencyChanged")}</SettingsNoticeText>
        )}
        {!currencyLocked && (
          <Button type="submit" className="self-start" disabled={changing}>
            {changing ? t("changingCurrency") : t("changeCurrency")}
          </Button>
        )}
      </form>
    </SettingsSection>
  );
}
