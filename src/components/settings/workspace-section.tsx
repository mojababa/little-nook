"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import {
  changeCurrencyAction,
  renameWorkspaceAction,
  setWorkspacePricingAction,
  type FormState,
} from "@/app/[locale]/(app)/settings/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import { CurrencyField } from "@/components/auth/form-parts";
import { LabeledInput, moneyHints } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import { isCurrency, minorUnitDigits, type Currency } from "@/lib/currencies";
import { editableNumber, fromMinorUnits } from "@/lib/money";
import { markupDigits } from "@/lib/pricing";

import {
  SettingsFormError,
  SettingsNoticeText,
  SettingsSection,
} from "./settings-form-parts";

const initialState: FormState = { error: null };

/**
 * The workspace's name, its currency (changeable only until its first
 * transaction, after which the picker is shown locked), and what offers
 * are priced at.
 */
export function WorkspaceSection({
  name,
  currency,
  currencyLocked,
  hourlyRate,
  materialsMarkup,
}: {
  name: string;
  currency: Currency;
  currencyLocked: boolean;
  /** In minor units; null until set. */
  hourlyRate: number | null;
  /** In percent. */
  materialsMarkup: number;
}) {
  const t = useTranslations("AppPages.settings.workspace");
  const tError = useTranslations("AppPages.settings.errors");
  const [renameState, rename, renaming] = useActionState(
    renameWorkspaceAction,
    initialState,
  );
  const [currencyState, change, changing] = useActionState(
    changeCurrencyAction,
    initialState,
  );
  const renameSent = useSentValues(renameState);
  const renameRef = useFocusOnRefusedInput(renameState);
  const renameErrors = inputMessages(renameState.fieldErrors, tError);
  const currencySent = useSentValues(currencyState);
  const chosenCurrency = currencySent.value("currency");

  return (
    <SettingsSection title={t("title")}>
      <form
        key={renameSent.key}
        ref={renameRef}
        action={rename}
        className="flex flex-col gap-3"
      >
        <LabeledInput
          label={t("name")}
          name="name"
          defaultValue={renameSent.value("name") ?? name}
          error={renameErrors.name}
          required
        />
        <SettingsFormError code={renameState.error} />
        {renameState.saved && (
          <SettingsNoticeText>{t("saved")}</SettingsNoticeText>
        )}
        <Button type="submit" className="self-start" disabled={renaming}>
          {renaming ? t("saving") : t("save")}
        </Button>
      </form>

      <form
        key={currencySent.key}
        action={change}
        className="flex flex-col gap-3"
      >
        <CurrencyField
          // Back to the saved currency whenever it changes.
          key={currency}
          defaultValue={
            chosenCurrency && isCurrency(chosenCurrency)
              ? chosenCurrency
              : currency
          }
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

      {/* Afresh in another currency, whose rate may have been rounded. */}
      <PricingForm
        key={currency}
        currency={currency}
        hourlyRate={hourlyRate}
        materialsMarkup={materialsMarkup}
      />
    </SettingsSection>
  );
}

/** The hourly rate and materials markup offers work out prices from. */
function PricingForm({
  currency,
  hourlyRate,
  materialsMarkup,
}: {
  currency: Currency;
  hourlyRate: number | null;
  materialsMarkup: number;
}) {
  const t = useTranslations("AppPages.settings.workspace");
  const tMarker = useTranslations("Forms.markers");
  const locale = useLocale();
  const [state, save, saving] = useActionState(
    setWorkspacePricingAction,
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(
    state.fieldErrors,
    useTranslations("AppPages.settings.errors"),
  );
  // Refused, it starts from what was sent.
  const [values, setValues] = useState(() => ({
    hourlyRate:
      sent.value("hourlyRate") ??
      (hourlyRate === null
        ? ""
        : editableNumber(fromMinorUnits(hourlyRate, currency), locale, {
            max: minorUnitDigits(currency),
          })),
    materialsMarkup:
      sent.value("materialsMarkup") ??
      (materialsMarkup
        ? editableNumber(materialsMarkup, locale, { max: markupDigits })
        : ""),
  }));
  const change =
    (field: keyof typeof values) => (event: { target: { value: string } }) =>
      setValues({ ...values, [field]: event.target.value });

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={save}
      className="flex flex-col gap-3 border-t pt-4"
    >
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">{t("pricingTitle")}</h3>
        <p className="text-sm text-muted-foreground">{t("pricingHint")}</p>
      </div>
      <LabeledInput
        label={t("hourlyRate", { currency })}
        hint={t("hourlyRateHint")}
        name="hourlyRate"
        number={moneyHints(currency, tMarker("perHour", { currency }))}
        value={values.hourlyRate}
        onChange={change("hourlyRate")}
        error={errors.hourlyRate}
      />
      <LabeledInput
        label={t("markup")}
        hint={t("markupHint")}
        name="materialsMarkup"
        number={{ marker: tMarker("percent"), example: 25, exampleDigits: 0 }}
        value={values.materialsMarkup}
        onChange={change("materialsMarkup")}
        error={errors.materialsMarkup}
      />
      <SettingsFormError code={state.error} />
      {state.saved && <SettingsNoticeText>{t("saved")}</SettingsNoticeText>}
      <Button type="submit" className="self-start" disabled={saving}>
        {saving ? t("saving") : t("savePricing")}
      </Button>
    </form>
  );
}
