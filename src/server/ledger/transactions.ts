import { and, desc, eq, lte, notInArray, sql } from "drizzle-orm";

import type { Executor } from "@/db/client";
import {
  categories,
  items,
  projects,
  transactions,
  variants,
} from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { minorUnitDigits } from "@/lib/currencies";
import { isCalendarDate } from "@/lib/dates";
import {
  isFromProject,
  isOther,
  projectTypes,
  type OtherType,
  type StockType,
} from "@/lib/transaction-types";
import { maxQuantity, parseMoney, parseQuantity } from "@/lib/typed-numbers";
import { getWorkspace } from "@/server/accounts/workspaces";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { refreshLowStock } from "@/server/notifications/notifications";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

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

/**
 * Refusals of a stock change's inputs, keyed by input: `quantity`,
 * `totalPrice` and `date`.
 */
type StockChangeError = "invalid-quantity" | "invalid-price" | "invalid-date";

type VariantError = "variant-not-found" | "variant-archived";

/** Records stock bought for a variant: raises On hand by `quantity`. */
export function recordPurchase(
  ctx: WorkspaceContext,
  input: StockChangeInput & { variantId: string; totalPrice: string },
): Promise<Result<{ id: string }, VariantError, StockChangeError>> {
  return recordStockChange(ctx, "purchase", input);
}

/**
 * Records a correction of a variant's count, e.g. after counting the stash:
 * changes On hand by `quantity` (negative for less), with no money involved.
 */
export function recordAdjustment(
  ctx: WorkspaceContext,
  input: Omit<StockChangeInput, "totalPrice"> & { variantId: string },
): Promise<Result<{ id: string }, VariantError, StockChangeError>> {
  return recordStockChange(ctx, "adjustment", input);
}

/**
 * Records what was counted of a variant, e.g. after counting the stash: an
 * adjustment by the difference from On hand, so On hand becomes `counted`.
 * Refused when nothing would change. Wrong inputs are keyed `counted` and
 * `date`.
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
    VariantError | "count-unchanged",
    "invalid-count" | "invalid-date"
  >
> {
  const fieldErrors: FieldErrors<"invalid-count" | "invalid-date"> = {};
  const counted = parseQuantity(input.counted, input.typedIn);
  if (!counted || Number(counted) < 0) fieldErrors.counted = "invalid-count";
  const dated = validateDated(input);
  if (!dated) fieldErrors.date = "invalid-date";
  const refused = refuseFields(fieldErrors);
  if (refused) return refused;

  const result = await ctx.db.transaction(async (tx) => {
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
          lte(transactions.date, dated!.date),
        ),
      );
    if (Number(difference) === 0) return err("count-unchanged");
    if (Math.abs(Number(difference)) >= maxQuantity) {
      return refuseFields({ counted: "invalid-count" })!;
    }

    const [transaction] = await tx
      .insert(transactions)
      .values({
        workspaceId: ctx.workspaceId,
        type: "adjustment",
        variantId: variant.value.id,
        quantity: difference,
        ...dated!,
      })
      .returning({ id: transactions.id });
    return ok({ id: transaction.id });
  });
  if (result.ok) await refreshLowStock(ctx, [input.variantId]);
  return result;
}

/** What the user enters for money paid or received for anything but stock. */
type OtherInput = Pick<StockChangeInput, "date" | "note" | "typedIn"> & {
  /** Above 0, in the workspace currency. */
  amount: string;
};

/**
 * Refusals of an other expense or income's inputs, keyed by input: `amount`
 * and `date`.
 */
type OtherInputError = "invalid-amount" | "invalid-date";

/** Records money paid for anything but stock, e.g. shipping or a market fee. */
export function recordOtherExpense(
  ctx: WorkspaceContext,
  input: OtherInput,
): Promise<Result<{ id: string }, never, OtherInputError>> {
  return recordOther(ctx, "other_expense", input);
}

/** Records money received for anything but a sale, e.g. a tip. */
export function recordOtherIncome(
  ctx: WorkspaceContext,
  input: OtherInput,
): Promise<Result<{ id: string }, never, OtherInputError>> {
  return recordOther(ctx, "other_income", input);
}

async function recordOther(
  ctx: WorkspaceContext,
  type: OtherType,
  input: OtherInput,
): Promise<Result<{ id: string }, never, OtherInputError>> {
  const values = await validateOther(ctx, input);
  if (!values.ok) return values;
  const [transaction] = await ctx.db
    .insert(transactions)
    .values({ workspaceId: ctx.workspaceId, type, ...values.value })
    .returning({ id: transactions.id });
  return ok({ id: transaction.id });
}

/**
 * The columns an other expense or income stores, checked: every wrong
 * input is refused at once.
 */
async function validateOther(
  ctx: WorkspaceContext,
  input: OtherInput,
): Promise<
  Result<
    { amount: number; date: string; note: string | null },
    never,
    OtherInputError
  >
> {
  const fieldErrors: FieldErrors<OtherInputError> = {};
  const { currency } = await getWorkspace(ctx);
  const amount = parseMoney(
    input.amount,
    minorUnitDigits(currency),
    input.typedIn,
  );
  if (!amount) fieldErrors.amount = "invalid-amount";
  const dated = validateDated(input);
  if (!dated) fieldErrors.date = "invalid-date";
  const refused = refuseFields(fieldErrors);
  if (refused) return refused;
  return ok({ amount: amount!, ...dated! });
}

async function recordStockChange(
  ctx: WorkspaceContext,
  type: StockType,
  input: StockChangeInput & { variantId: string },
): Promise<Result<{ id: string }, VariantError, StockChangeError>> {
  const change = await validateStockChange(ctx, type, input);
  if (!change.ok) return change;

  const result = await ctx.db.transaction(async (tx) => {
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
  if (result.ok) await refreshLowStock(ctx, [input.variantId]);
  return result;
}

/** A correction of a transaction: the fields its type takes. */
type TransactionEdit = Pick<StockChangeInput, "date" | "note" | "typedIn"> & {
  id: string;
  /** For a purchase or an adjustment. */
  quantity?: string;
  /** For a purchase. */
  totalPrice?: string;
  /** For an other expense or income. */
  amount?: string;
};

/**
 * Corrects a transaction's date and note, and its quantity and price (stock
 * changes) or amount (other expenses and income). On hand, the unit cost
 * and low-stock alerts follow, as they are derived from transactions.
 * Refused for one a project recorded (`isFromProject`): moving the project
 * changes that.
 */
export async function updateTransaction(
  ctx: WorkspaceContext,
  input: TransactionEdit,
): Promise<
  Result<
    undefined,
    "not-found" | "from-project",
    OtherInputError | StockChangeError
  >
> {
  if (!isId(input.id)) return err("not-found");
  const [transaction] = await ctx.db
    .select({ type: transactions.type })
    .from(transactions)
    .where(theTransaction(ctx, input.id));
  if (!transaction) return err("not-found");
  if (isFromProject(transaction.type)) return err("from-project");
  const change = isOther(transaction.type)
    ? await validateOther(ctx, { ...input, amount: input.amount ?? "" })
    : await validateStockChange(ctx, transaction.type, {
        ...input,
        quantity: input.quantity ?? "",
      });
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
    .returning({ variantId: transactions.variantId });
  if (!updated) return err("not-found");
  await refreshLowStock(ctx, updated.variantId ? [updated.variantId] : []);
  return ok();
}

/**
 * Deletes a transaction recorded by mistake. On hand, the unit cost and
 * low-stock alerts follow, as they are derived from transactions. Refused
 * for one a project recorded (`isFromProject`): moving the project deletes
 * that.
 */
export async function deleteTransaction(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found" | "from-project">> {
  if (!isId(id)) return err("not-found");
  const [deleted] = await ctx.db
    .delete(transactions)
    .where(
      and(
        theTransaction(ctx, id),
        notInArray(transactions.type, [...projectTypes]),
      ),
    )
    .returning({ variantId: transactions.variantId });
  if (!deleted) {
    const [kept] = await ctx.db
      .select({ id: transactions.id })
      .from(transactions)
      .where(theTransaction(ctx, id));
    return err(kept ? "from-project" : "not-found");
  }
  await refreshLowStock(ctx, deleted.variantId ? [deleted.variantId] : []);
  return ok();
}

/** The condition picking one of the workspace's transactions. */
function theTransaction(ctx: WorkspaceContext, id: string) {
  return and(
    eq(transactions.id, id),
    eq(transactions.workspaceId, ctx.workspaceId),
  );
}

/**
 * The columns a stock change of `type` stores, checked: every wrong input
 * is refused at once.
 */
async function validateStockChange(
  ctx: WorkspaceContext,
  type: StockType,
  input: StockChangeInput,
): Promise<
  Result<
    {
      quantity: string;
      amount: number | null;
      date: string;
      note: string | null;
    },
    never,
    StockChangeError
  >
> {
  const fieldErrors: FieldErrors<StockChangeError> = {};
  const quantity = parseQuantity(input.quantity, input.typedIn);
  // A purchase adds stock; an adjustment changes it either way.
  const valid =
    type === "purchase" ? Number(quantity) > 0 : Number(quantity) !== 0;
  if (!quantity || !valid) fieldErrors.quantity = "invalid-quantity";

  let amount: number | null = null;
  if (type === "purchase") {
    const { currency } = await getWorkspace(ctx);
    const paid = parseMoney(
      input.totalPrice ?? "",
      minorUnitDigits(currency),
      input.typedIn,
    );
    if (paid === undefined) fieldErrors.totalPrice = "invalid-price";
    else amount = paid;
  }

  const dated = validateDated(input);
  if (!dated) fieldErrors.date = "invalid-date";
  const refused = refuseFields(fieldErrors);
  if (refused) return refused;
  return ok({ quantity: quantity!, amount, ...dated! });
}

/**
 * The date and note every transaction records, checked: undefined when the
 * date isn't one.
 */
function validateDated(
  input: Pick<StockChangeInput, "date" | "note">,
): { date: string; note: string | null } | undefined {
  const date = input.date.trim();
  if (!isCalendarDate(date)) return undefined;
  return { date, note: input.note?.trim() || null };
}

/** A change to a variant's stock. */
export type Transaction = {
  id: string;
  /** A sale changes no stock, so never shows here. */
  type: StockType | "consumption";
  /** The change to On hand, in the item's unit: negative for less stock. */
  quantity: number;
  /**
   * What was paid (a purchase) or what the stock used cost (a
   * consumption), in minor units of the workspace currency; null for none.
   */
  amount: number | null;
  /** As `YYYY-MM-DD`. */
  date: string;
  note: string | null;
  /** The project that recorded it, while it exists; null for none. */
  project: { id: string; name: string } | null;
};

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
      projectId: projects.id,
      projectName: projects.name,
    })
    .from(transactions)
    .leftJoin(projects, eq(projects.id, transactions.projectId))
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
  return rows.map(({ projectId, projectName, ...row }) => ({
    ...row,
    // Only stock changes refer to a variant (the table's checks).
    type: row.type as StockType | "consumption",
    quantity: Number(row.quantity),
    project: projectId === null ? null : { id: projectId, name: projectName! },
  }));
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
