import { and, asc, eq, sql } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { projectParts, projectRows, projects } from "@/db/schema";
import { parseCrochetRow } from "@/lib/notation/crochet";
import {
  bookmarkStitch,
  checkRow,
  uncheckRow,
  type PartProgress,
} from "@/lib/progress";
import { getStitchTerminology } from "@/server/accounts/preferences";
import type { MemberContext } from "@/server/accounts/workspace-context";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { err, ok, type Result } from "@/server/result";

// Progress through a project: bookmarks and ticked rows on its part
// instances' written rows, by the rules in `src/lib/progress.ts`, or a row
// counter for a project without written rows.

type PartError = "not-found" | "row-not-found";

/**
 * The workspace's part instance `partId`, locked until the transaction
 * ends, with its progress and its rows' instructions in order.
 */
async function lockPart(
  tx: Executor,
  ctx: WorkspaceContext,
  partId: string,
): Promise<{ progress: PartProgress; rows: string[] } | undefined> {
  if (!isId(partId)) return undefined;
  const [part] = await tx
    .select({
      done: projectParts.done,
      bookmarkRow: projectParts.bookmarkRow,
      bookmarkStitch: projectParts.bookmarkStitch,
    })
    .from(projectParts)
    .innerJoin(projects, eq(projects.id, projectParts.projectId))
    .where(
      and(
        eq(projectParts.id, partId),
        eq(projects.workspaceId, ctx.workspaceId),
      ),
    )
    .for("update", { of: projectParts });
  if (!part) return undefined;
  const rows = await tx
    .select({ instruction: projectRows.instruction })
    .from(projectRows)
    .where(eq(projectRows.partId, partId))
    .orderBy(asc(projectRows.position));
  return {
    progress: partProgress(part),
    rows: rows.map(({ instruction }) => instruction),
  };
}

/** A part instance's progress, from its saved columns. */
export function partProgress(part: {
  done: boolean;
  bookmarkRow: number | null;
  bookmarkStitch: number | null;
}): PartProgress {
  return {
    done: part.done,
    bookmark:
      part.bookmarkRow === null
        ? null
        : { row: part.bookmarkRow, stitch: part.bookmarkStitch },
  };
}

async function savePart(
  tx: Executor,
  partId: string,
  { done, bookmark }: PartProgress,
) {
  await tx
    .update(projectParts)
    .set({
      done,
      bookmarkRow: bookmark?.row ?? null,
      bookmarkStitch: bookmark?.stitch ?? null,
    })
    .where(eq(projectParts.id, partId));
}

const isIndex = (value: number, length: number) =>
  Number.isInteger(value) && value >= 0 && value < length;

/**
 * Bookmarks the stitch `stitch` of the part instance's row `row` (both from
 * 0): the stitches before it, and every earlier row, are then done. A
 * done part reopens. Stitches are the row's stitch tokens, as the user
 * reads them in their stitch terminology.
 */
export async function setBookmark(
  ctx: MemberContext,
  input: { partId: string; row: number; stitch: number },
): Promise<Result<undefined, PartError | "stitch-not-found">> {
  const terminology = await getStitchTerminology(ctx);
  return ctx.db.transaction(async (tx) => {
    const part = await lockPart(tx, ctx, input.partId);
    if (!part) return err("not-found");
    if (!isIndex(input.row, part.rows.length)) return err("row-not-found");
    const { tokens } = parseCrochetRow(part.rows[input.row], terminology);
    if (!isIndex(input.stitch, tokens.length)) return err("stitch-not-found");
    await savePart(tx, input.partId, bookmarkStitch(input.row, input.stitch));
    return ok();
  });
}

/**
 * Ticks (`done`) or unticks the part instance's row `row` (from 0).
 * Ticking puts the bookmark at the end of the row, or marks the part done
 * when it is the last; unticking puts it at the end of the row before, or
 * leaves the part not started when it is the first, and reopens a done
 * part. A row already ticked or unticked stays as it is.
 */
export async function setRowDone(
  ctx: WorkspaceContext,
  input: { partId: string; row: number; done: boolean },
): Promise<Result<undefined, PartError>> {
  return ctx.db.transaction(async (tx) => {
    const part = await lockPart(tx, ctx, input.partId);
    if (!part) return err("not-found");
    if (!isIndex(input.row, part.rows.length)) return err("row-not-found");
    await savePart(
      tx,
      input.partId,
      input.done
        ? checkRow(part.progress, input.row, part.rows.length)
        : uncheckRow(part.progress, input.row),
    );
    return ok();
  });
}

/**
 * Counts a row worked (`by` 1) or takes one back (`by` -1) on the row
 * counter of a project without written rows. It never goes below 0.
 */
export async function countRow(
  ctx: WorkspaceContext,
  input: { projectId: string; by: number },
): Promise<
  Result<{ rowCounter: number }, "not-found" | "invalid-count" | "has-rows">
> {
  const { projectId, by } = input;
  if (by !== 1 && by !== -1) return err("invalid-count");
  if (!isId(projectId)) return err("not-found");
  return ctx.db.transaction(async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, projectId),
          eq(projects.workspaceId, ctx.workspaceId),
        ),
      )
      .for("update");
    if (!project) return err("not-found");
    const [written] = await tx
      .select({ id: projectRows.id })
      .from(projectRows)
      .innerJoin(projectParts, eq(projectParts.id, projectRows.partId))
      .where(eq(projectParts.projectId, projectId))
      .limit(1);
    if (written) return err("has-rows");
    const [counted] = await tx
      .update(projects)
      .set({ rowCounter: sql`greatest(${projects.rowCounter} + ${by}, 0)` })
      .where(eq(projects.id, projectId))
      .returning({ rowCounter: projects.rowCounter });
    return ok(counted);
  });
}
