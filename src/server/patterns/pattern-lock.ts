import { and, eq } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { patterns } from "@/db/schema";
import { isId } from "@/server/inventory/values";

/** A workspace context whose queries may run in a transaction in progress. */
export type Queries = { db: Executor; workspaceId: string };

/** Whether the workspace has the pattern `patternId`, locking it if `lock`. */
export async function patternExists(
  ctx: Queries,
  patternId: string,
  lock = false,
) {
  if (!isId(patternId)) return false;
  const query = ctx.db
    .select({ id: patterns.id })
    .from(patterns)
    .where(
      and(
        eq(patterns.id, patternId),
        eq(patterns.workspaceId, ctx.workspaceId),
      ),
    );
  const [pattern] = await (lock ? query.for("update") : query);
  return pattern !== undefined;
}

/**
 * Locks the workspace's pattern `patternId` until the transaction `ctx.db`
 * ends, so that changes to what it holds go one at a time: the order of its
 * parts, rows and material slots stays without gaps, two attachments can't
 * both become its one cover, and a delete takes along every file attached
 * until then. False when there is no such pattern.
 */
export function lockPattern(ctx: Queries, patternId: string) {
  return patternExists(ctx, patternId, true);
}
