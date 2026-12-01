import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";

import type { Tx } from "@/db/client";
import { patternParts, patternRows, patterns } from "@/db/schema";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { err, ok, type Result } from "@/server/result";
import { parseCount } from "@/server/typed-numbers";

// A pattern's written instructions: ordered parts (Head, Body, Arm ×2), each
// with ordered rows or rounds. A row's number is its place in its part, so
// positions are kept from 0 without gaps through every change.

export type PatternRow = {
  id: string;
  /** From 1 within its part. */
  number: number;
  /** In standard notation, e.g. "6 sc in MR". */
  instruction: string;
  stitchCount: number | null;
  note: string;
};

export type PatternPart = {
  id: string;
  name: string;
  /** How many of the part to make, 1 or more. */
  repeatCount: number;
  /** In order. */
  rows: PatternRow[];
};

/** A part's details as typed in its form. */
type PartInput = {
  name: string;
  /** Blank for 1. */
  repeatCount: string;
};

/** A row's details as typed in its form. */
type RowInput = {
  instruction: string;
  /** Blank for none. */
  stitchCount: string;
  note: string;
};

type PartError = "part-name-required" | "invalid-repeat-count";
type RowError = "instruction-required" | "invalid-stitch-count";

function validatePart(
  input: PartInput,
): Result<{ name: string; repeatCount: number }, PartError> {
  const name = input.name.trim();
  if (!name) return err("part-name-required");
  let repeatCount = 1;
  if (input.repeatCount.trim()) {
    const count = parseCount(input.repeatCount);
    if (count === undefined) return err("invalid-repeat-count");
    repeatCount = count;
  }
  return ok({ name, repeatCount });
}

function validateRow(
  input: RowInput,
): Result<
  { instruction: string; stitchCount: number | null; note: string },
  RowError
> {
  const instruction = input.instruction.trim();
  if (!instruction) return err("instruction-required");
  let stitchCount: number | null = null;
  if (input.stitchCount.trim()) {
    const count = parseCount(input.stitchCount);
    if (count === undefined) return err("invalid-stitch-count");
    stitchCount = count;
  }
  return ok({ instruction, stitchCount, note: input.note.trim() });
}

/**
 * Locks the workspace's pattern `patternId` for the rest of `tx`, so changes
 * to the order of its parts and rows don't interleave. False when there is
 * no such pattern.
 */
async function lockPattern(
  tx: Tx,
  ctx: WorkspaceContext,
  patternId: string,
): Promise<boolean> {
  const [pattern] = await tx
    .select({ id: patterns.id })
    .from(patterns)
    .where(
      and(
        eq(patterns.id, patternId),
        eq(patterns.workspaceId, ctx.workspaceId),
      ),
    )
    .for("update");
  return pattern !== undefined;
}

/** The number of parts of the pattern, or rows of the part, in `tx`. */
async function countOf(tx: Tx, of: { patternId: string } | { partId: string }) {
  const [{ count }] =
    "patternId" in of
      ? await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(patternParts)
          .where(eq(patternParts.patternId, of.patternId))
      : await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(patternRows)
          .where(eq(patternRows.partId, of.partId));
  return count;
}

/**
 * The workspace's part `partId`, locking its pattern for the rest of `tx`.
 * Undefined when there is no such part.
 */
async function lockPart(tx: Tx, ctx: WorkspaceContext, partId: string) {
  if (!isId(partId)) return undefined;
  const [part] = await tx
    .select({ patternId: patternParts.patternId })
    .from(patternParts)
    .innerJoin(patterns, eq(patterns.id, patternParts.patternId))
    .where(
      and(
        eq(patternParts.id, partId),
        eq(patterns.workspaceId, ctx.workspaceId),
      ),
    );
  if (!part || !(await lockPattern(tx, ctx, part.patternId))) return undefined;
  // Read again under the lock: it may have moved or gone meanwhile.
  const [locked] = await tx
    .select({
      id: patternParts.id,
      patternId: patternParts.patternId,
      position: patternParts.position,
    })
    .from(patternParts)
    .where(eq(patternParts.id, partId));
  return locked;
}

/**
 * The workspace's row `rowId`, locking its pattern for the rest of `tx`.
 * Undefined when there is no such row.
 */
async function lockRow(tx: Tx, ctx: WorkspaceContext, rowId: string) {
  if (!isId(rowId)) return undefined;
  const [row] = await tx
    .select({ partId: patternRows.partId })
    .from(patternRows)
    .innerJoin(patternParts, eq(patternParts.id, patternRows.partId))
    .innerJoin(patterns, eq(patterns.id, patternParts.patternId))
    .where(
      and(eq(patternRows.id, rowId), eq(patterns.workspaceId, ctx.workspaceId)),
    );
  if (!row || !(await lockPart(tx, ctx, row.partId))) return undefined;
  const [locked] = await tx
    .select({
      id: patternRows.id,
      partId: patternRows.partId,
      position: patternRows.position,
    })
    .from(patternRows)
    .where(eq(patternRows.id, rowId));
  return locked;
}

type OrderedTable = typeof patternParts | typeof patternRows;

/**
 * Moves the record `id` at position `from` to `to` among those of `table`
 * matching `among`, shifting the ones it passes by one.
 */
async function moveWithin(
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
async function shiftAfter(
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

/** Where place `to` (counted from 1) lands among `count` records, from 0. */
const clampedPosition = (to: number, count: number) =>
  Math.min(Math.max(Math.trunc(to) - 1, 0), count - 1);

/** Adds a part at the end of the pattern's instructions. */
export async function addPart(
  ctx: WorkspaceContext,
  input: PartInput & { patternId: string },
): Promise<Result<{ id: string }, PartError | "not-found">> {
  const valid = validatePart(input);
  if (!valid.ok) return valid;
  if (!isId(input.patternId)) return err("not-found");

  const id = await ctx.db.transaction(async (tx) => {
    if (!(await lockPattern(tx, ctx, input.patternId))) return undefined;
    const position = await countOf(tx, { patternId: input.patternId });
    const [part] = await tx
      .insert(patternParts)
      .values({ patternId: input.patternId, ...valid.value, position })
      .returning({ id: patternParts.id });
    return part.id;
  });
  return id ? ok({ id }) : err("not-found");
}

/** Adds a row at the end of the part, numbered after its last. */
export async function addRow(
  ctx: WorkspaceContext,
  input: RowInput & { partId: string },
): Promise<Result<{ id: string }, RowError | "not-found">> {
  const valid = validateRow(input);
  if (!valid.ok) return valid;

  const id = await ctx.db.transaction(async (tx) => {
    const part = await lockPart(tx, ctx, input.partId);
    if (!part) return undefined;
    const position = await countOf(tx, { partId: part.id });
    const [row] = await tx
      .insert(patternRows)
      .values({ partId: part.id, ...valid.value, position })
      .returning({ id: patternRows.id });
    return row.id;
  });
  return id ? ok({ id }) : err("not-found");
}

/** The ids of the workspace's patterns, to scope parts by. */
const workspacePatterns = (ctx: WorkspaceContext) =>
  ctx.db
    .select({ id: patterns.id })
    .from(patterns)
    .where(eq(patterns.workspaceId, ctx.workspaceId));

/** Changes a part's name and repeat count. */
export async function updatePart(
  ctx: WorkspaceContext,
  input: PartInput & { id: string },
): Promise<Result<undefined, PartError | "not-found">> {
  const valid = validatePart(input);
  if (!valid.ok) return valid;
  if (!isId(input.id)) return err("not-found");
  const [updated] = await ctx.db
    .update(patternParts)
    .set(valid.value)
    .where(
      and(
        eq(patternParts.id, input.id),
        inArray(patternParts.patternId, workspacePatterns(ctx)),
      ),
    )
    .returning({ id: patternParts.id });
  return updated ? ok() : err("not-found");
}

/** Changes a row's instruction, stitch count and note. */
export async function updateRow(
  ctx: WorkspaceContext,
  input: RowInput & { id: string },
): Promise<Result<undefined, RowError | "not-found">> {
  const valid = validateRow(input);
  if (!valid.ok) return valid;
  if (!isId(input.id)) return err("not-found");
  const [updated] = await ctx.db
    .update(patternRows)
    .set(valid.value)
    .where(
      and(
        eq(patternRows.id, input.id),
        inArray(
          patternRows.partId,
          ctx.db
            .select({ id: patternParts.id })
            .from(patternParts)
            .where(inArray(patternParts.patternId, workspacePatterns(ctx))),
        ),
      ),
    )
    .returning({ id: patternRows.id });
  return updated ? ok() : err("not-found");
}

/**
 * Moves the part to place `to` among the pattern's parts, counted from 1,
 * or as far as it goes.
 */
export async function movePart(
  ctx: WorkspaceContext,
  { id, to }: { id: string; to: number },
): Promise<Result<undefined, "not-found">> {
  const moved = await ctx.db.transaction(async (tx) => {
    const part = await lockPart(tx, ctx, id);
    if (!part) return false;
    const count = await countOf(tx, { patternId: part.patternId });
    await moveWithin(
      tx,
      patternParts,
      eq(patternParts.patternId, part.patternId),
      { id: part.id, from: part.position, to: clampedPosition(to, count) },
    );
    return true;
  });
  return moved ? ok() : err("not-found");
}

/** Moves the row to number `to` in its part, or as far as it goes. */
export async function moveRow(
  ctx: WorkspaceContext,
  { id, to }: { id: string; to: number },
): Promise<Result<undefined, "not-found">> {
  const moved = await ctx.db.transaction(async (tx) => {
    const row = await lockRow(tx, ctx, id);
    if (!row) return false;
    const count = await countOf(tx, { partId: row.partId });
    await moveWithin(tx, patternRows, eq(patternRows.partId, row.partId), {
      id: row.id,
      from: row.position,
      to: clampedPosition(to, count),
    });
    return true;
  });
  return moved ? ok() : err("not-found");
}

/**
 * Adds a copy of the part, with copies of its rows, right after it. The
 * copy is a part of its own, e.g. to make the left arm from the right.
 */
export async function duplicatePart(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<{ id: string }, "not-found">> {
  const copyId = await ctx.db.transaction(async (tx) => {
    const part = await lockPart(tx, ctx, id);
    if (!part) return undefined;
    const among = eq(patternParts.patternId, part.patternId);
    await shiftAfter(tx, patternParts, among, part.position, 1);
    const [{ name, repeatCount }] = await tx
      .select({
        name: patternParts.name,
        repeatCount: patternParts.repeatCount,
      })
      .from(patternParts)
      .where(eq(patternParts.id, part.id));
    const [copy] = await tx
      .insert(patternParts)
      .values({
        patternId: part.patternId,
        name,
        repeatCount,
        position: part.position + 1,
      })
      .returning({ id: patternParts.id });
    const rows = await tx
      .select({
        instruction: patternRows.instruction,
        stitchCount: patternRows.stitchCount,
        note: patternRows.note,
        position: patternRows.position,
      })
      .from(patternRows)
      .where(eq(patternRows.partId, part.id));
    if (rows.length) {
      await tx
        .insert(patternRows)
        .values(rows.map((row) => ({ ...row, partId: copy.id })));
    }
    return copy.id;
  });
  return copyId ? ok({ id: copyId }) : err("not-found");
}

/** Adds a copy of the row right after it, renumbering the rows after. */
export async function duplicateRow(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<{ id: string }, "not-found">> {
  const copyId = await ctx.db.transaction(async (tx) => {
    const row = await lockRow(tx, ctx, id);
    if (!row) return undefined;
    const among = eq(patternRows.partId, row.partId);
    await shiftAfter(tx, patternRows, among, row.position, 1);
    const [{ instruction, stitchCount, note }] = await tx
      .select({
        instruction: patternRows.instruction,
        stitchCount: patternRows.stitchCount,
        note: patternRows.note,
      })
      .from(patternRows)
      .where(eq(patternRows.id, row.id));
    const [copy] = await tx
      .insert(patternRows)
      .values({
        partId: row.partId,
        instruction,
        stitchCount,
        note,
        position: row.position + 1,
      })
      .returning({ id: patternRows.id });
    return copy.id;
  });
  return copyId ? ok({ id: copyId }) : err("not-found");
}

/** Deletes the part with its rows; the parts after it move up. */
export async function deletePart(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found">> {
  const deleted = await ctx.db.transaction(async (tx) => {
    const part = await lockPart(tx, ctx, id);
    if (!part) return false;
    await tx.delete(patternParts).where(eq(patternParts.id, part.id));
    const among = eq(patternParts.patternId, part.patternId);
    await shiftAfter(tx, patternParts, among, part.position, -1);
    return true;
  });
  return deleted ? ok() : err("not-found");
}

/** Deletes the row; the rows after it are renumbered one down. */
export async function deleteRow(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found">> {
  const deleted = await ctx.db.transaction(async (tx) => {
    const row = await lockRow(tx, ctx, id);
    if (!row) return false;
    await tx.delete(patternRows).where(eq(patternRows.id, row.id));
    const among = eq(patternRows.partId, row.partId);
    await shiftAfter(tx, patternRows, among, row.position, -1);
    return true;
  });
  return deleted ? ok() : err("not-found");
}

/**
 * The written instructions of the workspace's pattern `patternId`, parts in
 * order with their rows. Empty when it has none, or there is no such pattern.
 */
export async function getInstructions(
  ctx: WorkspaceContext,
  patternId: string,
): Promise<PatternPart[]> {
  if (!isId(patternId)) return [];
  const parts = await ctx.db
    .select({
      id: patternParts.id,
      name: patternParts.name,
      repeatCount: patternParts.repeatCount,
    })
    .from(patternParts)
    .innerJoin(patterns, eq(patterns.id, patternParts.patternId))
    .where(
      and(
        eq(patternParts.patternId, patternId),
        eq(patterns.workspaceId, ctx.workspaceId),
      ),
    )
    .orderBy(asc(patternParts.position));
  if (!parts.length) return [];

  const rows = await ctx.db
    .select({
      id: patternRows.id,
      partId: patternRows.partId,
      position: patternRows.position,
      instruction: patternRows.instruction,
      stitchCount: patternRows.stitchCount,
      note: patternRows.note,
    })
    .from(patternRows)
    .where(
      inArray(
        patternRows.partId,
        parts.map((part) => part.id),
      ),
    )
    .orderBy(asc(patternRows.position));

  return parts.map((part) => ({
    ...part,
    rows: rows
      .filter((row) => row.partId === part.id)
      .map((row) => ({
        id: row.id,
        number: row.position + 1,
        instruction: row.instruction,
        stitchCount: row.stitchCount,
        note: row.note,
      })),
  }));
}
