import type { Locale } from "@/i18n/config";
import { err, ok, type Result } from "@/server/result";
import { maxQuantity, parseQuantity } from "@/server/typed-numbers";

// A variant runs low when its Available quantity drops to or below its
// threshold: its own, or else its category's default. Without either it
// never does. Available is On hand less what projects In progress or
// Paused reserve, so reserving runs a variant low as using it up does.

export type LowStock = {
  /** The variant's own threshold; null to use its category's default. */
  lowStockThreshold: number | null;
  /** The threshold that applies to it; null for none. */
  effectiveThreshold: number | null;
  /** Whether Available is at or below the effective threshold. */
  lowStock: boolean;
};

/** A variant's own low-stock threshold and its category's default. */
export type Thresholds = { own: number | null; categoryDefault: number | null };

/** Whether a variant with `available` and these thresholds runs low. */
export function lowStockOf(
  available: number,
  { own, categoryDefault }: Thresholds,
): LowStock {
  const effective = own ?? categoryDefault;
  return {
    lowStockThreshold: own,
    effectiveThreshold: effective,
    lowStock: effective !== null && available <= effective,
  };
}

/**
 * The threshold typed in `input`, as stored: null when blank (none), else
 * a quantity of 0 or more.
 */
export function parseThreshold(
  input: string | undefined,
  typedIn?: Locale,
): Result<string | null, "invalid-threshold"> {
  if (!input?.trim()) return ok(null);
  const threshold = parseQuantity(input, typedIn);
  if (
    threshold === undefined ||
    Number(threshold) < 0 ||
    Number(threshold) >= maxQuantity
  ) {
    return err("invalid-threshold");
  }
  return ok(threshold);
}
