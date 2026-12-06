import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";

import { StockDialog } from "@/components/inventory/stock-dialog";
import { toEditable } from "@/components/inventory/variant-stock";
import { startOfDay } from "@/lib/dates";
import { minorUnitDigits, type Currency } from "@/lib/currencies";
import { editableNumber, fromMinorUnits, moneyFormat } from "@/lib/money";
import type { ListedTransaction } from "@/server/finances/transactions";
import { isFromProject, isOther } from "@/lib/transaction-types";

import { OtherTransactionDialog } from "./other-transaction-dialog";

/** The workspace's transactions, each with its edit button. */
export function TransactionList({
  transactions,
  currency,
}: {
  transactions: ListedTransaction[];
  currency: Currency;
}) {
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {transactions.map((transaction) => (
        <TransactionEntry
          key={transaction.id}
          transaction={transaction}
          currency={currency}
        />
      ))}
    </ul>
  );
}

function TransactionEntry({
  transaction,
  currency,
}: {
  transaction: ListedTransaction;
  currency: Currency;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const { stock, quantity, amount, project, buyer, note } = transaction;
  const date = format.dateTime(startOfDay(transaction.date), {
    dateStyle: "medium",
    timeZone: "UTC",
  });

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 p-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm">
          <span className="font-medium">
            {t(`Finances.types.${transaction.type}`)}
          </span>
          {stock && (
            <>
              {" · "}
              <Link
                href={`/inventory/variants/${stock.variantId}`}
                className="underline-offset-4 hover:underline"
              >
                {stock.itemName}
                {stock.variantName && ` · ${stock.variantName}`}
              </Link>
            </>
          )}
          {project && (
            <>
              {" · "}
              <Link
                href={`/projects/${project.id}`}
                className="underline-offset-4 hover:underline"
              >
                {project.name}
              </Link>
            </>
          )}
        </span>
        {stock && quantity !== null && (
          <span
            className={quantity < 0 ? "text-sm text-destructive" : "text-sm"}
          >
            {t(
              quantity < 0
                ? "Inventory.stock.removed"
                : "Inventory.stock.added",
              {
                quantity: t(`Inventory.units.${stock.unit}`, {
                  count: Math.abs(quantity),
                }),
              },
            )}
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {date}
          {stock && ` · ${stock.categoryName}`}
          {buyer && ` · ${t("Finances.boughtBy", { buyer })}`}
          {note && ` · ${note}`}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {amount !== null && (
          <span className="text-sm font-medium tabular-nums">
            {format.number(fromMinorUnits(amount, currency), {
              ...moneyFormat(currency),
              signDisplay: "exceptZero",
            })}
          </span>
        )}
        <EditTransaction transaction={transaction} currency={currency} />
      </div>
    </li>
  );
}

/** The dialog that edits or deletes the transaction, for its type. */
function EditTransaction({
  transaction,
  currency,
}: {
  transaction: ListedTransaction;
  currency: Currency;
}) {
  const t = useTranslations("Finances");
  const locale = useLocale();
  const { type, stock, quantity, amount } = transaction;

  if (isOther(type)) {
    const digits = minorUnitDigits(currency);
    return (
      <OtherTransactionDialog
        target={{
          edit: {
            id: transaction.id,
            type,
            amount: editableNumber(
              fromMinorUnits(Math.abs(amount ?? 0), currency),
              locale,
              { min: digits, max: digits },
            ),
            date: transaction.date,
            note: transaction.note ?? "",
          },
        }}
        currency={currency}
        label={t("edit")}
        variant="ghost"
      />
    );
  }
  // A project changes what it recorded, by moving.
  if (isFromProject(type) || !stock || quantity === null) return null;
  return (
    <StockDialog
      target={{
        edit: toEditable(
          {
            id: transaction.id,
            type,
            quantity,
            // What was paid, as the variant's history holds it.
            amount: amount === null ? null : Math.abs(amount),
            date: transaction.date,
            note: transaction.note,
          },
          currency,
          locale,
        ),
      }}
      unit={stock.unit}
      currency={currency}
      label={t("edit")}
      variant="ghost"
    />
  );
}
