/** What an inventory item's stock is counted in. */
export const itemUnits = ["piece", "skein", "gram", "meter"] as const;

export type ItemUnit = (typeof itemUnits)[number];

export function isItemUnit(value: unknown): value is ItemUnit {
  return (itemUnits as readonly unknown[]).includes(value);
}

/** Quantities are counted to this many decimals, e.g. 0.5 skein or 2.125 m. */
export const quantityDigits = 3;
