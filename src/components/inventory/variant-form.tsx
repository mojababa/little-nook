"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import {
  addVariantAction,
  updateVariantAction,
  type FormState,
} from "@/app/[locale]/(app)/inventory/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import { CheckedInput } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { CategoryField } from "@/server/inventory/categories";

import { FieldInputs, sentFieldValues } from "./field-inputs";
import { InventoryFormError, SavedNotice } from "./form-status";

const initialState: FormState = { error: null };

/**
 * Adds a variant to an item, or edits one. An item without variations edits
 * its only variant's details without a name (`named: false`).
 */
export function VariantForm({
  target,
  fields,
  suggestions,
  named = true,
  defaults,
}: {
  target: { itemId: string } | { variantId: string };
  fields: CategoryField[];
  suggestions: Record<string, string[]>;
  named?: boolean;
  defaults?: { name: string; fieldValues: Record<string, string> };
}) {
  const t = useTranslations("Inventory");
  const adding = "itemId" in target;
  const [state, action, pending] = useActionState(
    adding ? addVariantAction : updateVariantAction,
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(
    state.fieldErrors,
    useTranslations("Inventory.errors"),
  );
  const nameId = useId();

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-4"
    >
      {adding ? (
        <input type="hidden" name="itemId" value={target.itemId} />
      ) : (
        <input type="hidden" name="id" value={target.variantId} />
      )}
      {named ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={nameId}>{t("variants.name")}</Label>
          <CheckedInput
            id={nameId}
            name="name"
            defaultValue={sent.value("name") ?? defaults?.name}
            placeholder={t("variants.namePlaceholder")}
            error={errors.name}
          />
        </div>
      ) : (
        <input type="hidden" name="name" value={defaults?.name ?? ""} />
      )}
      <FieldInputs
        fields={fields}
        values={sentFieldValues(sent) ?? defaults?.fieldValues}
        suggestions={suggestions}
        errors={errors}
      />
      <InventoryFormError code={state.error} />
      {!adding && <SavedNotice saved={state.saved} />}
      <div>
        <Button
          type="submit"
          variant={adding ? "outline" : "default"}
          disabled={pending}
        >
          {adding
            ? pending
              ? t("variants.adding")
              : t("variants.add")
            : pending
              ? t("item.saving")
              : t("item.save")}
        </Button>
      </div>
    </form>
  );
}
