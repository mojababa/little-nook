import type messages from "../../../../../messages/en.json";

/**
 * Every refusal the finances forms can show: one per message in
 * `Finances.errors`, so a service error without a message fails typecheck.
 */
export type FinancesError = keyof (typeof messages)["Finances"]["errors"];
