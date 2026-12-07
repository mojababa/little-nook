import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  sql,
} from "drizzle-orm";

import { projects, transactions, workSessions } from "@/db/schema";
import type { Period } from "@/lib/periods";
import type { TransactionType } from "@/lib/transaction-types";
import type { WorkspaceContext } from "@/server/context";

// The Finances section's reports, on a cash basis: money counts on the day
// its transaction is dated, whatever it was for. Consumption moves no money
// (its stock was paid for when bought) and adjustments none at all.

/** A period's money, in minor units of the workspace currency, all ≥ 0. */
export type FinanceTotals = {
  /** Paid for stock: purchases. */
  materialPurchases: number;
  otherExpenses: number;
  /** Material purchases and other expenses. */
  expenses: number;
  /** Received for projects sold. */
  sales: number;
  otherIncome: number;
  /** Sales and other income. */
  income: number;
  /** Income less expenses: negative for a loss. */
  profit: number;
};

/** A calendar month's income and expenses, in minor units. */
export type MonthTotals = {
  /** As `YYYY-MM`. */
  month: string;
  income: number;
  expenses: number;
};

export type FinanceReport = {
  totals: FinanceTotals;
  /**
   * Whole calendar months, oldest first: every month the period touches,
   * and at least the 12 ending with its last, for a trend to show even
   * over a short period.
   */
  months: MonthTotals[];
  /** The projects sold in the period, latest sale first. */
  projects: ProjectMargin[];
};

/**
 * What a sold project earned over what its materials cost, and over the
 * time worked on it. Money in minor units of the workspace currency.
 */
export type ProjectMargin = {
  id: string;
  name: string;
  /** The day of its sale, as `YYYY-MM-DD`. */
  soldOn: string;
  /** What it sold for. */
  price: number;
  /** What the material it used cost, as frozen when it was finished. */
  materialCost: number;
  /** Price less material cost: negative for a loss. */
  margin: number;
  /** The time worked on it, by every member, from ended sessions. */
  workedMs: number;
  /**
   * The margin per hour worked, to the minor unit; null without time
   * worked to divide by.
   */
  hourlyRate: number | null;
};

/** The workspace's finances over `period`. */
export async function getFinanceReport(
  ctx: WorkspaceContext,
  period: Period,
): Promise<FinanceReport> {
  const [totals, months, projects] = await Promise.all([
    periodTotals(ctx, period),
    monthTotals(ctx, period),
    projectMargins(ctx, period),
  ]);
  return { totals, months, projects };
}

async function periodTotals(
  ctx: WorkspaceContext,
  period: Period,
): Promise<FinanceTotals> {
  const rows = await ctx.db
    .select({
      type: transactions.type,
      amount: sql<string>`sum(${transactions.amount})`,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        gte(transactions.date, period.from),
        lte(transactions.date, period.to),
      ),
    )
    .groupBy(transactions.type);
  const sum = (type: TransactionType) =>
    Number(rows.find((row) => row.type === type)?.amount ?? 0);
  const materialPurchases = sum("purchase");
  const otherExpenses = sum("other_expense");
  const sales = sum("sale");
  const otherIncome = sum("other_income");
  const expenses = materialPurchases + otherExpenses;
  const income = sales + otherIncome;
  return {
    materialPurchases,
    otherExpenses,
    expenses,
    sales,
    otherIncome,
    income,
    profit: income - expenses,
  };
}

const incomeTypes: TransactionType[] = ["sale", "other_income"];
const expenseTypes: TransactionType[] = ["purchase", "other_expense"];

async function monthTotals(
  ctx: WorkspaceContext,
  period: Period,
): Promise<MonthTotals[]> {
  const last = monthIndex(period.to);
  const first = Math.min(monthIndex(period.from), last - 11);
  const month = sql<string>`to_char(${transactions.date}, 'YYYY-MM')`;
  const rows = await ctx.db
    .select({
      month,
      type: transactions.type,
      amount: sql<string>`sum(${transactions.amount})`,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        gte(transactions.date, `${monthName(first)}-01`),
        // Before the first day of the month after the last.
        lt(transactions.date, `${monthName(last + 1)}-01`),
      ),
    )
    .groupBy(month, transactions.type);

  const byMonth = new Map<string, MonthTotals>();
  for (let index = first; index <= last; index++) {
    const name = monthName(index);
    byMonth.set(name, { month: name, income: 0, expenses: 0 });
  }
  for (const row of rows) {
    const entry = byMonth.get(row.month)!;
    if (incomeTypes.includes(row.type)) entry.income += Number(row.amount);
    if (expenseTypes.includes(row.type)) entry.expenses += Number(row.amount);
  }
  return [...byMonth.values()];
}

/** The month of the day `YYYY-MM-DD`, counted from year 0. */
function monthIndex(day: string): number {
  return Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
}

/** The month `monthIndex` counted to, as `YYYY-MM`. */
function monthName(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

const msPerHour = 3_600_000;

async function projectMargins(
  ctx: WorkspaceContext,
  period: Period,
): Promise<ProjectMargin[]> {
  // A deleted project's sale still counts as income, but has no materials
  // or time left to set against it: it isn't listed.
  const sold = await ctx.db
    .select({
      id: projects.id,
      name: projects.name,
      soldOn: transactions.date,
      price: transactions.amount,
    })
    .from(transactions)
    .innerJoin(projects, eq(projects.id, transactions.projectId))
    .where(
      and(
        eq(transactions.workspaceId, ctx.workspaceId),
        eq(transactions.type, "sale"),
        gte(transactions.date, period.from),
        lte(transactions.date, period.to),
      ),
    )
    .orderBy(
      desc(transactions.date),
      desc(transactions.createdAt),
      desc(transactions.id),
    );
  if (!sold.length) return [];
  const ids = sold.map((project) => project.id);

  const [costs, worked] = await Promise.all([
    ctx.db
      .select({
        projectId: transactions.projectId,
        cost: sql<string>`sum(${transactions.amount})`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspaceId, ctx.workspaceId),
          eq(transactions.type, "consumption"),
          inArray(transactions.projectId, ids),
        ),
      )
      .groupBy(transactions.projectId),
    ctx.db
      .select({
        projectId: workSessions.projectId,
        ms: sql<string>`sum(extract(epoch from ${workSessions.endedAt} - ${workSessions.startedAt}) * 1000)`,
      })
      .from(workSessions)
      .where(
        and(
          eq(workSessions.workspaceId, ctx.workspaceId),
          inArray(workSessions.projectId, ids),
          isNotNull(workSessions.endedAt),
        ),
      )
      .groupBy(workSessions.projectId),
  ]);
  const costOf = new Map(costs.map((row) => [row.projectId, Number(row.cost)]));
  const workedOn = new Map(
    worked.map((row) => [row.projectId, Math.round(Number(row.ms))]),
  );

  return sold.map(({ id, name, soldOn, price }) => {
    const materialCost = costOf.get(id) ?? 0;
    const margin = price! - materialCost;
    const workedMs = workedOn.get(id) ?? 0;
    return {
      id,
      name,
      soldOn,
      price: price!,
      materialCost,
      margin,
      workedMs,
      hourlyRate: workedMs ? Math.round((margin * msPerHour) / workedMs) : null,
    };
  });
}
