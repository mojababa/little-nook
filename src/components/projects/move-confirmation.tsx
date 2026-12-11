"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import type { MoveState } from "@/app/[locale]/(app)/projects/actions";
import {
  CheckedInput,
  moneyHints,
  NumberInput,
} from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { minorUnitDigits, type Currency } from "@/lib/currencies";
import { today } from "@/lib/dates";
import { editableNumber, fromMinorUnits, moneyFormat } from "@/lib/money";
import { quantityDigits } from "@/lib/units";
import type { FinishMaterial } from "@/server/projects/consumption";

import { ProjectFormError } from "./project-form-error";
import { supplyName } from "./supply-name";

/**
 * Asks the user to confirm the move `state` holds back, if any: how much
 * of each material was used, and which offer it is a piece of, for
 * finishing a project, or that reopening it deletes that again; the price,
 * date and buyer for selling it, or that moving it back deletes the sale.
 * Confirming sends the move once more, through `confirm`; a refusal shows
 * here, under each refused input, and the dialog stays.
 */
export function MoveConfirmation({
  state,
  name,
  pending,
  confirm,
}: {
  state: MoveState;
  /** The project's name. */
  name: string;
  pending: boolean;
  confirm: (form: FormData) => void;
}) {
  const t = useTranslations("Projects");
  const tError = useTranslations("Projects.errors");
  const format = useFormatter();
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(state.fieldErrors, tError);
  // The state last dismissed: a new one asking again opens it again.
  const [dismissed, setDismissed] = useState<MoveState>();
  const asked = state.confirm;
  const open = !!asked && dismissed !== state;
  if (!asked) return null;
  const { confirmation, currency } = asked;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setDismissed(state);
      }}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <form
          ref={formRef}
          // Sent from onSubmit, not `action`: a form action resets the
          // form, which would clear what was typed when it's refused.
          onSubmit={(event) => {
            event.preventDefault();
            confirm(new FormData(event.currentTarget));
          }}
          className="flex flex-col gap-4"
        >
          <input type="hidden" name="id" value={asked.id} />
          <input type="hidden" name="to" value={asked.to} />
          {confirmation.kind === "finish" && (
            <>
              <input type="hidden" name="finishing" value="1" />
              <DialogHeader>
                <DialogTitle>{t("finish.title", { name })}</DialogTitle>
                <DialogDescription>{t("finish.intro")}</DialogDescription>
              </DialogHeader>
              {confirmation.materials.length ? (
                <ul className="flex flex-col gap-3">
                  {confirmation.materials.map((material) => (
                    <UsedField
                      key={material.id}
                      material={material}
                      error={errors[`used.${material.id}`]}
                    />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{t("finish.none")}</p>
              )}
              <DateField label={t("finish.date")} error={errors.date} />
              <OfferField
                offers={asked.offers}
                offerId={confirmation.offerId}
              />
            </>
          )}
          {confirmation.kind === "reopen" && (
            <>
              <input type="hidden" name="confirmed" value="1" />
              <DialogHeader>
                <DialogTitle>{t("reopen.title", { name })}</DialogTitle>
                <DialogDescription>
                  {confirmation.materialCost
                    ? t("reopen.body", {
                        cost: format.number(
                          fromMinorUnits(confirmation.materialCost, currency),
                          moneyFormat(currency),
                        ),
                      })
                    : t("reopen.bodyNoCost")}
                </DialogDescription>
              </DialogHeader>
            </>
          )}
          {confirmation.kind === "sell" && (
            <>
              <input type="hidden" name="selling" value="1" />
              <DialogHeader>
                <DialogTitle>{t("sell.title", { name })}</DialogTitle>
                <DialogDescription>
                  {confirmation.offer
                    ? t("sell.introOffer", { offer: confirmation.offer.name })
                    : t("sell.intro")}
                </DialogDescription>
              </DialogHeader>
              <PriceField
                price={confirmation.price}
                currency={currency}
                error={errors.price}
              />
              <DateField label={t("sell.date")} error={errors.date} />
              <BuyerField buyer={confirmation.buyer} />
            </>
          )}
          {confirmation.kind === "unsell" && (
            <>
              <input type="hidden" name="confirmed" value="1" />
              <DialogHeader>
                <DialogTitle>{t("unsell.title", { name })}</DialogTitle>
                <DialogDescription>
                  {t("unsell.body", {
                    price: format.number(
                      fromMinorUnits(confirmation.price, currency),
                      moneyFormat(currency),
                    ),
                  })}
                </DialogDescription>
              </DialogHeader>
            </>
          )}
          <ProjectFormError code={state.error} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>
              {t(`${confirmation.kind}.cancel`)}
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending
                ? t(`${confirmation.kind}.confirming`)
                : t(`${confirmation.kind}.confirm`)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** How much of `material` was used: what it reserves, to start with. */
function UsedField({
  material,
  error,
}: {
  material: FinishMaterial;
  /** Why the quantity sent was refused, if it was. */
  error?: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const id = useId();
  const { supply } = material;
  return (
    <li className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {[material.label, supplyName(supply)].filter(Boolean).join(": ")}
      </Label>
      <NumberInput
        id={id}
        name={`used.${material.id}`}
        marker={t(`Inventory.unitMarkers.${supply.unit}`)}
        required
        defaultValue={editableNumber(material.reserved, locale, {
          max: quantityDigits,
        })}
        aria-describedby={`${id}-hint`}
        error={error}
      />
      <span id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t("Projects.finish.used", {
          unit: t(`Inventory.unitNames.${supply.unit}`),
        })}
        {" · "}
        {t("Projects.finish.reserved", {
          quantity: t(`Inventory.units.${supply.unit}`, {
            count: material.reserved,
          }),
        })}
      </span>
    </li>
  );
}

/** The day the project was finished or sold: today, to start with. */
function DateField({ label, error }: { label: string; error?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <CheckedInput
        id={id}
        name="date"
        type="date"
        required
        defaultValue={today()}
        error={error}
      />
    </div>
  );
}

/**
 * What the project sold for: its agreed price, or else its offer's listed
 * price (in minor units), to start with; blank when it has neither.
 */
function PriceField({
  price,
  currency,
  error,
}: {
  price: number | null;
  currency: Currency;
  /** Why the price sent was refused, if it was. */
  error?: string;
}) {
  const t = useTranslations("Projects.sell");
  const locale = useLocale();
  const id = useId();
  const digits = minorUnitDigits(currency);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t("price", { currency })}</Label>
      <NumberInput
        {...moneyHints(currency)}
        id={id}
        name="price"
        error={error}
        required
        defaultValue={
          price === null
            ? ""
            : editableNumber(fromMinorUnits(price, currency), locale, {
                min: digits,
                max: digits,
              })
        }
        aria-describedby={`${id}-hint`}
      />
      <span id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t("priceHint")}
      </span>
    </div>
  );
}

/** Who bought it, optional: the project's client, to start with. */
function BuyerField({ buyer }: { buyer: string }) {
  const t = useTranslations("Projects.sell");
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t("buyer")}</Label>
      <Input
        id={id}
        name="buyer"
        defaultValue={buyer}
        placeholder={t("buyerPlaceholder")}
      />
    </div>
  );
}

/**
 * The offer the finished piece belongs to, as finished stock: the one it
 * is linked to, to start with. Not asked when there are no offers.
 */
function OfferField({
  offers,
  offerId,
}: {
  offers: { id: string; name: string }[];
  offerId: string | null;
}) {
  const t = useTranslations("Projects.finish");
  const id = useId();
  if (!offers.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t("offer")}</Label>
      <NativeSelect
        id={id}
        name="offerId"
        defaultValue={offerId ?? ""}
        className="w-full [&_select]:h-9"
        aria-describedby={`${id}-hint`}
      >
        <NativeSelectOption value="">{t("noOffer")}</NativeSelectOption>
        {offers.map((offer) => (
          <NativeSelectOption key={offer.id} value={offer.id}>
            {offer.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <span id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t("offerHint")}
      </span>
    </div>
  );
}
