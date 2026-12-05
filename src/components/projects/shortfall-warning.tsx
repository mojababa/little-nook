"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import type { Shortfall } from "@/server/projects/materials";

import { supplyName } from "./supply-name";

/**
 * Warns of the variants a change left the project short of: reserved all
 * the same, so this says what to buy, not what went wrong.
 */
export function ShortfallWarning({
  shortfalls,
}: {
  shortfalls: Shortfall[] | undefined;
}) {
  const t = useTranslations();
  if (!shortfalls?.length) return null;
  return (
    <div
      role="status"
      className="flex gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm"
    >
      <TriangleAlert
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400"
      />
      <div className="flex flex-col gap-1">
        <p className="font-medium">{t("Projects.shortfall.title")}</p>
        <ul>
          {shortfalls.map((shortfall) => (
            <li key={shortfall.variantId}>
              {t("Projects.shortfall.entry", {
                name: supplyName(shortfall.itemName, shortfall.name),
                quantity: t(`Inventory.units.${shortfall.unit}`, {
                  count: shortfall.short,
                }),
              })}
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">{t("Projects.shortfall.hint")}</p>
      </div>
    </div>
  );
}
