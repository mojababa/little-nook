"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import {
  setLowStockThresholdAction,
  type FormState,
} from "@/app/[locale]/(app)/inventory/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import { NumberInput } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { editableNumber } from "@/lib/money";
import { quantityDigits, type ItemUnit } from "@/lib/units";
import type { Variant } from "@/server/inventory/items";

import { InventoryFormError, SavedNotice } from "./form-status";

const initialState: FormState = { error: null };

/**
 * Sets when a variant's low-stock alert goes off: its own threshold, or
 * blank for its category's default.
 */
export function LowStockThreshold({
  variant,
  unit,
  categoryDefault,
}: {
  variant: Variant;
  unit: ItemUnit;
  categoryDefault: number | null;
}) {
  const t = useTranslations("Inventory");
  const locale = useLocale();
  const [state, action, pending] = useActionState(
    setLowStockThresholdAction,
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(
    state.fieldErrors,
    useTranslations("Inventory.errors"),
  );
  const inputId = useId();
  const hintId = useId();
  const quantity = (count: number) => t(`units.${unit}`, { count });

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="id" value={variant.id} />
      <Label htmlFor={inputId}>{t("threshold.label")}</Label>
      <div className="flex flex-wrap items-start gap-2">
        <NumberInput
          id={inputId}
          name="threshold"
          marker={t(`unitMarkers.${unit}`)}
          error={errors.threshold}
          defaultValue={
            sent.value("threshold") ??
            (variant.lowStockThreshold === null
              ? ""
              : editableNumber(variant.lowStockThreshold, locale, {
                  max: quantityDigits,
                }))
          }
          // The default it falls back to when left blank, if any.
          {...(categoryDefault !== null && {
            placeholder: editableNumber(categoryDefault, locale, {
              max: quantityDigits,
            }),
          })}
          aria-describedby={hintId}
          className="max-w-xs min-w-40 flex-1"
        />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? t("item.saving") : t("item.save")}
        </Button>
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        {variant.effectiveThreshold === null
          ? t("threshold.none")
          : t("threshold.current", {
              quantity: quantity(variant.effectiveThreshold),
            })}{" "}
        {categoryDefault === null
          ? t("threshold.hintNoDefault")
          : t("threshold.hintInherited", {
              quantity: quantity(categoryDefault),
            })}
      </p>
      <InventoryFormError code={state.error} />
      <SavedNotice saved={state.saved} />
    </form>
  );
}
