import type messages from "../../../../../messages/en.json";

/**
 * Every refusal the offer forms can show: one per message in
 * `Offers.errors`, so a service error without a message fails typecheck.
 */
export type OfferError = keyof (typeof messages)["Offers"]["errors"];
