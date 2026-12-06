import { and, desc, eq, gte, lte } from "drizzle-orm";

import {
  categories,
  items,
  projects,
  transactions,
  variants,
} from "@/db/schema";
import { minorUnitDigits } from "@/lib/currencies";
import { isCalendarDate } from "@/lib/dates";
import {
  isTransactionType,
  moneyOutTypes,
  type TransactionType,
} from "@/lib/transaction-types";
import type { ItemUnit } from "@/lib/units";
import { getWorkspace } from "@/server/accounts/workspaces";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";

/** A transaction as the workspace's transaction list shows it. */
export type ListedTransaction = {
  id: string;
  type: TransactionType;
  /** As `YYYY-MM-DD`. */
  date: string;
  /**
   * Money received (positive) or paid (negative), in minor units of the
   * workspace currency; null for none. A consumption has none: the stock
   * it used was paid for when it was bought.
   */
  amount: number | null;
  /** The change to On hand, in the item's unit; null for no stock. */
  quantity: number | null;
  /** The variant whose stock changed; null for other expenses and income. */
  stock: {
    variantId: string;
    /** Empty for the only variant of an item without variations. */
    variantName: string;
    itemId: string;
    itemName: string;
    unit: ItemUnit;
    categoryId: string;
    categoryName: string;
  } | null;
  /** For a sale: the project sold, while it exists; null otherwise. */
  project: { id: string; name: string } | null;
  /** For a sale: who bought it; null when not given. */
  buyer: string | null;
  note: string | null;
};

/**
 * What to narrow the transaction list to. Each is optional, and one that
 * can't be read (as a hand-edited URL may send) is ignored.
 */
export type TransactionFilters = {
  /** One transaction type. */
  type?: string;
  /** The first day to include, as `YYYY-MM-DD`. */
  from?: string;
  /** The last day to include, as `YYYY-MM-DD`. */
  to?: string;
  /** The inventory category whose stock changed. */
  categoryId?: string;
};

/**
 * The workspace's transactions of every type, latest date first, narrowed
 * to `filters`.
 */
export async function listTransactions(
  ctx: WorkspaceContext,
  filters: TransactionFilters = {},
): Promise<ListedTransaction[]> {
  const { type, from, to, categoryId } = readFilters(filters);
  const rows = await ctx.db
    .select({
      id: transactions.id,
      type: transactions.type,
      date: transactions.date,
      amount: transactions.amount,
      quantity: transactions.quantity,
      note: transactions.note,
      buyer: transactions.buyer,
      projectId: projects.id,
      projectName: projects.name,
      variantId: variants.id,
      variantName: variants.name,
      itemId: items.id,
      itemName: items.name,
      unit: items.unit,
      categoryId: categories.id,
      categoryName: categories.name,
    })
    .from(transactions)
    .leftJoin(variants, eq(variants.id, transactions.variantId))
    .leftJoin(items, eq(items.id, variants.itemId))
    .leftJoin(categories, eq(categories.id, items.categoryId))
    .leftJoin(
      projects,
      and(
        eq(projects.id, transactions.projectId),
        eq(transactions.type, "sale"),
      ),
    )
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        type ? eq(transactions.type, type) : undefined,
        from ? gte(transactions.date, from) : undefined,
        to ? lte(transactions.date, to) : undefined,
        categoryId ? eq(items.categoryId, categoryId) : undefined,
      ),
    )
    .orderBy(
      desc(transactions.date),
      desc(transactions.createdAt),
      desc(transactions.id),
    );
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    date: row.date,
    amount:
      row.amount === null || row.type === "consumption"
        ? null
        : signedAmount(row.type, row.amount),
    quantity: row.quantity === null ? null : Number(row.quantity),
    stock:
      row.variantId === null
        ? null
        : {
            variantId: row.variantId,
            variantName: row.variantName!,
            itemId: row.itemId!,
            itemName: row.itemName!,
            unit: row.unit!,
            categoryId: row.categoryId!,
            categoryName: row.categoryName!,
          },
    project:
      row.projectId === null
        ? null
        : { id: row.projectId, name: row.projectName! },
    buyer: row.buyer,
    note: row.note,
  }));
}

/** The words the CSV is written with, in the user's language. */
export type CsvLabels = {
  columns: Record<CsvColumn, string>;
  types: Record<TransactionType, string>;
  units: Record<ItemUnit, string>;
};

const csvColumns = [
  "date",
  "type",
  "category",
  "item",
  "variant",
  "quantity",
  "unit",
  "amount",
  "currency",
  "note",
] as const;

type CsvColumn = (typeof csvColumns)[number];

/**
 * The transactions `listTransactions` lists for `filters`, as CSV (RFC 4180,
 * with CRLF line ends) for a spreadsheet: a header row, then one row per
 * transaction. Amounts are in the workspace currency with a decimal point,
 * positive for money received and negative for money paid; quantities
 * likewise, negative for less stock.
 */
export async function exportTransactionsCsv(
  ctx: WorkspaceContext,
  filters: TransactionFilters,
  labels: CsvLabels,
): Promise<string> {
  const [listed, { currency }] = await Promise.all([
    listTransactions(ctx, filters),
    getWorkspace(ctx),
  ]);
  const digits = minorUnitDigits(currency);
  const rows = listed.map((transaction): Record<CsvColumn, string> => ({
    date: transaction.date,
    type: labels.types[transaction.type],
    category: transaction.stock?.categoryName ?? "",
    item: transaction.stock?.itemName ?? "",
    variant: transaction.stock?.variantName ?? "",
    quantity: transaction.quantity === null ? "" : String(transaction.quantity),
    unit: transaction.stock ? labels.units[transaction.stock.unit] : "",
    amount:
      transaction.amount === null ? "" : csvAmount(transaction.amount, digits),
    currency: transaction.amount === null ? "" : currency,
    note: transaction.note ?? "",
  }));
  const numeric = new Set<CsvColumn>(["date", "quantity", "amount"]);
  return [labels.columns, ...rows]
    .map((row) =>
      csvColumns
        .map((column) =>
          numeric.has(column) ? row[column] : csvText(row[column]),
        )
        .join(","),
    )
    .map((line) => `${line}\r\n`)
    .join("");
}

/**
 * Text as a CSV cell: quoted when it holds a comma, quote or line break, and
 * kept from being run as a formula by a spreadsheet (a leading `=`, `+`,
 * `-` or `@`) by a leading apostrophe.
 */
function csvText(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * Minor units as a decimal in whole units, exactly: -123450 → "-1234.50".
 * Written by hand, not with a locale's number format: a CSV is read by
 * spreadsheets, which want one plain format whatever the user's language.
 */
function csvAmount(minorUnits: number, digits: number): string {
  const sign = minorUnits < 0 ? "-" : "";
  const text = String(Math.abs(minorUnits)).padStart(digits + 1, "0");
  if (!digits) return `${sign}${text}`;
  return `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

/** The filters that can be read; the rest left out. */
function readFilters(filters: TransactionFilters) {
  const date = (text?: string) =>
    text && isCalendarDate(text) ? text : undefined;
  return {
    type: isTransactionType(filters.type) ? filters.type : undefined,
    from: date(filters.from),
    to: date(filters.to),
    categoryId:
      filters.categoryId && isId(filters.categoryId)
        ? filters.categoryId
        : undefined,
  };
}

/** A stored amount, signed: negative for money paid. */
function signedAmount(type: TransactionType, amount: number): number {
  return moneyOutTypes.includes(type) ? -amount : amount;
}
