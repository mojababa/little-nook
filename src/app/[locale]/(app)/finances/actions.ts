"use server";

import { refresh } from "next/cache";

import { inputsRefusal, refusal, type Refusable } from "@/lib/sent-values";
import { isOther } from "@/lib/transaction-types";
import {
  deleteTransaction,
  recordOtherExpense,
  recordOtherIncome,
  updateTransaction,
} from "@/server/ledger/transactions";
import type { FieldErrors } from "@/server/result";
import { requireUser, requireWorkspaceContext } from "@/server/session";

import type { FinancesError } from "./errors";

// The finances' server actions: each checks the session, calls the ledger
// and reports its refusal, if any, as error codes the form shows (messages
// in `Finances.errors`): one for the whole form, and one for each refused
// input, keyed by the name it is sent under. Every action is reachable by
// a direct POST, so nothing here trusts the form beyond what the ledger
// checks.

export type FormState = Refusable & {
  error: FinancesError | null;
  /** Why each refused input was refused, by the name it is sent under. */
  fieldErrors?: FieldErrors<FinancesError>;
  saved?: boolean;
};

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/** The other expense or income the form enters, as typed in the user's language. */
async function otherInput(form: FormData) {
  const { locale } = await requireUser();
  return {
    amount: text(form, "amount"),
    date: text(form, "date"),
    note: text(form, "note"),
    typedIn: locale,
  };
}

/** Records an other expense or income (`type`). */
export async function recordOtherAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const type = text(form, "type");
  // Only a hand-made POST sends another type: not one to record here.
  if (!isOther(type)) throw new Error(`Not an other transaction: ${type}`);
  const input = await otherInput(form);
  const result =
    type === "other_income"
      ? await recordOtherIncome(ctx, input)
      : await recordOtherExpense(ctx, input);
  if (!result.ok) return inputsRefusal(result, form);
  refresh();
  return { error: null, saved: true };
}

/** Corrects the other expense or income `id`. */
export async function updateOtherAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await updateTransaction(ctx, {
    id: text(form, "id"),
    ...(await otherInput(form)),
  });
  if (!result.ok) return inputsRefusal(result, form);
  refresh();
  return { error: null, saved: true };
}

/**
 * Deletes the transaction `id`, as the other expense and income dialog
 * does. (The ledger deletes any type: stock changes are deleted from their
 * own dialog.)
 */
export async function deleteOtherAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await deleteTransaction(ctx, text(form, "id"));
  if (!result.ok) return refusal(result.error, form);
  // A stock change sent here by hand would change On hand: the bell too.
  refresh();
  return { error: null, saved: true };
}
