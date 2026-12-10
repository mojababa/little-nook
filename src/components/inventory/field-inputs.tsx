"use client";

import { useId } from "react";

import type { InventoryError } from "@/app/[locale]/(app)/inventory/errors";
import type { SentForm } from "@/components/app/use-sent-values";
import { Label } from "@/components/ui/label";
import type { FieldErrors } from "@/server/result";
import type { CategoryField } from "@/server/inventory/categories";

import { CheckedInput, NumberInput } from "./form-inputs";

/** The field values a refused form sent, by field id: none unless refused. */
export function sentFieldValues(
  sent: SentForm,
): Record<string, string> | undefined {
  if (!sent.values) return undefined;
  const values: Record<string, string> = {};
  for (const [name, [value]] of Object.entries(sent.values)) {
    if (name.startsWith("field.")) values[name.slice("field.".length)] = value;
  }
  return values;
}

/**
 * An input per category field, sent as `field.<id>`. Values already in use
 * in the category are suggested, so the same colour is spelled the same way.
 */
export function FieldInputs({
  fields,
  values = {},
  suggestions = {},
  errors = {},
}: {
  fields: CategoryField[];
  values?: Record<string, string>;
  /** Values in use, by field id. */
  suggestions?: Record<string, string[]>;
  /** The form's field errors: those of `field.<id>` show here. */
  errors?: FieldErrors<InventoryError>;
}) {
  const idPrefix = useId();
  if (!fields.length) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((field) => {
        const id = `${idPrefix}-${field.id}`;
        const options = suggestions[field.id] ?? [];
        const FieldInput = field.kind === "number" ? NumberInput : CheckedInput;
        return (
          <div key={field.id} className="flex flex-col gap-2">
            <Label htmlFor={id}>{field.name}</Label>
            <FieldInput
              id={id}
              name={`field.${field.id}`}
              defaultValue={values[field.id] ?? ""}
              error={errors[`field.${field.id}`]}
              list={options.length ? `${id}-options` : undefined}
              autoComplete="off"
            />
            {options.length > 0 && (
              <datalist id={`${id}-options`}>
                {options.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
            )}
          </div>
        );
      })}
    </div>
  );
}
