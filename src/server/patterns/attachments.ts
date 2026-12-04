import { and, asc, eq, inArray, sql } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { files, patternAttachments, patterns } from "@/db/schema";
import { fileKindOf, fileKinds, type FileKind } from "@/lib/files";
import { patternAttachmentKinds } from "@/lib/patterns";
import {
  deleteFiles,
  prepareUpload,
  recordUpload,
  workspaceFiles,
  type PreparedUpload,
  type StorageContext,
  type Upload,
  type UploadError,
  type UploadRequest,
} from "@/server/files/files";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { err, ok, type Result } from "@/server/result";

export type PatternAttachment = {
  /** The stored file's id. */
  id: string;
  name: string;
  kind: FileKind;
  /** In bytes. */
  size: number;
  /** Whether it is the pattern's cover image. */
  cover: boolean;
};

/** A workspace context whose queries may run in a transaction in progress. */
type Queries = { db: Executor; workspaceId: string };

async function patternExists(ctx: Queries, patternId: string, lock = false) {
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
 * ends, so that changes to its attachments go one at a time: two can't
 * both make an image the one cover, and a delete takes along every file
 * attached until then. False when there is no such pattern.
 */
export function lockPattern(ctx: Queries, patternId: string) {
  return patternExists(ctx, patternId, true);
}

/** Where the browser uploads a file to attach to the pattern. */
export async function prepareAttachmentUpload(
  ctx: StorageContext,
  patternId: string,
  request: UploadRequest,
): Promise<Result<PreparedUpload, UploadError | "not-found">> {
  if (!(await patternExists(ctx, patternId))) return err("not-found");
  return prepareUpload(
    ctx,
    workspaceFiles(ctx),
    request,
    patternAttachmentKinds,
  );
}

/**
 * Attaches `upload` (prepared by `prepareAttachmentUpload`) to the
 * pattern. The first image becomes the cover.
 */
export async function attachUpload(
  ctx: StorageContext,
  patternId: string,
  upload: Upload,
): Promise<Result<{ id: string }, UploadError | "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    if (!(await lockPattern(txCtx, patternId))) return err("not-found");
    const recorded = await recordUpload(
      txCtx,
      workspaceFiles(ctx),
      upload,
      patternAttachmentKinds,
    );
    if (!recorded.ok) return recorded;
    const fileId = recorded.value.id;
    await tx.insert(patternAttachments).values({
      fileId,
      patternId,
      cover:
        recorded.value.kind === "image"
          ? sql`not exists (select 1 from ${patternAttachments} where ${patternAttachments.patternId} = ${patternId} and ${patternAttachments.cover})`
          : false,
    });
    return ok({ id: fileId });
  });
}

/** The pattern's attachments, in the order they were attached. */
export async function getAttachments(
  ctx: WorkspaceContext,
  patternId: string,
): Promise<PatternAttachment[]> {
  if (!isId(patternId)) return [];
  const rows = await ctx.db
    .select({
      id: files.id,
      name: files.name,
      contentType: files.contentType,
      size: files.size,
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
  return rows.map(({ contentType, ...row }) => ({
    ...row,
    kind: fileKindOf(contentType) ?? "pdf",
  }));
}

/** The attachment `fileId` of one of the workspace's patterns. */
async function findAttachment(ctx: Queries, fileId: string) {
  if (!isId(fileId)) return undefined;
  const [attachment] = await ctx.db
    .select({
      patternId: patternAttachments.patternId,
      contentType: files.contentType,
      cover: patternAttachments.cover,
    })
    .from(patternAttachments)
    .innerJoin(files, eq(files.id, patternAttachments.fileId))
    .where(and(eq(files.id, fileId), eq(files.workspaceId, ctx.workspaceId)));
  return attachment;
}

/** As `findAttachment`, with its pattern locked as by `lockPattern`. */
async function lockAttachment(ctx: Queries, fileId: string) {
  const found = await findAttachment(ctx, fileId);
  if (!found) return undefined;
  await lockPattern(ctx, found.patternId);
  // Again: it may have changed, or gone, while waiting for the lock.
  return findAttachment(ctx, fileId);
}

/** Makes the image `fileId` its pattern's cover. */
export async function setCover(
  ctx: StorageContext,
  fileId: string,
): Promise<Result<undefined, "not-found" | "not-an-image">> {
  return ctx.db.transaction(async (tx) => {
    const attachment = await lockAttachment({ ...ctx, db: tx }, fileId);
    if (!attachment) return err("not-found");
    if (fileKindOf(attachment.contentType) !== "image") {
      return err("not-an-image");
    }
    await tx
      .update(patternAttachments)
      .set({ cover: false })
      .where(
        and(
          eq(patternAttachments.patternId, attachment.patternId),
          eq(patternAttachments.cover, true),
        ),
      );
    await tx
      .update(patternAttachments)
      .set({ cover: true })
      .where(eq(patternAttachments.fileId, fileId));
    return ok();
  });
}

/**
 * Removes the attachment `fileId` from its pattern and deletes the stored
 * file, once that is committed. When it was the cover, the pattern's next
 * image takes its place.
 */
export async function removeAttachment(
  ctx: StorageContext,
  fileId: string,
): Promise<Result<undefined, "not-found">> {
  const removed = await ctx.db.transaction(async (tx) => {
    const attachment = await lockAttachment({ ...ctx, db: tx }, fileId);
    if (!attachment) return undefined;
    const deleteStored = await deleteFiles(
      { ...ctx, db: tx },
      workspaceFiles(ctx),
      [fileId],
    );
    if (attachment.cover) {
      const [next] = await tx
        .select({ fileId: patternAttachments.fileId })
        .from(patternAttachments)
        .innerJoin(files, eq(files.id, patternAttachments.fileId))
        .where(
          and(
            eq(patternAttachments.patternId, attachment.patternId),
            inArray(files.contentType, [...fileKinds.image.types]),
          ),
        )
        .orderBy(asc(files.createdAt), asc(files.id))
        .limit(1);
      if (next) {
        await tx
          .update(patternAttachments)
          .set({ cover: true })
          .where(eq(patternAttachments.fileId, next.fileId));
      }
    }
    return deleteStored;
  });
  if (!removed) return err("not-found");
  await removed();
  return ok();
}

/** The ids of the files attached to the pattern, to delete with it. */
export async function attachedFileIds(
  ctx: Queries,
  patternId: string,
): Promise<string[]> {
  const attached = await ctx.db
    .select({ fileId: patternAttachments.fileId })
    .from(patternAttachments)
    .innerJoin(files, eq(files.id, patternAttachments.fileId))
    .where(
      and(
        eq(patternAttachments.patternId, patternId),
        eq(files.workspaceId, ctx.workspaceId),
      ),
    );
  return attached.map(({ fileId }) => fileId);
}
