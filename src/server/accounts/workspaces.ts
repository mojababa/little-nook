import { eq, sql } from "drizzle-orm";

import { transactions, workspaces } from "@/db/schema";
import { isCurrency } from "@/lib/currencies";
import type { WorkspaceContext } from "@/server/context";
import { err, ok, type Result } from "@/server/result";

/** Whether the workspace has recorded any transaction. */
const hasTransactions = (workspaceId: string) =>
  sql<boolean>`exists (select 1 from ${transactions} where ${transactions.workspaceId} = ${workspaceId})`;

export async function getWorkspace(ctx: WorkspaceContext) {
  const [workspace] = await ctx.db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      currency: workspaces.currency,
      /** Once any transaction is recorded, the currency can't change. */
      currencyLocked: hasTransactions(ctx.workspaceId),
      plan: workspaces.plan,
    })
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId));
  return workspace;
}

export async function renameWorkspace(
  ctx: WorkspaceContext,
  input: { name: string },
): Promise<Result<undefined, "name-required">> {
  const name = input.name.trim();
  if (!name) return err("name-required");

  await ctx.db
    .update(workspaces)
    .set({ name, updatedAt: new Date() })
    .where(eq(workspaces.id, ctx.workspaceId));
  return ok();
}

/**
 * Changes the currency all the workspace's money is in. Only while it has
 * no transactions: amounts already recorded are in the current currency.
 */
export async function changeWorkspaceCurrency(
  ctx: WorkspaceContext,
  input: { currency: string },
): Promise<Result<undefined, "invalid-currency" | "currency-locked">> {
  const { currency } = input;
  if (!isCurrency(currency)) return err("invalid-currency");

  return ctx.db.transaction(async (tx) => {
    // Recording a transaction key-share locks the workspace's row (its
    // foreign key) until it commits, which `for update` waits for, and then
    // waits for this. So a transaction being recorded either commits first,
    // and is seen below, or is recorded after the change.
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspaceId))
      .for("update");
    const [{ locked }] = await tx
      .select({ locked: hasTransactions(ctx.workspaceId) })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspaceId));
    if (locked) return err("currency-locked");
    await tx
      .update(workspaces)
      .set({ currency, updatedAt: new Date() })
      .where(eq(workspaces.id, ctx.workspaceId));
    return ok();
  });
}
