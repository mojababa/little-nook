import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";

import type { Currency } from "@/lib/currencies";
import { fromMinorUnits, moneyFormat } from "@/lib/money";
import type { ProjectConsumption as Consumption } from "@/server/projects/consumption";

import { supplyName } from "./supply-name";

/**
 * What a finished project used of each supply, at the unit cost frozen
 * when it was finished, and its actual material cost.
 */
export function ProjectConsumption({
  consumption,
  currency,
}: {
  consumption: Consumption;
  currency: Currency;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const headingId = useId();
  const money = (minorUnits: number) =>
    format.number(fromMinorUnits(minorUnits, currency), moneyFormat(currency));

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-lg font-semibold tracking-tight">
        {t("Projects.consumption.title")}
      </h2>
      {consumption.supplies.length ? (
        <ul className="flex flex-col divide-y rounded-lg border">
          {consumption.supplies.map((supply) => (
            <li
              key={supply.id}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 p-3 sm:px-4"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">{supplyName(supply)}</span>
                <span className="text-sm text-muted-foreground">
                  {t(`Inventory.units.${supply.unit}`, {
                    count: supply.quantity,
                  })}
                  {" · "}
                  {t("Projects.consumption.each", {
                    price: money(supply.unitCost),
                  })}
                </span>
              </div>
              <span className="tabular-nums">{money(supply.cost)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          {t("Projects.consumption.none")}
        </p>
      )}
      <p className="flex justify-between gap-3 font-medium">
        {t("Projects.consumption.total")}
        <span className="tabular-nums">{money(consumption.total)}</span>
      </p>
    </section>
  );
}
