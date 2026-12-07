import { cn } from "cn";
import { useFormatter, useTranslations } from "next-intl";

import type { Currency } from "@/lib/currencies";
import { startOfDay } from "@/lib/dates";
import { fromMinorUnits, moneyFormat } from "@/lib/money";
import type { MonthTotals } from "@/server/finances/reports";

/**
 * Income and expenses by month, as paired columns on one money axis, each
 * month's figures in a tooltip on hover or focus, and all of them in a
 * table for whoever would rather read them (or can't tell the colours
 * apart).
 */
export function MonthlyChart({
  months,
  currency,
}: {
  months: MonthTotals[];
  currency: Currency;
}) {
  const t = useTranslations("Finances.reports");
  const format = useFormatter();
  const money = (amount: number, signed = false) =>
    format.number(fromMinorUnits(amount, currency), {
      ...moneyFormat(currency),
      ...(signed && { signDisplay: "exceptZero" as const }),
    });
  const monthName = (month: string, style: "short" | "long") =>
    format.dateTime(startOfDay(`${month}-01`), {
      month: style,
      ...(style === "long" && { year: "numeric" }),
      timeZone: "UTC",
    });

  const ticks = axisTicks(
    Math.max(...months.flatMap((month) => [month.income, month.expenses])),
  );
  const top = ticks.at(-1)!;
  const height = (amount: number) => `${(amount / top) * 100}%`;
  // Past a year, every third month is named, and on a narrow screen every
  // other month of a year, so the names don't collide.
  const named = (index: number) => months.length <= 12 || index % 3 === 0;
  const narrowNamed = (index: number) =>
    months.length <= 12 ? index % 2 === 0 : index % 6 === 0;

  return (
    <figure className="flex flex-col gap-4">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-lg font-semibold tracking-tight">
          {t("byMonth")}
        </span>
        <span className="flex gap-4 text-sm text-muted-foreground">
          <LegendKey className="bg-chart-income">{t("income")}</LegendKey>
          <LegendKey className="bg-chart-expenses">{t("expenses")}</LegendKey>
        </span>
      </figcaption>

      <div className="flex gap-2">
        {/* The money axis: its ticks from the top down. */}
        <div
          aria-hidden
          className="relative h-48 w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums"
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2"
              style={{ bottom: height(tick) }}
            >
              {format.number(fromMinorUnits(tick, currency), {
                style: "currency",
                currency,
                notation: "compact",
              })}
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="relative h-48">
            {ticks.map((tick) => (
              <div
                key={tick}
                aria-hidden
                className="absolute inset-x-0 border-t border-border"
                style={{ bottom: height(tick) }}
              />
            ))}
            <ol className="absolute inset-0 flex">
              {months.map((month, index) => (
                <li
                  key={month.month}
                  tabIndex={0}
                  aria-label={t("monthSummary", {
                    month: monthName(month.month, "long"),
                    income: money(month.income),
                    expenses: money(month.expenses),
                  })}
                  className="group relative flex h-full flex-1 items-end justify-center gap-0.5 outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
                >
                  <Column amount={height(month.income)} income />
                  <Column amount={height(month.expenses)} />
                  <div
                    role="tooltip"
                    className={cn(
                      "pointer-events-none absolute bottom-full z-10 mb-2 hidden w-max flex-col gap-1 rounded-md border bg-popover p-2 text-xs text-popover-foreground shadow-md group-hover:flex group-focus-visible:flex",
                      index < 2
                        ? "left-0"
                        : index >= months.length - 2
                          ? "right-0"
                          : "left-1/2 -translate-x-1/2",
                    )}
                  >
                    <span className="font-medium">
                      {monthName(month.month, "long")}
                    </span>
                    <TooltipRow
                      label={t("income")}
                      value={money(month.income)}
                      className="bg-chart-income"
                    />
                    <TooltipRow
                      label={t("expenses")}
                      value={money(month.expenses)}
                      className="bg-chart-expenses"
                    />
                    <TooltipRow
                      label={t("profit")}
                      value={money(month.income - month.expenses, true)}
                    />
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <ol aria-hidden className="flex text-xs text-muted-foreground">
            {months.map((month, index) => (
              <li
                key={month.month}
                className={cn(
                  "flex-1 text-center",
                  !narrowNamed(index) && "max-sm:invisible",
                )}
              >
                {named(index) && monthName(month.month, "short")}
              </li>
            ))}
          </ol>
        </div>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">
          {t("showTable")}
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-4 font-medium">{t("month")}</th>
                <th className="py-1 pr-4 text-right font-medium">
                  {t("income")}
                </th>
                <th className="py-1 pr-4 text-right font-medium">
                  {t("expenses")}
                </th>
                <th className="py-1 text-right font-medium">{t("profit")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {months.map((month) => (
                <tr key={month.month}>
                  <td className="py-1 pr-4">
                    {monthName(month.month, "long")}
                  </td>
                  <td className="py-1 pr-4 text-right">
                    {money(month.income)}
                  </td>
                  <td className="py-1 pr-4 text-right">
                    {money(month.expenses)}
                  </td>
                  <td className="py-1 text-right">
                    {money(month.income - month.expenses, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** One month's column: as tall as `amount` of the axis, none for 0. */
function Column({ amount, income }: { amount: string; income?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "w-[40%] max-w-6 rounded-t-[4px]",
        income ? "bg-chart-income" : "bg-chart-expenses",
      )}
      style={{ height: amount }}
    />
  );
}

function LegendKey({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2.5 rounded-sm", className)} />
      {children}
    </span>
  );
}

function TooltipRow({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <span className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className={cn("size-2 rounded-sm", className ?? "invisible")}
        />
        {label}
      </span>
      <span className="tabular-nums">{value}</span>
    </span>
  );
}

/**
 * The money axis's ticks, in minor units, from 0 up: four or five steps of
 * a round size (1, 2 or 5 times a power of ten) reaching at least `max`.
 */
function axisTicks(max: number): number[] {
  if (max <= 0) return [0, 100];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const count = Math.ceil(max / step);
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}
