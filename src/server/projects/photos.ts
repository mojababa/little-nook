import { and, asc, eq, sql } from "drizzle-orm";

import { files, projectPhotos, projects } from "@/db/schema";
import { projectPhotoKinds } from "@/lib/projects";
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
import { isId } from "@/server/inventory/values";
import { err, ok, type Result } from "@/server/result";

import type { TxStorage } from "./snapshot";

// A project's photos: the maker's own pictures of the piece, progress shots
// and the finished piece, uploaded through the shared upload service. One
// of them is the project's cover, which its card on the board shows.

/** A workspace context whose queries may run in a transaction in progress. */
type Queries = Pick<TxStorage, "db" | "workspaceId">;

/** Whether the workspace has the project `projectId`, locking it if `lock`. */
async function projectExists(ctx: Queries, projectId: string, lock = false) {
  if (!isId(projectId)) return false;
  const query = ctx.db
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.workspaceId, ctx.workspaceId),
      ),
    );
  const [project] = await (lock ? query.for("update") : query);
  return project !== undefined;
}

/** Where the browser uploads a photo to add to the project. */
export async function preparePhotoUpload(
  ctx: StorageContext,
  projectId: string,
  request: UploadRequest,
): Promise<Result<PreparedUpload, UploadError | "not-found">> {
  if (!(await projectExists(ctx, projectId))) return err("not-found");
  return prepareUpload(ctx, workspaceFiles(ctx), request, projectPhotoKinds);
}

/**
 * Adds `upload` (prepared by `preparePhotoUpload`) to the project's
 * photos. The first becomes the cover.
 */
export async function addPhoto(
  ctx: StorageContext,
  projectId: string,
  upload: Upload,
): Promise<Result<{ id: string }, UploadError | "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    // Locked, so two photos added at once can't both become the cover.
    if (!(await projectExists(txCtx, projectId, true))) return err("not-found");
    const recorded = await recordUpload(
      txCtx,
      workspaceFiles(ctx),
      upload,
      projectPhotoKinds,
    );
    if (!recorded.ok) return recorded;
    const fileId = recorded.value.id;
    await tx.insert(projectPhotos).values({
      fileId,
      projectId,
      cover: sql`not exists (select 1 from ${projectPhotos} where ${projectPhotos.projectId} = ${projectId} and ${projectPhotos.cover})`,
    });
    return ok({ id: fileId });
  });
}

/** The photo `fileId` of one of the workspace's projects. */
async function findPhoto(ctx: Queries, fileId: string) {
  if (!isId(fileId)) return undefined;
  const [photo] = await ctx.db
    .select({ projectId: projectPhotos.projectId, cover: projectPhotos.cover })
    .from(projectPhotos)
    .innerJoin(files, eq(files.id, projectPhotos.fileId))
    .where(and(eq(files.id, fileId), eq(files.workspaceId, ctx.workspaceId)));
  return photo;
}

/**
 * As `findPhoto`, with its project locked until the transaction `ctx.db`
 * ends, so that changes to its photos go one at a time.
 */
async function lockPhoto(ctx: Queries, fileId: string) {
  const found = await findPhoto(ctx, fileId);
  if (!found) return undefined;
  await projectExists(ctx, found.projectId, true);
  // Again: it may have changed, or gone, while waiting for the lock.
  return findPhoto(ctx, fileId);
}

/** Makes the photo `fileId` its project's cover. */
export async function setCoverPhoto(
  ctx: StorageContext,
  fileId: string,
): Promise<Result<undefined, "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const photo = await lockPhoto({ ...ctx, db: tx }, fileId);
    if (!photo) return err("not-found");
    await tx
      .update(projectPhotos)
      .set({ cover: false })
      .where(
        and(
          eq(projectPhotos.projectId, photo.projectId),
          eq(projectPhotos.cover, true),
        ),
      );
    await tx
      .update(projectPhotos)
      .set({ cover: true })
      .where(eq(projectPhotos.fileId, fileId));
    return ok();
  });
}

/**
 * Deletes the photo `fileId` and, once that is committed, its stored file.
 * When it was the cover, the project's next photo takes its place.
 */
export async function deletePhoto(
  ctx: StorageContext,
  fileId: string,
): Promise<Result<undefined, "not-found">> {
  const deleted = await ctx.db.transaction(async (tx) => {
    const photo = await lockPhoto({ ...ctx, db: tx }, fileId);
    if (!photo) return undefined;
    const deleteStored = await deleteFiles(
      { ...ctx, db: tx },
      workspaceFiles(ctx),
      [fileId],
    );
    if (photo.cover) {
      const [next] = await tx
        .select({ fileId: projectPhotos.fileId })
        .from(projectPhotos)
        .innerJoin(files, eq(files.id, projectPhotos.fileId))
        .where(eq(projectPhotos.projectId, photo.projectId))
        .orderBy(asc(files.createdAt), asc(files.id))
        .limit(1);
      if (next) {
        await tx
          .update(projectPhotos)
          .set({ cover: true })
          .where(eq(projectPhotos.fileId, next.fileId));
      }
    }
    return deleteStored;
  });
  if (!deleted) return err("not-found");
  await deleted();
  return ok();
}
