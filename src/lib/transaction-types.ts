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

/** What a project's moves record, rather than the user directly. */
export const projectTypes = [
  /**
   * Material a finished project used: lowers On hand, at the variant's
   * average unit cost when it was finished, frozen on the transaction.
   */
  "consumption",
  /**
   * A finished project sold: the money received for it, with the offer it
   * was a piece of and who bought it. No stock changes.
   */
  "sale",
] as const;

/** Every type of ledger transaction. */
export const transactionTypes = [
  ...stockTypes,
  ...otherTypes,
  ...projectTypes,
] as const;

export type StockType = (typeof stockTypes)[number];
export type OtherType = (typeof otherTypes)[number];
export type ProjectType = (typeof projectTypes)[number];
export type TransactionType = (typeof transactionTypes)[number];

/** Whether `type` is a transaction type (e.g. one read from a URL). */
export function isTransactionType(type: unknown): type is TransactionType {
  return (transactionTypes as readonly unknown[]).includes(type);
}

/** Whether `type` is recorded by a project's moves, not by the user. */
export function isFromProject(type: unknown): type is ProjectType {
  return (projectTypes as readonly unknown[]).includes(type);
}

/** Whether `type` is money paid or received for anything but stock. */
export function isOther(type: unknown): type is OtherType {
  return (otherTypes as readonly unknown[]).includes(type);
}

/** The types whose amount is money received, rather than paid. */
export const moneyInTypes: readonly TransactionType[] = [
  "sale",
  "other_income",
];

/** The types whose amount is money paid, rather than received. */
export const moneyOutTypes: readonly TransactionType[] = [
  "purchase",
  "other_expense",
];
