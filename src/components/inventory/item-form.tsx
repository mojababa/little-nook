"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import {
  createItemAction,
  updateItemAction,
  type FormState,
} from "@/app/[locale]/(app)/inventory/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import { LabeledInput } from "@/components/forms/inputs";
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
import type { CategoryField } from "@/server/inventory/categories";
import { isItemUnit, itemUnits, type ItemUnit } from "@/lib/units";

import { FieldInputs, sentFieldValues } from "./field-inputs";
import { InventoryFormError, SavedNotice } from "./form-status";

const initialState: FormState = { error: null };

type ItemFormProps =
  | {
      /** Adding an item to this category, with its default variant's details. */
      mode: "create";
      categoryId: string;
      fields: CategoryField[];
      suggestions: Record<string, string[]>;
    }
  | {
      mode: "edit";
      item: {
        id: string;
        name: string;
        unit: ItemUnit;
        gramsPerSkein: number | null;
        metersPerSkein: number | null;
      };
    };

/** An item's name, unit and skein size; when adding one, also its details. */
export function ItemForm(props: ItemFormProps) {
  const t = useTranslations("Inventory");
  const [state, action, pending] = useActionState(
    props.mode === "create" ? createItemAction : updateItemAction,
    initialState,
  );
  const item = props.mode === "edit" ? props.item : undefined;
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(
    state.fieldErrors,
    useTranslations("Inventory.errors"),
  );
  const sentUnit = sent.value("unit");
  const [unit, setUnit] = useState<ItemUnit>(
    sentUnit && isItemUnit(sentUnit) ? sentUnit : (item?.unit ?? "skein"),
  );
  const unitId = useId();
  const hintId = useId();

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-5"
    >
      {props.mode === "create" ? (
        <input type="hidden" name="categoryId" value={props.categoryId} />
      ) : (
        <input type="hidden" name="id" value={props.item.id} />
      )}
      <LabeledInput
        label={t("item.name")}
        name="name"
        placeholder={t("item.namePlaceholder")}
        defaultValue={sent.value("name") ?? item?.name}
        error={errors.name}
        required
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor={unitId}>{t("item.unit")}</Label>
        <NativeSelect
          id={unitId}
          name="unit"
          value={unit}
          onChange={(event) => setUnit(event.target.value as ItemUnit)}
          className="w-full [&_select]:h-10"
        >
          {itemUnits.map((option) => (
            <NativeSelectOption key={option} value={option}>
              {t(`unitNames.${option}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {unit === "skein" && (
        <div className="flex flex-col gap-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <LabeledInput
              label={t("item.gramsPerSkein")}
              name="gramsPerSkein"
              number={{
                marker: t("unitMarkers.gram"),
                example: 100,
                exampleDigits: 0,
              }}
              defaultValue={
                sent.value("gramsPerSkein") ?? item?.gramsPerSkein ?? ""
              }
              error={errors.gramsPerSkein}
              aria-describedby={hintId}
            />
            <LabeledInput
              label={t("item.metersPerSkein")}
              name="metersPerSkein"
              number={{ marker: t("unitMarkers.meter"), example: 137.5 }}
              defaultValue={
                sent.value("metersPerSkein") ?? item?.metersPerSkein ?? ""
              }
              error={errors.metersPerSkein}
              aria-describedby={hintId}
            />
          </div>
          <p id={hintId} className="text-xs text-muted-foreground">
            {t("item.perSkeinHint")}
          </p>
        </div>
      )}
      {props.mode === "create" && props.fields.length > 0 && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium">
            {t("item.details")}
          </legend>
          <FieldInputs
            fields={props.fields}
            values={sentFieldValues(sent)}
            suggestions={props.suggestions}
            errors={errors}
          />
        </fieldset>
      )}
      <InventoryFormError code={state.error} />
      <SavedNotice saved={state.saved} />
      <div>
        <Button type="submit" size="lg" className="h-10" disabled={pending}>
          {props.mode === "create"
            ? pending
              ? t("item.creating")
              : t("item.create")
            : pending
              ? t("item.saving")
              : t("item.save")}
        </Button>
      </div>
    </form>
  );
}
