"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import {
  createOfferAction,
  updateOfferAction,
  type FormState,
} from "@/app/[locale]/(app)/offers/actions";
import { Field } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { minorUnitDigits, type Currency } from "@/lib/currencies";
import { editableNumber, fromMinorUnits } from "@/lib/money";
import type { Offer } from "@/server/offers/offers";

import { OfferFormError } from "./offer-form-error";

const initialState: FormState = { error: null };

/**
 * An offer's name, description, pattern and listed price: to add one, or
 * to edit `offer`'s. `patterns` are those it can be made from.
 */
export function OfferForm({
  offer,
  patterns,
  currency,
}: {
  offer?: Offer;
  patterns: { id: string; name: string }[];
  currency: Currency;
}) {
  const t = useTranslations("Offers.offer");
  const locale = useLocale();
  const [state, action, pending] = useActionState(
    offer ? updateOfferAction : createOfferAction,
    initialState,
  );
  // The offer's own pattern stays a choice, though it was archived since.
  const choices =
    offer?.pattern && !patterns.some(({ id }) => id === offer.pattern!.id)
      ? [...patterns, offer.pattern]
      : patterns;
  // Controlled: React resets a form after its action, which would wipe
  // what was typed when the save is refused.
  const [details, setDetails] = useState(() => ({
    name: offer?.name ?? "",
    description: offer?.description ?? "",
    patternId: offer?.pattern?.id ?? "",
    listedPrice:
      offer?.listedPrice == null
        ? ""
        : editableNumber(fromMinorUnits(offer.listedPrice, currency), locale, {
            max: minorUnitDigits(currency),
          }),
  }));
  const change =
    (name: keyof typeof details) => (event: { target: { value: string } }) =>
      setDetails({ ...details, [name]: event.target.value });
  const ids = { pattern: useId(), description: useId() };

  return (
    <form action={action} className="flex flex-col gap-6">
      {offer && <input type="hidden" name="id" value={offer.id} />}
      <Field
        label={t("name")}
        name="name"
        placeholder={t("namePlaceholder")}
        value={details.name}
        onChange={change("name")}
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
      <Field
        label={t("listedPrice", { currency })}
        hint={t("listedPriceHint")}
        name="listedPrice"
        inputMode="decimal"
        autoComplete="off"
        value={details.listedPrice}
        onChange={change("listedPrice")}
      />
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
