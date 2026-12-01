"use client";

import { useLocale, useTranslations } from "next-intl";
import { startTransition, useActionState, useId, useState } from "react";

import {
  deleteTransactionAction,
  recordStockAction,
  updateTransactionAction,
  type FormState,
} from "@/app/[locale]/(app)/inventory/actions";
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
import type { ItemUnit } from "@/lib/units";
import type { TransactionType } from "@/server/ledger/transactions";

import { InventoryFormError } from "./form-status";

const initialState: FormState = { error: null };

/** What the dialog records or edits. */
export type StockDialogTarget =
  | { record: TransactionType; variantId: string; onHand: number }
  | { edit: EditableTransaction };

/**
 * How an adjustment changes the count: to what was counted (only when
 * recording one), or by an amount added or removed.
 */
type Direction = "count" | "add" | "remove";

/** The words that differ between restocking and correcting a count. */
const copy = {
  purchase: {
    title: "stock.restock",
    intro: "stock.restockIntro",
    quantity: "stock.quantity",
    notePlaceholder: "stock.notePlaceholder",
  },
  adjustment: {
    title: "stock.adjust",
    intro: "stock.adjustIntro",
    quantity: "stock.change",
    notePlaceholder: "stock.notePlaceholderAdjustment",
  },
} as const;

/** A recorded transaction as the edit form starts from it. */
export type EditableTransaction = {
  id: string;
  type: TransactionType;
  /** Without a sign, as typed in the locale; `removed` says which way. */
  quantity: string;
  removed: boolean;
  /** For a purchase, as typed in the locale. */
  totalPrice: string | null;
  date: string;
  note: string;
};

/**
 * A button opening a form that records a purchase or an adjustment of a
 * variant (`record`), or edits or deletes a recorded one (`edit`). It
 * closes once saved.
 */
export function StockDialog({
  target,
  unit,
  currency,
  label,
  variant = "outline",
}: {
  target: StockDialogTarget;
  unit: ItemUnit;
  currency: Currency;
  label: string;
  variant?: "default" | "outline" | "ghost";
}) {
  const t = useTranslations("Inventory");
  const [open, setOpen] = useState(false);
  // Remounting the form on every opening starts it afresh (today's date).
  const [opened, setOpened] = useState(0);
  const type = "record" in target ? target.record : target.edit.type;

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
              ? t("stock.editTitle", { type: t(`stock.typeNames.${type}`) })
              : t(copy[type].title)}
          </DialogTitle>
          <DialogDescription>
            {"edit" in target ? t("stock.editIntro") : t(copy[type].intro)}
          </DialogDescription>
        </DialogHeader>
        <StockForm
          key={opened}
          target={target}
          type={type}
          unit={unit}
          currency={currency}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function StockForm({
  target,
  type,
  unit,
  currency,
  onDone,
}: {
  target: StockDialogTarget;
  type: TransactionType;
  unit: ItemUnit;
  currency: Currency;
  onDone: () => void;
}) {
  const t = useTranslations("Inventory");
  const locale = useLocale();
  const editing = "edit" in target ? target.edit : undefined;
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await (
        editing ? updateTransactionAction : recordStockAction
      )(previous, form);
      if (!next.error) onDone();
      return next;
    },
    initialState,
  );
  const ids = {
    quantity: useId(),
    onHand: useId(),
    price: useId(),
    date: useId(),
    note: useId(),
  };
  const unitName = t(`unitNames.${unit}`).toLocaleLowerCase(locale);
  // An adjustment stores the difference, so editing one changes that.
  const directions: Direction[] = editing
    ? ["add", "remove"]
    : ["count", "add", "remove"];
  const [direction, setDirection] = useState<Direction>(
    editing ? (editing.removed ? "remove" : "add") : "count",
  );
  const counting = type === "adjustment" && direction === "count";

  return (
    <>
      <form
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
          <>
            <input type="hidden" name="type" value={type} />
            <input
              type="hidden"
              name="variantId"
              value={"record" in target ? target.variantId : ""}
            />
          </>
        )}

        {type === "adjustment" && (
          <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
            {directions.map((option) => (
              <label key={option} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="direction"
                  value={option}
                  checked={direction === option}
                  onChange={() => setDirection(option)}
                />
                {t(`stock.directions.${option}`)}
              </label>
            ))}
          </fieldset>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.quantity}>
            {counting
              ? t("stock.counted", { unit: unitName })
              : t(copy[type].quantity, { unit: unitName })}
          </Label>
          <Input
            id={ids.quantity}
            name="quantity"
            inputMode="decimal"
            autoComplete="off"
            required
            defaultValue={editing?.quantity}
            aria-describedby={counting ? ids.onHand : undefined}
            className="h-10"
          />
          {counting && "record" in target && (
            <p id={ids.onHand} className="text-xs text-muted-foreground">
              {t("onHand", {
                quantity: t(`units.${unit}`, { count: target.onHand }),
              })}
            </p>
          )}
        </div>

        {type === "purchase" && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={ids.price}>
              {t("stock.totalPrice", { currency })}
            </Label>
            <Input
              id={ids.price}
              name="totalPrice"
              inputMode="decimal"
              autoComplete="off"
              required
              defaultValue={editing?.totalPrice ?? undefined}
              className="h-10"
            />
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.date}>{t("stock.date")}</Label>
          <Input
            id={ids.date}
            name="date"
            type="date"
            required
            defaultValue={editing?.date ?? today()}
            className="h-10"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.note}>{t("stock.note")}</Label>
          <Input
            id={ids.note}
            name="note"
            defaultValue={editing?.note}
            placeholder={t(copy[type].notePlaceholder)}
            className="h-10"
          />
        </div>

        <InventoryFormError code={state.error} />

        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? t("stock.saving") : t("stock.save")}
          </Button>
          <DialogClose render={<Button type="button" variant="outline" />}>
            {t("stock.cancel")}
          </DialogClose>
        </div>
      </form>
      {editing && <DeleteTransaction id={editing.id} onDeleted={onDone} />}
    </>
  );
}

/** Deletes the transaction, after asking: below its edit form. */
function DeleteTransaction({
  id,
  onDeleted,
}: {
  id: string;
  onDeleted: () => void;
}) {
  const t = useTranslations("Inventory");
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await deleteTransactionAction(previous, form);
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
            if (!window.confirm(t("stock.confirmDelete"))) {
              event.preventDefault();
            }
          }}
        >
          {t("stock.delete")}
        </Button>
      </div>
      <InventoryFormError code={state.error} />
    </form>
  );
}

/** Today in the user's time zone, as `YYYY-MM-DD`. */
function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
