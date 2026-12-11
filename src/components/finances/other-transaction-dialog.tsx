"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useId, useState } from "react";

import {
  deleteOtherAction,
  recordOtherAction,
  updateOtherAction,
  type FormState,
} from "@/app/[locale]/(app)/finances/actions";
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
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Currency } from "@/lib/currencies";
import { today } from "@/lib/dates";
import type { OtherType } from "@/lib/transaction-types";

import { FinancesFormError } from "./form-error";

const initialState: FormState = { error: null };

/** A recorded other expense or income as the edit form starts from it. */
export type EditableOther = {
  id: string;
  type: OtherType;
  /** Without a sign, as typed in the locale. */
  amount: string;
  date: string;
  note: string;
};

/** What the dialog records (`record`) or edits or deletes (`edit`). */
export type OtherDialogTarget = { record: OtherType } | { edit: EditableOther };

/**
 * A button opening a form that records an other expense or income, or
 * edits or deletes a recorded one. It closes once saved or deleted.
 */
export function OtherTransactionDialog({
  target,
  currency,
  label,
  variant = "outline",
}: {
  target: OtherDialogTarget;
  currency: Currency;
  label: string;
  variant?: "default" | "outline" | "ghost";
}) {
  const t = useTranslations("Finances");
  const [open, setOpen] = useState(false);
  // Remounting the form on every opening starts it afresh (today's date).
  const [opened, setOpened] = useState(0);
  const type = "record" in target ? target.record : target.edit.type;
  const expense = type === "other_expense";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpened((count) => count + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant={variant}
            size={variant === "ghost" ? "sm" : "default"}
          />
        }
      >
        {label}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {"edit" in target
              ? t("other.editTitle", { type: t(`typeNames.${type}`) })
              : t(expense ? "addExpense" : "addIncome")}
          </DialogTitle>
          <DialogDescription>
            {"edit" in target
              ? t("other.editIntro")
              : t(expense ? "other.expenseIntro" : "other.incomeIntro")}
          </DialogDescription>
        </DialogHeader>
        <OtherForm
          key={opened}
          target={target}
          type={type}
          currency={currency}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function OtherForm({
  target,
  type,
  currency,
  onDone,
}: {
  target: OtherDialogTarget;
  type: OtherType;
  currency: Currency;
  onDone: () => void;
}) {
  const t = useTranslations("Finances.other");
  const editing = "edit" in target ? target.edit : undefined;
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await (editing ? updateOtherAction : recordOtherAction)(
        previous,
        form,
      );
      if (next.saved) onDone();
      return next;
    },
    initialState,
  );
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(
    state.fieldErrors,
    useTranslations("Finances.errors"),
  );
  const ids = { amount: useId(), date: useId(), note: useId() };

  return (
    <>
      <form
        ref={formRef}
        // Sent from onSubmit, not `action`: a form action resets the form,
        // which would clear what was typed when the save is refused.
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          startTransition(() => action(form));
        }}
        className="flex flex-col gap-4"
      >
        {editing ? (
          <input type="hidden" name="id" value={editing.id} />
        ) : (
          <input type="hidden" name="type" value={type} />
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.amount}>{t("amount", { currency })}</Label>
          <NumberInput
            id={ids.amount}
            name="amount"
            {...moneyHints(currency)}
            required
            defaultValue={editing?.amount}
            error={errors.amount}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.date}>{t("date")}</Label>
          <CheckedInput
            id={ids.date}
            name="date"
            type="date"
            required
            defaultValue={editing?.date ?? today()}
            error={errors.date}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.note}>{t("note")}</Label>
          <Input
            id={ids.note}
            name="note"
            defaultValue={editing?.note}
            placeholder={t(
              type === "other_expense"
                ? "expensePlaceholder"
                : "incomePlaceholder",
            )}
            className="h-10"
          />
        </div>

        <FinancesFormError code={state.error} />

        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
          <DialogClose render={<Button type="button" variant="outline" />}>
            {t("cancel")}
          </DialogClose>
        </div>
      </form>
      {editing && <DeleteOther id={editing.id} onDeleted={onDone} />}
    </>
  );
}

/** Deletes the transaction, after asking: below its edit form. */
function DeleteOther({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const t = useTranslations("Finances.other");
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await deleteOtherAction(previous, form);
      if (!next.error) onDeleted();
      return next;
    },
    initialState,
  );
  return (
    <form action={action} className="flex flex-col gap-2 border-t pt-4">
      <input type="hidden" name="id" value={id} />
      <div>
        <Button
          type="submit"
          variant="destructive"
          disabled={pending}
          onClick={(event) => {
            if (!window.confirm(t("confirmDelete"))) event.preventDefault();
          }}
        >
          {t("delete")}
        </Button>
      </div>
      <FinancesFormError code={state.error} />
    </form>
  );
}
