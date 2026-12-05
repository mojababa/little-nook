import type messages from "../../../../../messages/en.json";

/**
 * Every refusal the project forms can show: one per message in
 * `Projects.errors`, so a service error without a message fails typecheck.
 */
export type ProjectError = keyof (typeof messages)["Projects"]["errors"];
