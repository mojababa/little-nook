/** The changes to a variant's stock. */
export const stockTypes = [
  /** Stock bought: raises On hand and records what was paid. */
  "purchase",
  /** A correction of the count, up or down, with no money involved. */
  "adjustment",
] as const;

/** Money paid or received for anything but stock. */
export const otherTypes = [
  /** Money paid for anything but stock, e.g. shipping or a market fee. */
  "other_expense",
  /** Money received for anything but a sale, e.g. a tip. */
  "other_income",
] as const;

/** Every type of ledger transaction. */
export const transactionTypes = [...stockTypes, ...otherTypes] as const;

export type StockType = (typeof stockTypes)[number];
export type OtherType = (typeof otherTypes)[number];
export type TransactionType = (typeof transactionTypes)[number];

/** Whether `type` is a transaction type (e.g. one read from a URL). */
export function isTransactionType(type: unknown): type is TransactionType {
  return (transactionTypes as readonly unknown[]).includes(type);
}

/** Whether `type` is money paid or received for anything but stock. */
export function isOther(type: unknown): type is OtherType {
  return (otherTypes as readonly unknown[]).includes(type);
}

/** The types whose amount is money paid, rather than received. */
export const moneyOutTypes: readonly TransactionType[] = [
  "purchase",
  "other_expense",
];
