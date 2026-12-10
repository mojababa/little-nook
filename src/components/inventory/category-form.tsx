"use client";

import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import {
  createCategoryAction,
  updateCategoryAction,
  type FormState,
} from "@/app/[locale]/(app)/inventory/actions";
import type { InventoryError } from "@/app/[locale]/(app)/inventory/errors";
import { useSentValues, type SentForm } from "@/components/app/use-sent-values";
import { CheckedInput, LabeledInput } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { editableNumber } from "@/lib/money";
import { quantityDigits } from "@/lib/units";
import type { Category, FieldKind } from "@/server/inventory/categories";
import type { FieldErrors } from "@/server/result";

import { InventoryFormError, SavedNotice } from "./form-status";

const initialState: FormState = { error: null };

type Row = {
  key: string;
  id?: string;
  name: string;
  kind: FieldKind;
  /** Why the server refused its name, if it did. */
  error?: InventoryError;
};

let nextKey = 0;
const newRow = (): Row => ({ key: `new-${nextKey++}`, name: "", kind: "text" });

/**
 * The field rows a refused form sent, as it lists them, each with its
 * refusal (`fieldName.<row>`): it stays with the row as rows move.
 */
function sentRows(sent: SentForm, errors: FieldErrors<InventoryError>): Row[] {
  const ids = sent.all("fieldId");
  const kinds = sent.all("fieldKind");
  return sent.all("fieldName").map((name, index) => ({
    ...newRow(),
    id: ids[index] || undefined,
    name,
    kind: kinds[index] === "number" ? "number" : "text",
    error: errors[`fieldName.${index}`],
  }));
}

/**
 * A category's name and fields, sent as parallel `fieldId`, `fieldName` and
 * `fieldKind` lists in display order. Saved fields keep their kind.
 */
export function CategoryForm({ category }: { category?: Category }) {
  const t = useTranslations("Inventory.categoryPage");
  const tItem = useTranslations("Inventory.item");
  const tError = useTranslations("Inventory.errors");
  const locale = useLocale();
  const [state, action, pending] = useActionState(
    category ? updateCategoryAction : createCategoryAction,
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = state.fieldErrors ?? {};
  const messages = inputMessages(errors, tError);
  const [rows, setRows] = useState<Row[]>(() =>
    sent.refused
      ? sentRows(sent, errors)
      : (category?.fields.map((field) => ({ key: field.id, ...field })) ?? [
          newRow(),
        ]),
  );
  // The form is keyed by refusal, but its rows stay as they were sent:
  // each refusal marks them again, row by row.
  const [refusal, setRefusal] = useState(state);
  if (refusal !== state) {
    setRefusal(state);
    setRows(
      rows.map((row, index) => ({
        ...row,
        error: errors[`fieldName.${index}`],
      })),
    );
  }

  function update(index: number, change: Partial<Row>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }
  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setRows(next);
  }

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-6"
    >
      {category && <input type="hidden" name="id" value={category.id} />}
      <LabeledInput
        label={t("name")}
        name="name"
        placeholder={t("namePlaceholder")}
        defaultValue={sent.value("name") ?? category?.name}
        error={messages.name}
        required
      />
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t("fields")}</legend>
        <p className="text-xs text-muted-foreground">{t("fieldsHint")}</p>
        <ul className="flex flex-col gap-2">
          {rows.map((row, index) => (
            <li key={row.key} className="flex flex-wrap items-start gap-2">
              <input type="hidden" name="fieldId" value={row.id ?? ""} />
              <CheckedInput
                name="fieldName"
                aria-label={t("fieldName")}
                value={row.name}
                onChange={(event) =>
                  update(index, { name: event.target.value })
                }
                error={row.error && tError(row.error)}
                className="min-w-40 flex-1"
              />
              {row.id ? (
                <>
                  <input type="hidden" name="fieldKind" value={row.kind} />
                  <span
                    className="w-28 text-sm text-muted-foreground"
                    title={t("kindLocked")}
                  >
                    {t(`kinds.${row.kind}`)}
                  </span>
                </>
              ) : (
                <NativeSelect
                  name="fieldKind"
                  aria-label={t("fieldKind")}
                  value={row.kind}
                  onChange={(event) =>
                    update(index, { kind: event.target.value as FieldKind })
                  }
                  className="w-28 [&_select]:h-10"
                >
                  <NativeSelectOption value="text">
                    {t("kinds.text")}
                  </NativeSelectOption>
                  <NativeSelectOption value="number">
                    {t("kinds.number")}
                  </NativeSelectOption>
                </NativeSelect>
              )}
              <div className="flex">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("moveUp")}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("moveDown")}
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("removeField")}
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                >
                  <X aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setRows([...rows, newRow()])}
          >
            <Plus aria-hidden />
            {t("addField")}
          </Button>
        </div>
      </fieldset>
      <LabeledInput
        label={t("defaultThreshold")}
        hint={t("defaultThresholdHint")}
        name="defaultLowStockThreshold"
        number={{}}
        error={messages.defaultLowStockThreshold}
        defaultValue={
          sent.value("defaultLowStockThreshold") ??
          (category?.defaultLowStockThreshold == null
            ? ""
            : editableNumber(category.defaultLowStockThreshold, locale, {
                max: quantityDigits,
              }))
        }
        className="max-w-xs"
      />
      <InventoryFormError code={state.error} />
      <SavedNotice saved={state.saved} />
      <div>
        <Button type="submit" size="lg" className="h-10" disabled={pending}>
          {category
            ? pending
              ? tItem("saving")
              : tItem("save")
            : pending
              ? t("creating")
              : t("create")}
        </Button>
      </div>
    </form>
  );
}
