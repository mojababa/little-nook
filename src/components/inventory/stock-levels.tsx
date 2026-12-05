import { useTranslations } from "next-intl";

import type { ItemUnit } from "@/lib/units";
import type { Stock } from "@/server/ledger/stock";

/**
 * "On hand: 5 skeins · Reserved: 2 skeins · Available: 3 skeins", with
 * Available below 0 marked as a shortfall.
 */
export function StockLevels({
  stock,
  unit,
  className,
}: {
  stock: Pick<Stock, "onHand" | "reserved" | "available">;
  unit: ItemUnit;
  className?: string;
}) {
  const t = useTranslations("Inventory");
  const quantity = (count: number) => t(`units.${unit}`, { count });
  return (
    <span className={className}>
      {t("onHand", { quantity: quantity(stock.onHand) })}
      {" · "}
      {t("reserved", { quantity: quantity(stock.reserved) })}
      {" · "}
      <span className={stock.available < 0 ? "text-destructive" : undefined}>
        {t("available", { quantity: quantity(stock.available) })}
      </span>
    </span>
  );
}
