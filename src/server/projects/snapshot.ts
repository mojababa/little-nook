import { randomUUID } from "node:crypto";

import { and, asc, eq, inArray } from "drizzle-orm";

import type { Executor } from "@/db/client";
import {
  files,
  patternAttachments,
  patternLinks,
  patternParts,
  patternRows,
  patterns,
  projectAttachments,
  projectLinks,
  projectParts,
  projectRows,
  projects,
} from "@/db/schema";
import {
  copyFiles,
  workspaceFiles,
  type CopiedFiles,
  type StorageContext,
} from "@/server/files/files";
import { lockPattern } from "@/server/patterns/pattern-lock";

// What a project copies from its pattern when it starts, and from another
// project when it is duplicated: its overview, part instances with their
// rows, links and attachments. The copies are the project's own, so later
// edits to where they came from never reach it.

/** A storage context whose queries run in a transaction in progress. */
export type TxStorage = Omit<StorageContext, "db"> & { db: Executor };

type SnapshotRow = {
  instruction: string;
  stitchCount: number | null;
  note: string;
};

export type Snapshot = {
  overview: string;
  /** Part instances, in display order. */
  parts: { name: string; instance: number | null; rows: SnapshotRow[] }[];
  links: { url: string; label: string }[];
  /** The ids of the files to copy, in display order. */
  attachments: { fileId: string; cover: boolean }[];
};

/**
 * The pattern `patternId`'s content, with each part made more than once
 * expanded into numbered part instances (Arm #1, Arm #2). Locks the
 * pattern until the transaction ends, so its content holds still while it
 * is copied. Undefined unless the workspace has the pattern, unarchived.
 */
export async function patternSnapshot(
  ctx: TxStorage,
  patternId: string,
): Promise<(Snapshot & { name: string }) | undefined> {
  if (!(await lockPattern(ctx, patternId))) return undefined;
  const [pattern] = await ctx.db
    .select({
      name: patterns.name,
      overview: patterns.overview,
      archivedAt: patterns.archivedAt,
    })
    .from(patterns)
    .where(eq(patterns.id, patternId));
  if (pattern.archivedAt) return undefined;

  const parts = await ctx.db
    .select({
      id: patternParts.id,
      name: patternParts.name,
      repeatCount: patternParts.repeatCount,
    })
    .from(patternParts)
    .where(eq(patternParts.patternId, patternId))
    .orderBy(asc(patternParts.position));
  const rows = await rowsByPart(
    ctx.db
      .select({
        partId: patternRows.partId,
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
      .orderBy(asc(patternRows.position)),
  );
  const links = await ctx.db
    .select({ url: patternLinks.url, label: patternLinks.label })
    .from(patternLinks)
    .where(eq(patternLinks.patternId, patternId))
    .orderBy(asc(patternLinks.position));
  const attachments = await ctx.db
    .select({
      fileId: patternAttachments.fileId,
      cover: patternAttachments.cover,
    })
    .from(patternAttachments)
    .innerJoin(files, eq(files.id, patternAttachments.fileId))
    .where(
      and(
        eq(patternAttachments.patternId, patternId),
        eq(files.workspaceId, ctx.workspaceId),
      ),
    )
    .orderBy(asc(files.createdAt), asc(files.id));

  return {
    name: pattern.name,
    overview: pattern.overview,
    parts: parts.flatMap((part) =>
      Array.from({ length: part.repeatCount }, (_, index) => ({
        name: part.name,
        instance: part.repeatCount > 1 ? index + 1 : null,
        rows: rows.get(part.id) ?? [],
      })),
    ),
    links,
    attachments,
  };
}

/** The content of the project `projectId`, which the caller has locked. */
export async function projectSnapshot(
  ctx: TxStorage,
  projectId: string,
): Promise<Snapshot> {
  const [project] = await ctx.db
    .select({ overview: projects.overview })
    .from(projects)
    .where(eq(projects.id, projectId));
  const parts = await ctx.db
    .select({
      id: projectParts.id,
      name: projectParts.name,
      instance: projectParts.instance,
    })
    .from(projectParts)
    .where(eq(projectParts.projectId, projectId))
    .orderBy(asc(projectParts.position));
  const rows = await rowsByPart(
    ctx.db
      .select({
        partId: projectRows.partId,
        instruction: projectRows.instruction,
        stitchCount: projectRows.stitchCount,
        note: projectRows.note,
      })
      .from(projectRows)
      .where(
        inArray(
          projectRows.partId,
          parts.map((part) => part.id),
        ),
      )
      .orderBy(asc(projectRows.position)),
  );
  const links = await ctx.db
    .select({ url: projectLinks.url, label: projectLinks.label })
    .from(projectLinks)
    .where(eq(projectLinks.projectId, projectId))
    .orderBy(asc(projectLinks.position));
  const attachments = await ctx.db
    .select({
      fileId: projectAttachments.fileId,
      cover: projectAttachments.cover,
    })
    .from(projectAttachments)
    .where(eq(projectAttachments.projectId, projectId))
    .orderBy(asc(projectAttachments.position));
  return {
    overview: project.overview,
    parts: parts.map(({ id, ...part }) => ({
      ...part,
      rows: rows.get(id) ?? [],
    })),
    links,
    attachments,
  };
}

/** `query`'s rows, in order, by their part's id. */
export async function rowsByPart<Row extends { partId: string }>(
  query: Promise<Row[]>,
): Promise<Map<string, Omit<Row, "partId">[]>> {
  const byPart = new Map<string, Omit<Row, "partId">[]>();
  for (const { partId, ...row } of await query) {
    byPart.set(partId, [...(byPart.get(partId) ?? []), row]);
  }
  return byPart;
}

/**
 * Gives the new project `projectId` the parts, rows, links and copies of
 * the attachments in `snapshot` (its overview is the caller's to save).
 * The copies' stored bytes are for the caller to discard should its
 * transaction not commit.
 */
export async function writeSnapshot(
  ctx: TxStorage,
  projectId: string,
  snapshot: Snapshot,
): Promise<CopiedFiles> {
  const parts = snapshot.parts.map((part, position) => ({
    id: randomUUID(),
    projectId,
    name: part.name,
    instance: part.instance,
    position,
  }));
  if (parts.length) await ctx.db.insert(projectParts).values(parts);
  const rows = snapshot.parts.flatMap((part, index) =>
    part.rows.map((row, position) => ({
      partId: parts[index].id,
      ...row,
      position,
    })),
  );
  if (rows.length) await ctx.db.insert(projectRows).values(rows);
  if (snapshot.links.length) {
    await ctx.db.insert(projectLinks).values(
      snapshot.links.map((link, position) => ({
        projectId,
        ...link,
        position,
      })),
    );
  }

  const copied = await copyFiles(
    ctx,
    workspaceFiles(ctx),
    snapshot.attachments.map(({ fileId }) => fileId),
  );
  const attachments = snapshot.attachments.flatMap(
    ({ fileId, cover }, position) => {
      const copy = copied.copies.get(fileId);
      return copy ? [{ fileId: copy, projectId, cover, position }] : [];
    },
  );
  if (attachments.length) {
    await ctx.db.insert(projectAttachments).values(attachments);
  }
  return copied;
}
