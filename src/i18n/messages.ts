import en from "../../messages/en.json";
import srLatn from "../../messages/sr-Latn.json";

import type { Locale } from "./config";

/** The message catalogue of every locale. English is the reference. */
export const messages: Record<Locale, typeof en> = {
  en,
  "sr-Latn": srLatn,
};

type Catalogue = { [key: string]: string | Catalogue };

/**
 * The message keys (as dotted paths) that `catalogue` lacks compared with
 * `reference` (`missing`), and the ones it has that `reference` doesn't
 * (`extra`).
 */
export function catalogueKeyDifferences(
  reference: Catalogue,
  catalogue: Catalogue,
): { missing: string[]; extra: string[] } {
  const referenceKeys = new Set(keyPaths(reference));
  const catalogueKeys = new Set(keyPaths(catalogue));
  return {
    missing: [...referenceKeys].filter((key) => !catalogueKeys.has(key)),
    extra: [...catalogueKeys].filter((key) => !referenceKeys.has(key)),
  };
}

function keyPaths(catalogue: Catalogue, prefix = ""): string[] {
  return Object.entries(catalogue).flatMap(([key, value]) =>
    typeof value === "string"
      ? [`${prefix}${key}`]
      : keyPaths(value, `${prefix}${key}.`),
  );
}
