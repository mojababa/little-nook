import type { FieldErrors } from "@/server/result";

import type { CategoryField } from "./categories";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` can be a record id (ids reach services from URLs). */
export function isId(value: string): boolean {
  return uuidPattern.test(value);
}

/**
 * The number typed in `input`, with a decimal point or comma (Serbian writes
 * 2,5). Undefined when it isn't a plain decimal number.
 */
export function parseDecimal(input: string): number | undefined {
  const text = input.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(text)) return undefined;
  return Number(text);
}

/**
 * A variant's field values, keyed by field id, as stored: trimmed, numbers
 * written with a decimal point, and blank values and unknown fields left out.
 * Number fields that don't hold a number are refused, each keyed by its
 * input's name (`field.<id>`).
 */
export function normalizeFieldValues(
  fields: CategoryField[],
  values: Record<string, string> = {},
): {
  normalized: Record<string, string>;
  fieldErrors: FieldErrors<"invalid-number">;
} {
  const normalized: Record<string, string> = {};
  const fieldErrors: FieldErrors<"invalid-number"> = {};
  for (const field of fields) {
    const value = values[field.id]?.trim();
    if (!value) continue;
    if (field.kind !== "number") {
      normalized[field.id] = value;
      continue;
    }
    const number = parseDecimal(value);
    if (number === undefined) {
      fieldErrors[`field.${field.id}`] = "invalid-number";
    } else {
      normalized[field.id] = String(number);
    }
  }
  return { normalized, fieldErrors };
}
