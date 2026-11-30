import type messages from "../../../../../messages/en.json";

/**
 * Every refusal the inventory forms can show: one per message in
 * `Inventory.errors`, so a service error without a message fails typecheck.
 */
export type InventoryError = keyof (typeof messages)["Inventory"]["errors"];
