"use client";

import { useTranslations } from "next-intl";

import type { InventoryError } from "@/app/[locale]/(app)/inventory/errors";

/** Why an inventory form was refused, if it was. */
export function InventoryFormError({ code }: { code: InventoryError | null }) {
  const t = useTranslations("Inventory.errors");
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(code)}
    </p>
  );
}

/** "Saved." after an edit form went through. */
export function SavedNotice({ saved }: { saved?: boolean }) {
  const t = useTranslations("Inventory.item");
  if (!saved) return null;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {t("saved")}
    </p>
  );
}
