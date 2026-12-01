import type messages from "../../../../../messages/en.json";

/**
 * Every refusal the pattern forms can show: one per message in
 * `Patterns.errors`, so a service error without a message fails typecheck.
 */
export type PatternError = keyof (typeof messages)["Patterns"]["errors"];
