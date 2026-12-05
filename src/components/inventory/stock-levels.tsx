import { useTranslations } from "next-intl";

import type { ItemUnit } from "@/lib/units";
import type { Stock } from "@/server/ledger/stock";

/**
 * "On hand: 5 skeins · Reserved: 2 skeins · Available: 3 skeins". Brief
 * (On hand only) when nothing is reserved, unless `always` shows all three.
 * Available below 0 shows as a shortfall would.
 */
export function StockLevels({
  stock,
  unit,
  always = false,
  className,
}: {
  stock: Pick<Stock, "onHand" | "reserved" | "available">;
  unit: ItemUnit;
  always?: boolean;
  className?: string;
}) {
  const t = useTranslations("Inventory");
  const quantity = (count: number) => t(`units.${unit}`, { count });
  const onHand = t("onHand", { quantity: quantity(stock.onHand) });
  if (!always && stock.reserved === 0) {
    return <span className={className}>{onHand}</span>;
  }
  return (
    <span className={className}>
      {onHand}
      {" · "}
      {t("reserved", { quantity: quantity(stock.reserved) })}
      {" · "}
      <span className={stock.available < 0 ? "text-destructive" : undefined}>
        {t("available", { quantity: quantity(stock.available) })}
      </span>
    </span>
  );
}
