"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import {
  createOfferAction,
  updateOfferAction,
  type FormState,
} from "@/app/[locale]/(app)/offers/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import { LabeledInput, moneyHints } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { minorUnitDigits, type Currency } from "@/lib/currencies";
import { editableNumber, fromMinorUnits, moneyFormat } from "@/lib/money";
import { hoursDigits } from "@/lib/patterns";
import { priceOffer, type PricingInputs } from "@/lib/pricing";
import { parseHours, parseMoney } from "@/lib/typed-numbers";
import type { Offer } from "@/server/offers/offers";

import { OfferFormError } from "./offer-form-error";

const initialState: FormState = { error: null };

/**
 * An offer's name, description, pattern, listed price and its own hours
 * and hourly rate: to add one, or to edit `offer`'s. `patterns` are those
 * it can be made from. With `pricing`, the offer's saved price estimate,
 * it suggests a price as the hours and rate are typed.
 */
export function OfferForm({
  offer,
  patterns,
  currency,
  pricing,
}: {
  offer?: Offer;
  patterns: { id: string; name: string }[];
  currency: Currency;
  pricing?: PricingInputs;
}) {
  const t = useTranslations("Offers.offer");
  const tError = useTranslations("Offers.errors");
  const tMarker = useTranslations("Forms.markers");
  const locale = useLocale();
  const format = useFormatter();
  const digits = minorUnitDigits(currency);
  /** `amount`, in minor units, as its field shows it. */
  const editableMoney = (amount: number | null) =>
    amount === null
      ? ""
      : editableNumber(fromMinorUnits(amount, currency), locale, {
          max: digits,
        });
  const [state, action, pending] = useActionState(
    offer ? updateOfferAction : createOfferAction,
    initialState,
  );
  // The offer's own pattern stays a choice, though it was archived since.
  const choices =
    offer?.pattern && !patterns.some(({ id }) => id === offer.pattern!.id)
      ? [...patterns, offer.pattern]
      : patterns;
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(state.fieldErrors, tError);
  // Controlled: the suggested price follows the hours and rate typed.
  // Refused, it starts from what was sent.
  const [details, setDetails] = useState(() => ({
    name: sent.value("name") ?? offer?.name ?? "",
    description: sent.value("description") ?? offer?.description ?? "",
    patternId: sent.value("patternId") ?? offer?.pattern?.id ?? "",
    listedPrice:
      sent.value("listedPrice") ?? editableMoney(offer?.listedPrice ?? null),
    hourlyRate:
      sent.value("hourlyRate") ?? editableMoney(offer?.hourlyRate ?? null),
    estimatedHours:
      sent.value("estimatedHours") ??
      (offer?.estimatedHours == null
        ? ""
        : editableNumber(offer.estimatedHours, locale, { max: hoursDigits })),
  }));
  const change =
    (name: keyof typeof details) => (event: { target: { value: string } }) =>
      setDetails({ ...details, [name]: event.target.value });
  const ids = { pattern: useId(), description: useId() };
  // Worked out again as the hours and rate change, but only for the saved
  // pattern: another one's materials and hours aren't known here. Read as
  // the save reads them, so nothing is suggested for what it would refuse.
  const typedRate = typed(details.hourlyRate, (text) =>
    parseMoney(text, digits, locale),
  );
  const typedHours = typed(details.estimatedHours, (text) => {
    const hours = parseHours(text, locale);
    return hours === undefined ? undefined : Number(hours);
  });
  const suggestedPrice =
    pricing &&
    details.patternId === (offer?.pattern?.id ?? "") &&
    typedRate !== undefined &&
    typedHours !== undefined
      ? priceOffer({ ...pricing, offerHours: typedHours, offerRate: typedRate })
          .suggestedPrice
      : undefined;

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-6"
    >
      {offer && <input type="hidden" name="id" value={offer.id} />}
      <LabeledInput
        label={t("name")}
        name="name"
        placeholder={t("namePlaceholder")}
        value={details.name}
        onChange={change("name")}
        error={errors.name}
        required
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor={ids.description}>{t("description")}</Label>
        <Textarea
          id={ids.description}
          name="description"
          rows={4}
          value={details.description}
          onChange={change("description")}
          placeholder={t("descriptionPlaceholder")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={ids.pattern}>{t("pattern")}</Label>
        <NativeSelect
          id={ids.pattern}
          name="patternId"
          value={details.patternId}
          onChange={change("patternId")}
          className="w-full [&_select]:h-10"
          aria-describedby={`${ids.pattern}-hint`}
        >
          <NativeSelectOption value="">{t("noPattern")}</NativeSelectOption>
          {choices.map((pattern) => (
            <NativeSelectOption key={pattern.id} value={pattern.id}>
              {pattern.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <p id={`${ids.pattern}-hint`} className="text-xs text-muted-foreground">
          {choices.length ? t("patternHint") : t("noPatterns")}
        </p>
      </div>
      <LabeledInput
        label={t("estimatedHours")}
        hint={t("estimatedHoursHint")}
        name="estimatedHours"
        number={{ marker: tMarker("hours"), example: 6.5 }}
        value={details.estimatedHours}
        onChange={change("estimatedHours")}
        error={errors.estimatedHours}
      />
      <LabeledInput
        label={t("hourlyRate", { currency })}
        hint={t("hourlyRateHint")}
        name="hourlyRate"
        number={moneyHints(currency, tMarker("perHour", { currency }))}
        value={details.hourlyRate}
        onChange={change("hourlyRate")}
        error={errors.hourlyRate}
      />
      <div className="flex flex-col gap-2">
        <LabeledInput
          label={t("listedPrice", { currency })}
          hint={t("listedPriceHint")}
          name="listedPrice"
          number={moneyHints(currency)}
          value={details.listedPrice}
          onChange={change("listedPrice")}
          error={errors.listedPrice}
        />
        {/* Always there, so a change to the suggestion is announced. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p
            className={
              typeof suggestedPrice === "number"
                ? "text-sm"
                : "text-sm text-muted-foreground"
            }
            aria-live="polite"
          >
            {suggestedPrice === null && t("noSuggestedPrice")}
            {typeof suggestedPrice === "number" &&
              t("suggestedPrice", {
                price: format.number(
                  fromMinorUnits(suggestedPrice, currency),
                  moneyFormat(currency),
                ),
              })}
          </p>
          {typeof suggestedPrice === "number" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setDetails({
                  ...details,
                  listedPrice: editableMoney(suggestedPrice),
                })
              }
            >
              {t("useSuggestedPrice")}
            </Button>
          )}
        </div>
      </div>
      <OfferFormError code={state.error} />
      <div>
        <Button type="submit" size="lg" className="h-10" disabled={pending}>
          {offer
            ? pending
              ? t("saving")
              : t("save")
            : pending
              ? t("creating")
              : t("create")}
        </Button>
      </div>
    </form>
  );
}

/**
 * What a field holds, read by `parse`: null when it's blank, for none of
 * the offer's own, and undefined when `parse` refuses it.
 */
function typed<T>(
  text: string,
  parse: (text: string) => T | undefined,
): T | null | undefined {
  return text.trim() ? parse(text) : null;
}
