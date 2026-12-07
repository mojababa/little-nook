import type { PeriodSearchParams } from "@/lib/periods";
import type { TransactionFilters } from "@/server/finances/transactions";

/**
 * The transaction list's filters, as the URL holds them: on the list
 * and the CSV export alike, so an export follows the filtered view.
 */
export type TransactionSearchParams = {
  type: string;
  from: string;
  to: string;
  category: string;
};

/** The filters in a URL, read with `get` (blank when one isn't there). */
export function readTransactionSearchParams(
  get: (name: keyof TransactionSearchParams) => string | null | undefined,
): TransactionSearchParams {
  return {
    type: get("type") ?? "",
    from: get("from") ?? "",
    to: get("to") ?? "",
    category: get("category") ?? "",
  };
}

/** What the filters in the URL ask `listTransactions` for. */
export function transactionFilters(
  params: TransactionSearchParams,
): TransactionFilters {
  return {
    type: params.type,
    from: params.from,
    to: params.to,
    categoryId: params.category,
  };
}

/** The reports' period, as the URL holds it (blank when one isn't there). */
export function readPeriodSearchParams(
  get: (name: keyof PeriodSearchParams) => string | null | undefined,
): PeriodSearchParams {
  return {
    period: get("period") ?? "",
    from: get("from") ?? "",
    to: get("to") ?? "",
  };
}

/** A page's search params, as Next.js hands them over. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** The first value of the search param `name`, if any. */
export function firstValue(params: SearchParams, name: string) {
  const value = params[name];
  return Array.isArray(value) ? value[0] : value;
}
