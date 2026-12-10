"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { refusal, type Refusable } from "@/lib/sent-values";
import {
  archiveCategory,
  createCategory,
  deleteCategory,
  restoreCategory,
  updateCategory,
} from "@/server/inventory/categories";
import {
  archiveItem,
  createItem,
  deleteItem,
  restoreItem,
  updateItem,
} from "@/server/inventory/items";
import {
  addVariant,
  archiveVariant,
  deleteVariant,
  restoreVariant,
  setLowStockThreshold,
  updateVariant,
} from "@/server/inventory/variants";
import {
  deleteTransaction,
  recordAdjustment,
  recordCount,
  recordPurchase,
  updateTransaction,
} from "@/server/ledger/transactions";
import type { FieldErrors, Result } from "@/server/result";
import { requireUser, requireWorkspaceContext } from "@/server/session";

import type { InventoryError } from "./errors";

// The inventory's server actions: each checks the session, calls the
// inventory module and reports its refusal, if any, as error codes the form
// shows (messages in `Inventory.errors`): one for the whole form, and one
// for each refused input, keyed by the name it is sent under. Every action
// is reachable by a direct POST, so nothing here trusts the form beyond what
// the module checks.

export type FormState = Refusable & {
  error: InventoryError | null;
  /** Why each refused input was refused, by the name it is sent under. */
  fieldErrors?: FieldErrors<InventoryError>;
  saved?: boolean;
};

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/** The `field.<id>` inputs of a form: field values by field id. */
function fieldValues(form: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (name.startsWith("field.")) values[name.slice(6)] = String(value);
  }
  return values;
}

/**
 * The category form's field rows, sent as parallel lists. New rows left
 * blank are dropped: the form starts with one. `rows` holds the form's row
 * of each field kept.
 */
function categoryFields(form: FormData) {
  const ids = form.getAll("fieldId").map(String);
  const names = form.getAll("fieldName").map(String);
  const kinds = form.getAll("fieldKind").map(String);
  const kept = names
    .map((name, row) => ({
      row,
      field: { id: ids[row] || undefined, name, kind: kinds[row] ?? "" },
    }))
    .filter(({ field }) => field.id || field.name.trim());
  return {
    fields: kept.map(({ field }) => field),
    rows: kept.map(({ row }) => row),
  };
}

/**
 * Field errors of a category's fields (`fieldName.<position>`) keyed by
 * the form's row instead, as the form lists them.
 */
function byRow(
  fieldErrors: FieldErrors<InventoryError> | undefined,
  rows: number[],
): FieldErrors<InventoryError> | undefined {
  if (!fieldErrors) return undefined;
  return Object.fromEntries(
    Object.entries(fieldErrors).map(([name, error]) => {
      const position = /^fieldName\.(\d+)$/.exec(name)?.[1];
      return [
        position === undefined ? name : `fieldName.${rows[Number(position)]}`,
        error,
      ];
    }),
  );
}

/**
 * The form state of a refusal: the form's error and its inputs', with what
 * the form sent.
 */
function refused(
  result: { error?: InventoryError; fieldErrors?: FieldErrors<InventoryError> },
  form: FormData,
): FormState {
  return {
    ...refusal(result.error ?? null, form),
    ...(result.fieldErrors && { fieldErrors: result.fieldErrors }),
  };
}

function failed(
  result: Result<unknown, InventoryError>,
  form: FormData,
): FormState | null {
  return result.ok ? null : refused(result, form);
}

// ── Categories ────────────────────────────────────────────────────────────────

export async function createCategoryAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const { locale } = await requireUser();
  const { fields, rows } = categoryFields(form);
  const result = await createCategory(ctx, {
    name: text(form, "name"),
    fields,
    defaultLowStockThreshold: text(form, "defaultLowStockThreshold"),
    typedIn: locale,
  });
  if (!result.ok) {
    return refused(
      { ...result, fieldErrors: byRow(result.fieldErrors, rows) },
      form,
    );
  }
  redirect("/inventory/categories");
}

export async function updateCategoryAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const { locale } = await requireUser();
  const { fields, rows } = categoryFields(form);
  const result = await updateCategory(ctx, {
    id: text(form, "id"),
    name: text(form, "name"),
    fields,
    defaultLowStockThreshold: text(form, "defaultLowStockThreshold"),
    typedIn: locale,
  });
  if (!result.ok) {
    return refused(
      { ...result, fieldErrors: byRow(result.fieldErrors, rows) },
      form,
    );
  }
  // Low-stock alerts may follow a new default threshold: the bell too.
  refresh();
  redirect("/inventory/categories");
}

/** Archive, restore or delete (`intent`) the category `id`. */
export async function categoryLifecycleAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const intent = text(form, "intent");
  if (intent === "delete") {
    const result = await deleteCategory(ctx, id);
    if (!result.ok) return refused(result, form);
    // Its variants' alerts go with it: the bell too.
    refresh();
    redirect("/inventory/categories");
  }
  const result =
    intent === "restore"
      ? await restoreCategory(ctx, id)
      : await archiveCategory(ctx, id);
  refresh();
  return failed(result, form) ?? { error: null };
}

// ── Items ─────────────────────────────────────────────────────────────────────

export async function createItemAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await createItem(ctx, {
    categoryId: text(form, "categoryId"),
    name: text(form, "name"),
    unit: text(form, "unit"),
    gramsPerSkein: text(form, "gramsPerSkein"),
    metersPerSkein: text(form, "metersPerSkein"),
    fieldValues: fieldValues(form),
  });
  if (!result.ok) return refused(result, form);
  // It may start out low, raising an alert: the bell too.
  refresh();
  redirect(`/inventory/items/${result.value.id}`);
}

export async function updateItemAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await updateItem(ctx, {
    id: text(form, "id"),
    name: text(form, "name"),
    unit: text(form, "unit"),
    gramsPerSkein: text(form, "gramsPerSkein"),
    metersPerSkein: text(form, "metersPerSkein"),
  });
  if (!result.ok) return refused(result, form);
  refresh();
  return { error: null, saved: true };
}

/** Archive, restore or delete (`intent`) the item `id`. */
export async function itemLifecycleAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const intent = text(form, "intent");
  if (intent === "delete") {
    const result = await deleteItem(ctx, id);
    if (!result.ok) return refused(result, form);
    // Its variants' alerts go with it: the bell too.
    refresh();
    redirect("/inventory");
  }
  const result =
    intent === "restore"
      ? await restoreItem(ctx, id)
      : await archiveItem(ctx, id);
  refresh();
  return failed(result, form) ?? { error: null };
}

// ── Variants ──────────────────────────────────────────────────────────────────

export async function addVariantAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await addVariant(ctx, {
    itemId: text(form, "itemId"),
    name: text(form, "name"),
    fieldValues: fieldValues(form),
  });
  if (!result.ok) return refused(result, form);
  refresh();
  return { error: null, saved: true };
}

export async function updateVariantAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await updateVariant(ctx, {
    id: text(form, "id"),
    name: text(form, "name"),
    fieldValues: fieldValues(form),
  });
  if (!result.ok) return refused(result, form);
  refresh();
  return { error: null, saved: true };
}

/** Sets the low-stock threshold of variant `id`: blank for the category's. */
export async function setLowStockThresholdAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const { locale } = await requireUser();
  const result = await setLowStockThreshold(ctx, {
    id: text(form, "id"),
    threshold: text(form, "threshold"),
    typedIn: locale,
  });
  if (!result.ok) return refused(result, form);
  refresh();
  return { error: null, saved: true };
}

/** Archive, restore or delete (`intent`) the variant `id`. */
export async function variantLifecycleAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const intent = text(form, "intent");
  const result =
    intent === "delete"
      ? await deleteVariant(ctx, id)
      : intent === "restore"
        ? await restoreVariant(ctx, id)
        : await archiveVariant(ctx, id);
  refresh();
  return failed(result, form) ?? { error: null };
}

// ── Stock ─────────────────────────────────────────────────────────────────────

/**
 * The stock change the form enters, with numbers as typed in the user's
 * language. An adjustment picks a `direction` (add or remove) and enters
 * the amount without a sign: phone number pads often lack a minus. An
 * amount typed with a sign anyway is sent blank, so it is refused rather
 * than turned around. (Counting enters the new total: see
 * `recordStockAction`.)
 */
async function stockChange(form: FormData) {
  const { locale } = await requireUser();
  const typed = text(form, "quantity").trim();
  const direction = text(form, "direction");
  const quantity =
    direction !== "add" && direction !== "remove"
      ? typed
      : /^[+-]/.test(typed)
        ? ""
        : direction === "remove"
          ? `-${typed}`
          : typed;
  return {
    quantity,
    totalPrice: text(form, "totalPrice"),
    date: text(form, "date"),
    note: text(form, "note"),
    typedIn: locale,
  };
}

/** Records a purchase (restock) or an adjustment (`type`) of variant `variantId`. */
export async function recordStockAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const input = {
    variantId: text(form, "variantId"),
    ...(await stockChange(form)),
  };
  const adjustment = text(form, "type") === "adjustment";
  const result =
    adjustment && text(form, "direction") === "count"
      ? await recordCount(ctx, { ...input, counted: text(form, "counted") })
      : adjustment
        ? await recordAdjustment(ctx, input)
        : await recordPurchase(ctx, input);
  if (!result.ok) return refused(result, form);
  refresh();
  return { error: null, saved: true };
}

export async function updateTransactionAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await updateTransaction(ctx, {
    id: text(form, "id"),
    ...(await stockChange(form)),
  });
  if (!result.ok) return refused(result, form);
  refresh();
  return { error: null, saved: true };
}

export async function deleteTransactionAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await deleteTransaction(ctx, text(form, "id"));
  if (!result.ok) return refused(result, form);
  refresh();
  return { error: null, saved: true };
}
