import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

/** "Low stock", marking a variant at or below its low-stock threshold. */
export function LowStockBadge() {
  const t = useTranslations("Inventory");
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
      <TriangleAlert className="size-3" aria-hidden />
      {t("lowStock")}
    </span>
  );
}
