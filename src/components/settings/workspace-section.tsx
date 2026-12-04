"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import {
  changeCurrencyAction,
  renameWorkspaceAction,
  type FormState,
} from "@/app/[locale]/(app)/settings/actions";
import { Field } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { currencies, currencyName, type Currency } from "@/lib/currencies";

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
  const locale = useLocale();
  const currencyId = useId();
  const [renamed, rename, renaming] = useActionState(
    renameWorkspaceAction,
    initialState,
  );
  const [changed, change, changing] = useActionState(
    changeCurrencyAction,
    initialState,
  );

  return (
    <SettingsSection title={t("title")}>
      <form action={rename} className="flex flex-col gap-3">
        <Field label={t("name")} name="name" defaultValue={name} required />
        <SettingsFormError code={renamed.error} />
        {renamed.saved && <SettingsNoticeText>{t("saved")}</SettingsNoticeText>}
        <Button type="submit" className="self-start" disabled={renaming}>
          {renaming ? t("saving") : t("save")}
        </Button>
      </form>

      <form action={change} className="flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor={currencyId}>{t("currency")}</Label>
          <NativeSelect
            // Back to the saved currency whenever it changes.
            key={currency}
            id={currencyId}
            name="currency"
            defaultValue={currency}
            disabled={currencyLocked}
            className="w-full [&_select]:h-10"
            aria-describedby={`${currencyId}-hint`}
          >
            {currencies.map((code) => (
              <NativeSelectOption key={code} value={code}>
                {code} · {currencyName(code, locale)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <p
            id={`${currencyId}-hint`}
            className="text-xs text-muted-foreground"
          >
            {currencyLocked
              ? t("currencyLocked", { currency })
              : t("currencyHint")}
          </p>
        </div>
        <SettingsFormError code={changed.error} />
        {changed.saved && (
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
