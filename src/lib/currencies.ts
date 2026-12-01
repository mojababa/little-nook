/**
 * Currencies a workspace can use (ISO 4217), in the order the signup picker
 * shows them. Display names come from `Intl.DisplayNames` in the UI locale.
 */
export const currencies = [
  "EUR",
  "USD",
  "GBP",
  "RSD",
  "BAM",
  "MKD",
  "CHF",
  "CAD",
  "AUD",
  "NZD",
  "SEK",
  "NOK",
  "DKK",
  "ISK",
  "PLN",
  "CZK",
  "HUF",
  "RON",
  "BGN",
  "TRY",
  "UAH",
  "ILS",
  "ZAR",
  "BRL",
  "MXN",
  "ARS",
  "CLP",
  "COP",
  "INR",
  "JPY",
  "CNY",
  "KRW",
  "SGD",
  "HKD",
  "TWD",
  "THB",
  "MYR",
  "IDR",
  "PHP",
  "VND",
  "AED",
  "SAR",
] as const;

export type Currency = (typeof currencies)[number];

/** The currency's name in `locale`, e.g. "Serbian Dinar" or "srpski dinar". */
export function currencyName(code: Currency, locale: string): string {
  return new Intl.DisplayNames([locale], { type: "currency" }).of(code) ?? code;
}

/** The currencies above that have no minor units (ISO 4217 exponent 0). */
const wholeUnitCurrencies: readonly Currency[] = [
  "ISK",
  "CLP",
  "JPY",
  "KRW",
  "VND",
];

/**
 * How many decimal places the currency's minor unit takes (ISO 4217): money
 * is stored as a whole number of minor units, e.g. cents for EUR and yen for
 * JPY. Fixed per currency, so stored amounts keep their meaning.
 */
export function minorUnitDigits(code: Currency): 0 | 2 {
  return wholeUnitCurrencies.includes(code) ? 0 : 2;
}

export function isCurrency(value: unknown): value is Currency {
  return (currencies as readonly unknown[]).includes(value);
}
