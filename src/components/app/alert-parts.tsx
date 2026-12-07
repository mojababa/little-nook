import { useFormatter, useTranslations } from "next-intl";

import { startOfDay } from "@/lib/dates";
import type { LowStockNotification } from "@/server/notifications/notifications";

// What low-stock and due-soon alerts say, the same on the notifications
// page and on Home.

type LowVariant = LowStockNotification["variant"];

/** A variant running low, by its item's name and its own. */
export function variantLabel(variant: LowVariant): string {
  return variant.name
    ? `${variant.itemName} · ${variant.name}`
    : variant.itemName;
}

/** How much of the variant is left, and at what it alerts. */
export function StockLeft({ variant }: { variant: LowVariant }) {
  const t = useTranslations();
  const quantity = (count: number) =>
    t(`Inventory.units.${variant.unit}`, { count });
  return variant.threshold === null
    ? t("Inventory.available", { quantity: quantity(variant.available) })
    : t("Notifications.left", {
        quantity: quantity(variant.available),
        threshold: quantity(variant.threshold),
      });
}

/** Formats a due date (YYYY-MM-DD) as alerts show it. */
export function useDueDate(): (dueDate: string) => string {
  const format = useFormatter();
  return (dueDate) =>
    format.dateTime(startOfDay(dueDate), {
      dateStyle: "medium",
      timeZone: "UTC",
    });
}
