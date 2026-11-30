/** What an inventory item's stock is counted in. */
export const itemUnits = ["piece", "skein", "gram", "meter"] as const;

export type ItemUnit = (typeof itemUnits)[number];

export function isItemUnit(value: unknown): value is ItemUnit {
  return (itemUnits as readonly unknown[]).includes(value);
}
