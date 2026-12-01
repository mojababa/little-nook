import { minorUnitDigits, type Currency } from "./currencies";

/** An amount stored in minor units (e.g. cents), in whole currency units. */
export function fromMinorUnits(amount: number, currency: Currency): number {
  return amount / 10 ** minorUnitDigits(currency);
}

/**
 * Number format options for showing money in `currency`: with every minor
 * unit a stored amount can have, even where the locale's usual format shows
 * none (e.g. Hungarian forint shows 12.50, not 12.5 or 13).
 */
export function moneyFormat(currency: Currency) {
  return {
    style: "currency" as const,
    currency,
    minimumFractionDigits: minorUnitDigits(currency),
    maximumFractionDigits: minorUnitDigits(currency),
  };
}

/**
 * A number as a form field shows it for editing in `locale`: without
 * grouping, so the services read it back exactly (e.g. "1234,5" in Serbian).
 */
export function editableNumber(
  value: number,
  locale: string,
  fractionDigits: { min?: number; max: number },
): string {
  return new Intl.NumberFormat(locale, {
    useGrouping: false,
    minimumFractionDigits: fractionDigits.min ?? 0,
    maximumFractionDigits: fractionDigits.max,
  }).format(value);
}
