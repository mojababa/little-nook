import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";

import { startOfDay } from "@/lib/dates";
import { minorUnitDigits, type Currency } from "@/lib/currencies";
import { editableNumber, fromMinorUnits, moneyFormat } from "@/lib/money";
import { isFromProject, type StockType } from "@/lib/transaction-types";
import { quantityDigits, type ItemUnit } from "@/lib/units";
import type { Variant } from "@/server/inventory/items";
import type { Transaction } from "@/server/ledger/transactions";
import type { Reservation } from "@/server/projects/materials";

import { LowStockBadge } from "./low-stock-badge";
import { LowStockThreshold } from "./low-stock-threshold";
import { StockLevels } from "./stock-levels";
import { VariantReservations } from "./variant-reservations";
import { StockDialog, type EditableTransaction } from "./stock-dialog";

/**
 * A variant's On hand, Reserved, Available and average cost, with Restock
 * and Correct count while it takes new stock (`active`), its low-stock
 * alert, the projects reserving it and its transaction history.
 */
export function VariantStock({
  variant,
  unit,
  currency,
  categoryDefault,
  active,
  reservations,
  history,
}: {
  variant: Variant;
  unit: ItemUnit;
  currency: Currency;
  /** The low-stock threshold of its category's variants by default. */
  categoryDefault: number | null;
  active: boolean;
  reservations: Reservation[];
  history: Transaction[];
}) {
  const t = useTranslations("Inventory");
  const locale = useLocale();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <StockSummary variant={variant} unit={unit} currency={currency} />
        {active && (
          <div className="flex flex-wrap gap-2">
            <StockDialog
              target={{
                record: "purchase",
                variantId: variant.id,
                onHand: variant.onHand,
              }}
              unit={unit}
              currency={currency}
              label={t("stock.restock")}
              variant="default"
            />
            <StockDialog
              target={{
                record: "adjustment",
                variantId: variant.id,
                onHand: variant.onHand,
              }}
              unit={unit}
              currency={currency}
              label={t("stock.adjust")}
            />
          </div>
        )}
      </div>

      {active && (
        <section className="flex flex-col gap-3">
          <h3 className="font-semibold tracking-tight">
            {t("threshold.title")}
          </h3>
          <LowStockThreshold
            variant={variant}
            unit={unit}
            categoryDefault={categoryDefault}
          />
        </section>
      )}

      <VariantReservations reservations={reservations} unit={unit} />

      <section className="flex flex-col gap-3">
        <h3 className="font-semibold tracking-tight">{t("stock.history")}</h3>
        {history.length ? (
          <ul className="flex flex-col divide-y rounded-lg border">
            {history.map((transaction) => (
              <HistoryEntry
                key={transaction.id}
                transaction={transaction}
                unit={unit}
                currency={currency}
                editable={
                  // A project changes what it recorded, by moving.
                  isFromProject(transaction.type)
                    ? null
                    : toEditable(
                        { ...transaction, type: transaction.type },
                        currency,
                        locale,
                      )
                }
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("stock.noHistory")}
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * "On hand: 5 skeins · Reserved: 2 skeins · Available: 3 skeins", Low stock,
 * and "Average cost: €3.20 per skein".
 */
export function StockSummary({
  variant,
  unit,
  currency,
}: {
  variant: Variant;
  unit: ItemUnit;
  currency: Currency;
}) {
  const t = useTranslations("Inventory");
  const format = useFormatter();
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <StockLevels stock={variant} unit={unit} className="font-medium" />
      {variant.lowStock && <LowStockBadge />}
      <span className="text-muted-foreground">
        {variant.averageUnitCost === null
          ? t("stock.noCost")
          : t("stock.averageCost", {
              cost: t(`perUnit.${unit}`, {
                cost: format.number(
                  fromMinorUnits(variant.averageUnitCost, currency),
                  moneyFormat(currency),
                ),
              }),
            })}
      </span>
    </p>
  );
}

function HistoryEntry({
  transaction,
  unit,
  currency,
  editable,
}: {
  transaction: Transaction;
  unit: ItemUnit;
  currency: Currency;
  /** Null for one a project recorded, which isn't edited here. */
  editable: EditableTransaction | null;
}) {
  const t = useTranslations("Inventory");
  const format = useFormatter();
  const { quantity, amount } = transaction;
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 p-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm">
          <span className="font-medium">
            {t(`stock.types.${transaction.type}`)}
          </span>{" "}
          <span className={quantity < 0 ? "text-destructive" : undefined}>
            {t(quantity < 0 ? "stock.removed" : "stock.added", {
              quantity: t(`units.${unit}`, { count: Math.abs(quantity) }),
            })}
          </span>
          {amount !== null && (
            <>
              {" · "}
              {format.number(
                fromMinorUnits(amount, currency),
                moneyFormat(currency),
              )}
            </>
          )}
        </span>
        <span className="text-xs text-muted-foreground">
          {format.dateTime(startOfDay(transaction.date), {
            dateStyle: "medium",
            timeZone: "UTC",
          })}
          {transaction.note && ` · ${transaction.note}`}
        </span>
        {transaction.type === "consumption" && (
          <span className="text-xs text-muted-foreground">
            {transaction.project ? (
              <Link
                href={`/projects/${transaction.project.id}`}
                className="underline underline-offset-4"
              >
                {t("stock.usedFor", { project: transaction.project.name })}
              </Link>
            ) : (
              t("stock.usedForDeleted")
            )}
          </span>
        )}
      </div>
      {editable && (
        <StockDialog
          target={{ edit: editable }}
          unit={unit}
          currency={currency}
          label={t("stock.edit")}
          variant="ghost"
        />
      )}
    </li>
  );
}

/** What the edit form starts from: numbers as typed in `locale`. */
export function toEditable(
  transaction: Omit<Transaction, "type" | "project"> & { type: StockType },
  currency: Currency,
  locale: string,
): EditableTransaction {
  const digits = minorUnitDigits(currency);
  return {
    id: transaction.id,
    type: transaction.type,
    quantity: editableNumber(Math.abs(transaction.quantity), locale, {
      max: quantityDigits,
    }),
    removed: transaction.quantity < 0,
    totalPrice:
      transaction.amount === null
        ? null
        : editableNumber(fromMinorUnits(transaction.amount, currency), locale, {
            min: digits,
            max: digits,
          }),
    date: transaction.date,
    note: transaction.note ?? "",
  };
}
