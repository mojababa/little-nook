import { useFormatter, useTranslations } from "next-intl";

import type { Currency } from "@/lib/currencies";
import { fromMinorUnits, moneyFormat } from "@/lib/money";
import type { FinanceTotals as Totals } from "@/server/finances/reports";

/** A period's income, expenses and profit, each with what it is made of. */
export function FinanceTotals({
  totals,
  currency,
}: {
  totals: Totals;
  currency: Currency;
}) {
  const t = useTranslations("Finances.reports");
  const format = useFormatter();
  const money = (amount: number) =>
    format.number(fromMinorUnits(amount, currency), moneyFormat(currency));

  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      <div className="flex flex-col gap-1 rounded-lg border p-4">
        <dt className="text-sm text-muted-foreground">{t("profit")}</dt>
        <dd className="text-3xl font-semibold">
          {format.number(fromMinorUnits(totals.profit, currency), {
            ...moneyFormat(currency),
            signDisplay: "exceptZero",
          })}
        </dd>
        <dd className="text-xs text-muted-foreground">{t("profitHint")}</dd>
      </div>
      <Tile
        label={t("income")}
        total={money(totals.income)}
        parts={[
          [t("sales"), money(totals.sales)],
          [t("otherIncome"), money(totals.otherIncome)],
        ]}
      />
      <Tile
        label={t("expenses")}
        total={money(totals.expenses)}
        parts={[
          [t("materialPurchases"), money(totals.materialPurchases)],
          [t("otherExpenses"), money(totals.otherExpenses)],
        ]}
      />
    </dl>
  );
}

function Tile({
  label,
  total,
  parts,
}: {
  label: string;
  total: string;
  parts: [string, string][];
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold">{total}</dd>
      <dd>
        <dl className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          {parts.map(([name, amount]) => (
            <div key={name} className="flex justify-between gap-2">
              <dt>{name}</dt>
              <dd className="tabular-nums">{amount}</dd>
            </div>
          ))}
        </dl>
      </dd>
    </div>
  );
}
