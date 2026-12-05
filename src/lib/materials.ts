import { quantityDigits, type ItemUnit } from "./units";

/** What a pattern's material slot asks for one piece, e.g. 100 grams. */
export type SlotAmount = { quantity: number; unit: ItemUnit };

/** How an inventory item is counted, and its skein size if it has one. */
export type ItemMeasure = {
  unit: ItemUnit;
  gramsPerSkein: number | null;
  metersPerSkein: number | null;
};

/**
 * How much of an item counted as `item` covers what `slot` asks for: the
 * same amount in the same unit, or grams and meters as skeins by the
 * item's skein size (rounded up to whole thousandths of a skein, so it
 * covers it). Null when the units don't relate.
 */
export function plannedQuantity(
  slot: SlotAmount,
  item: ItemMeasure,
): number | null {
  if (slot.unit === item.unit) return slot.quantity;
  if (item.unit !== "skein") return null;
  const perSkein =
    slot.unit === "gram"
      ? item.gramsPerSkein
      : slot.unit === "meter"
        ? item.metersPerSkein
        : null;
  if (!perSkein) return null;
  const scale = 10 ** quantityDigits;
  // Rounded first, so float noise (0.1 + 0.2) doesn't round up a whole step.
  const exact = Math.round((slot.quantity / perSkein) * scale * 1e6) / 1e6;
  return Math.ceil(exact) / scale;
}
