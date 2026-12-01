import { and, desc, eq, lte, sql } from "drizzle-orm";

import type { Executor } from "@/db/client";
import {
  categories,
  items,
  transactions,
  transactionType,
  variants,
} from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { minorUnitDigits } from "@/lib/currencies";
import { quantityDigits } from "@/lib/units";
import { getWorkspace } from "@/server/accounts/workspaces";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { err, ok, type Result } from "@/server/result";

/** What the user enters for a variant's stock change. */
type StockChangeInput = {
  /** The change to On hand: bought for a purchase, signed for an adjustment. */
  quantity: string;
  /** For a purchase: what was paid for all of it, in the workspace currency. */
  totalPrice?: string;
  /** As `YYYY-MM-DD`. */
  date: string;
  /** Optional; blank for none. */
  note?: string;
  /**
   * The language the numbers were typed in. Its thousands separator before
   * three digits is refused rather than read as a decimal mark (a Serbian
   * "1.500" means 1500, and so does an English "1,500").
   */
  typedIn?: Locale;
};

type StockChangeError = "invalid-quantity" | "invalid-price" | "invalid-date";

type VariantError = "variant-not-found" | "variant-archived";

/** Records stock bought for a variant: raises On hand by `quantity`. */
export function recordPurchase(
  ctx: WorkspaceContext,
  input: StockChangeInput & { variantId: string; totalPrice: string },
): Promise<Result<{ id: string }, StockChangeError | VariantError>> {
  return recordStockChange(ctx, "purchase", input);
}

/**
 * Records a correction of a variant's count, e.g. after counting the stash:
 * changes On hand by `quantity` (negative for less), with no money involved.
 */
export function recordAdjustment(
  ctx: WorkspaceContext,
  input: Omit<StockChangeInput, "totalPrice"> & { variantId: string },
): Promise<Result<{ id: string }, StockChangeError | VariantError>> {
  return recordStockChange(ctx, "adjustment", input);
}

/**
 * Records what was counted of a variant, e.g. after counting the stash: an
 * adjustment by the difference from On hand, so On hand becomes `counted`.
 * Refused when nothing would change.
 */
export async function recordCount(
  ctx: WorkspaceContext,
  input: Omit<StockChangeInput, "quantity" | "totalPrice"> & {
    variantId: string;
    counted: string;
  },
): Promise<
  Result<
    { id: string },
    "invalid-count" | "invalid-date" | VariantError | "count-unchanged"
  >
> {
  const counted = parseQuantity(input.counted, input.typedIn);
  if (!counted || Number(counted) < 0) return err("invalid-count");
  const dated = validateDated(input);
  if (!dated.ok) return dated;

  return ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    // Counts of the same variant take turns, so a form sent twice records
    // the difference once. Locked before findActiveVariant shares the row.
    if (isId(input.variantId)) {
      await tx
        .select({ id: variants.id })
        .from(variants)
        .where(theVariant(scope, input.variantId))
        .for("update");
    }
    const variant = await findActiveVariant(scope, input.variantId);
    if (!variant.ok) return variant;
    // Against what was on hand on the count's date, so a purchase dated
    // after it stays on top. In numeric, so it is exact to the decimal.
    const [{ difference }] = await tx
      .select({
        difference: sql<string>`${counted}::numeric - coalesce(sum(${transactions.quantity}), 0)`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspaceId, ctx.workspaceId),
          eq(transactions.variantId, variant.value.id),
          lte(transactions.date, dated.value.date),
        ),
      );
    if (Number(difference) === 0) return err("count-unchanged");
    if (Math.abs(Number(difference)) >= maxQuantity) {
      return err("invalid-count");
    }

    const [transaction] = await tx
      .insert(transactions)
      .values({
        workspaceId: ctx.workspaceId,
        type: "adjustment",
        variantId: variant.value.id,
        quantity: difference,
        ...dated.value,
      })
      .returning({ id: transactions.id });
    return ok({ id: transaction.id });
  });
}

async function recordStockChange(
  ctx: WorkspaceContext,
  type: TransactionType,
  input: StockChangeInput & { variantId: string },
): Promise<Result<{ id: string }, StockChangeError | VariantError>> {
  const change = await validateStockChange(ctx, type, input);
  if (!change.ok) return change;

  return ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    const variant = await findActiveVariant(scope, input.variantId);
    if (!variant.ok) return variant;
    const [transaction] = await tx
      .insert(transactions)
      .values({
        workspaceId: ctx.workspaceId,
        type,
        variantId: variant.value.id,
        ...change.value,
      })
      .returning({ id: transactions.id });
    return ok({ id: transaction.id });
  });
}

/**
 * Corrects a transaction's quantity, price (purchases only), date and note.
 * On hand and the unit cost follow, as they are derived from transactions.
 */
export async function updateTransaction(
  ctx: WorkspaceContext,
  input: StockChangeInput & { id: string },
): Promise<Result<undefined, StockChangeError | "not-found">> {
  if (!isId(input.id)) return err("not-found");
  const [transaction] = await ctx.db
    .select({ type: transactions.type })
    .from(transactions)
    .where(theTransaction(ctx, input.id));
  if (!transaction) return err("not-found");
  const change = await validateStockChange(ctx, transaction.type, input);
  if (!change.ok) return change;

  // A transaction keeps its type, so filtering on it again keeps the change
  // valid for it even if it were replaced in the meantime.
  const [updated] = await ctx.db
    .update(transactions)
    .set(change.value)
    .where(
      and(
        theTransaction(ctx, input.id),
        eq(transactions.type, transaction.type),
      ),
    )
    .returning({ id: transactions.id });
  return updated ? ok() : err("not-found");
}

/**
 * Deletes a transaction recorded by mistake. On hand and the unit cost
 * follow, as they are derived from transactions.
 */
export async function deleteTransaction(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found">> {
  if (!isId(id)) return err("not-found");
  const [deleted] = await ctx.db
    .delete(transactions)
    .where(theTransaction(ctx, id))
    .returning({ id: transactions.id });
  return deleted ? ok() : err("not-found");
}

/** The condition picking one of the workspace's transactions. */
function theTransaction(ctx: WorkspaceContext, id: string) {
  return and(
    eq(transactions.id, id),
    eq(transactions.workspaceId, ctx.workspaceId),
  );
}

/** The columns a stock change of `type` stores, checked. */
async function validateStockChange(
  ctx: WorkspaceContext,
  type: TransactionType,
  input: StockChangeInput,
): Promise<
  Result<
    {
      quantity: string;
      amount: number | null;
      date: string;
      note: string | null;
    },
    StockChangeError
  >
> {
  const quantity = parseQuantity(input.quantity, input.typedIn);
  // A purchase adds stock; an adjustment changes it either way.
  const valid =
    type === "purchase" ? Number(quantity) > 0 : Number(quantity) !== 0;
  if (!quantity || !valid) return err("invalid-quantity");

  let amount: number | null = null;
  if (type === "purchase") {
    const { currency } = await getWorkspace(ctx);
    const paid = parseMoney(
      input.totalPrice ?? "",
      minorUnitDigits(currency),
      input.typedIn,
    );
    if (paid === undefined) return err("invalid-price");
    amount = paid;
  }

  const dated = validateDated(input);
  if (!dated.ok) return dated;
  return ok({ quantity, amount, ...dated.value });
}

/** The date and note every transaction records, checked. */
function validateDated(
  input: Pick<StockChangeInput, "date" | "note">,
): Result<{ date: string; note: string | null }, "invalid-date"> {
  const date = input.date.trim();
  if (!isCalendarDate(date)) return err("invalid-date");
  return ok({ date, note: input.note?.trim() || null });
}

export type Transaction = {
  id: string;
  type: TransactionType;
  /** The change to On hand, in the item's unit: negative for less stock. */
  quantity: number;
  /** What was paid, in minor units of the workspace currency; null for none. */
  amount: number | null;
  /** As `YYYY-MM-DD`. */
  date: string;
  note: string | null;
};

export type TransactionType = (typeof transactionType.enumValues)[number];

/** The variant's transactions, latest date first: where its stock went. */
export async function listVariantTransactions(
  ctx: WorkspaceContext,
  variantId: string,
): Promise<Transaction[]> {
  if (!isId(variantId)) return [];
  const rows = await ctx.db
    .select({
      id: transactions.id,
      type: transactions.type,
      quantity: transactions.quantity,
      amount: transactions.amount,
      date: transactions.date,
      note: transactions.note,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        eq(transactions.variantId, variantId),
      ),
    )
    .orderBy(
      desc(transactions.date),
      desc(transactions.createdAt),
      desc(transactions.id),
    );
  return rows.map((row) => ({ ...row, quantity: Number(row.quantity) }));
}

/**
 * One of the workspace's variants that takes new transactions: neither it,
 * its item nor its category is archived (as `takesNewStock` shows it).
 * Their rows stay locked against archiving and deleting until the scope's
 * transaction ends, so the transaction recorded next can't miss either.
 */
async function findActiveVariant(
  ctx: { db: Executor; workspaceId: string },
  id: string,
): Promise<Result<{ id: string }, VariantError>> {
  if (!isId(id)) return err("variant-not-found");
  const [variant] = await ctx.db
    .select({
      id: variants.id,
      archivedAt: variants.archivedAt,
      itemArchivedAt: items.archivedAt,
      categoryArchivedAt: categories.archivedAt,
    })
    .from(variants)
    .innerJoin(items, eq(items.id, variants.itemId))
    .innerJoin(categories, eq(categories.id, items.categoryId))
    .where(theVariant(ctx, id))
    .for("share");
  if (!variant) return err("variant-not-found");
  if (
    variant.archivedAt ||
    variant.itemArchivedAt ||
    variant.categoryArchivedAt
  ) {
    return err("variant-archived");
  }
  return ok({ id: variant.id });
}

/** The condition picking one of the workspace's variants. */
function theVariant(scope: { workspaceId: string }, id: string) {
  return and(eq(variants.id, id), eq(variants.workspaceId, scope.workspaceId));
}

/** Whether `text` is a day as `YYYY-MM-DD`, one that exists. */
function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

/**
 * The amount typed in `input`, in minor units of a currency whose minor unit
 * takes `digits` decimals. Undefined unless it is a plain amount of 0 or
 * more, exact to the minor unit.
 */
function parseMoney(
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
function parseQuantity(input: string, typedIn?: Locale): string | undefined {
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
const maxQuantity = 1e11;
