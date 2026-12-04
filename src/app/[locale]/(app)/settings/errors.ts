import type messages from "../../../../../messages/en.json";

/**
 * Every refusal the settings forms can show: one per message in
 * `AppPages.settings.errors`, so a service error without a message fails
 * typecheck.
 */
export type SettingsError =
  keyof (typeof messages)["AppPages"]["settings"]["errors"];
