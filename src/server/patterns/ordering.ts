import { and, eq, gt, gte, lte, sql, type SQL } from "drizzle-orm";

import type { Tx } from "@/db/client";
import { patternMaterialSlots, patternParts, patternRows } from "@/db/schema";

// The parts of a pattern kept in an order: parts, their rows and material
// slots. Positions run from 0 without gaps through every change, so a
// record's place is its position + 1. Callers lock the pattern first, so
// changes to one order don't interleave.

type OrderedTable =
  typeof patternParts | typeof patternRows | typeof patternMaterialSlots;

/**
 * Moves the record `id` at position `from` to `to` among those of `table`
 * matching `among`, shifting the ones it passes by one.
 */
export async function moveWithin(
  tx: Tx,
  table: OrderedTable,
  among: SQL,
  { id, from, to }: { id: string; from: number; to: number },
) {
  if (from === to) return;
  const [low, high, step] = to < from ? [to, from - 1, 1] : [from + 1, to, -1];
  await tx
    .update(table)
    .set({ position: sql`${table.position} + ${step}` })
    .where(and(among, gte(table.position, low), lte(table.position, high)));
  await tx.update(table).set({ position: to }).where(eq(table.id, id));
}

/**
 * Shifts the records of `table` matching `among` that come after
 * `position` by `step`: 1 to make room after it, -1 to close a gap there.
 */
export async function shiftAfter(
  tx: Tx,
  table: OrderedTable,
  among: SQL,
  position: number,
  step: 1 | -1,
) {
  await tx
    .update(table)
    .set({ position: sql`${table.position} + ${step}` })
    .where(and(among, gt(table.position, position)));
}

/** How many records of `table` match `among`, in `tx`. */
export async function countAmong(tx: Tx, table: OrderedTable, among: SQL) {
  const [{ count }] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(table)
    .where(among);
  return count;
}

/** Where place `to` (counted from 1) lands among `count` records, from 0. */
export const clampedPosition = (to: number, count: number) =>
  Math.min(Math.max(Math.trunc(to) - 1, 0), count - 1);
