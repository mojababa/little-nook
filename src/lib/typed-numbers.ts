import type { Locale } from "@/i18n/config";

import { hoursDigits } from "./patterns";
import { markupDigits } from "./pricing";
import { quantityDigits } from "./units";

// Numbers as users type them in forms, in their language.

/**
 * The amount typed in `input`, in minor units of a currency whose minor unit
 * takes `digits` decimals. Undefined unless it is a plain amount of 0 or
 * more, exact to the minor unit.
 */
export function parseMoney(
  input: string,
  digits: number,
  typedIn?: Locale,
): number | undefined {
  const decimal = parseExactDecimal(input, {
    wholeDigits: 12,
    digits,
    typedIn,
  });
  if (!decimal || decimal.negative) return undefined;
  return Number(decimal.whole + decimal.fraction.padEnd(digits, "0"));
}

/**
 * The quantity typed in `input`, as stored. Undefined unless it is a plain
 * number, exact to `quantityDigits` decimals.
 */
export function parseQuantity(
  input: string,
  typedIn?: Locale,
): string | undefined {
  const decimal = parseExactDecimal(input, {
    wholeDigits: 11,
    digits: quantityDigits,
    typedIn,
  });
  if (!decimal) return undefined;
  const { negative, whole, fraction } = decimal;
  return `${negative ? "-" : ""}${whole}${fraction && `.${fraction}`}`;
}

/**
 * The hours typed in `input`, as stored. Undefined unless it is a plain
 * number above 0, exact to `hoursDigits` decimals.
 */
export function parseHours(
  input: string,
  typedIn?: Locale,
): string | undefined {
  const decimal = parseExactDecimal(input, {
    wholeDigits: 6,
    digits: hoursDigits,
    typedIn,
  });
  if (!decimal || decimal.negative) return undefined;
  const hours = `${decimal.whole}${decimal.fraction && `.${decimal.fraction}`}`;
  return Number(hours) > 0 ? hours : undefined;
}

/**
 * The percentage typed in `input`, e.g. a markup, as stored. Undefined
 * unless it is a plain number of 0 or more below 10 000, exact to
 * `markupDigits` decimals.
 */
export function parsePercent(
  input: string,
  typedIn?: Locale,
): string | undefined {
  const decimal = parseExactDecimal(input, {
    wholeDigits: 4,
    digits: markupDigits,
    typedIn,
  });
  if (!decimal || decimal.negative) return undefined;
  return `${decimal.whole}${decimal.fraction && `.${decimal.fraction}`}`;
}

/** Counts of things, like stitches or pieces to make, are kept below this. */
const maxCount = 100_000;

/**
 * The count typed in `input`, e.g. of stitches. Undefined unless it is a
 * whole number of 1 or more, without separators.
 */
export function parseCount(input: string): number | undefined {
  const text = input.trim();
  if (!/^\d+$/.test(text)) return undefined;
  const count = Number(text);
  return count >= 1 && count < maxCount ? count : undefined;
}

/**
 * The decimal number typed in `input`, with a decimal point or comma
 * (Serbian writes 2,5), split into its parts with trailing zeros dropped.
 * Undefined unless it fits in `wholeDigits` and `digits` decimals, and
 * when it looks grouped by `typedIn`'s thousands separator.
 */
function parseExactDecimal(
  input: string,
  {
    wholeDigits,
    digits,
    typedIn,
  }: { wholeDigits: number; digits: number; typedIn?: Locale },
) {
  const match = /^(-?)(\d+)(?:([.,])(\d+))?$/.exec(input.trim());
  if (!match) return undefined;
  const [, sign, wholeTyped, mark, fractionTyped = ""] = match;
  const looksGrouped =
    typedIn !== undefined &&
    mark === thousandsSeparator(typedIn) &&
    /^[1-9]\d{0,2}$/.test(wholeTyped) &&
    fractionTyped.length === 3;
  if (looksGrouped) return undefined;
  const whole = wholeTyped.replace(/^0+(?=\d)/, "");
  const fraction = fractionTyped.replace(/0+$/, "");
  if (whole.length > wholeDigits || fraction.length > digits) return undefined;
  return { negative: sign === "-", whole, fraction };
}

/** How `locale` groups thousands: "," in English, "." in Serbian. */
function thousandsSeparator(locale: Locale): string | undefined {
  return new Intl.NumberFormat(locale)
    .formatToParts(1000)
    .find((part) => part.type === "group")?.value;
}

/** Quantities are stored below this, with `quantityDigits` decimals. */
export const maxQuantity = 1e11;

/** A stored decimal (numeric columns read as text) as a number. */
export function fromDecimal(decimal: string | null): number | null {
  return decimal === null ? null : Number(decimal);
}
