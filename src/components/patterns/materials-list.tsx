import { useTranslations } from "next-intl";

import type { MaterialSlot } from "@/server/patterns/materials";

/** A pattern's material slots, in order. */
export function MaterialsList({ slots }: { slots: MaterialSlot[] }) {
  return (
    <ul className="flex flex-col">
      {slots.map((slot) => (
        <li key={slot.id} className="border-b py-2 last:border-b-0">
          <SlotText slot={slot} />
        </li>
      ))}
    </ul>
  );
}

/**
 * A slot as read: its label and quantity, then its kind of supply,
 * description and suggestion, e.g. "Color A – main · 100 grams" over
 * "Yarn · DK cotton · Suggested: Cotton DK · Rose".
 */
export function SlotText({ slot }: { slot: MaterialSlot }) {
  const t = useTranslations("Patterns.materials");
  const tUnits = useTranslations("Inventory.units");
  const named = (ref: { name: string; archived: boolean }) =>
    ref.archived ? t("archived", { name: ref.name }) : ref.name;
  const suggestion =
    slot.suggestedItem &&
    (slot.suggestedVariant
      ? t("itemVariant", {
          item: named(slot.suggestedItem),
          variant: named(slot.suggestedVariant),
        })
      : named(slot.suggestedItem));
  const details = [
    named(slot.category),
    slot.description,
    suggestion && t("suggested", { name: suggestion }),
  ].filter(Boolean);

  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <p className="flex flex-wrap justify-between gap-x-3">
        <span className="font-medium">{slot.label}</span>
        <span className="tabular-nums">
          {tUnits(slot.unit, { count: slot.quantity })}
        </span>
      </p>
      <p className="text-sm text-muted-foreground">{details.join(" · ")}</p>
    </div>
  );
}
