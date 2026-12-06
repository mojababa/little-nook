import { and, asc, eq, sql } from "drizzle-orm";

import { files, offerPhotos, offers } from "@/db/schema";
import { offerPhotoKinds } from "@/lib/offers";
import type { WorkspaceScope } from "@/server/context";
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

// An offer's photos: pictures of the product for the catalogue, uploaded
// through the shared upload service. One of them is the offer's cover,
// which the catalogue shows. They work as a project's photos do
// (src/server/projects/photos.ts).

/** Whether the workspace has the offer `offerId`, locking it if `lock`. */
async function offerExists(ctx: WorkspaceScope, offerId: string, lock = false) {
  if (!isId(offerId)) return false;
  const query = ctx.db
    .select({ id: offers.id })
    .from(offers)
    .where(
      and(eq(offers.id, offerId), eq(offers.workspaceId, ctx.workspaceId)),
    );
  const [offer] = await (lock ? query.for("update") : query);
  return offer !== undefined;
}

/** Where the browser uploads a photo to add to the offer. */
export async function prepareOfferPhotoUpload(
  ctx: StorageContext,
  offerId: string,
  request: UploadRequest,
): Promise<Result<PreparedUpload, UploadError | "not-found">> {
  if (!(await offerExists(ctx, offerId))) return err("not-found");
  return prepareUpload(ctx, workspaceFiles(ctx), request, offerPhotoKinds);
}

/**
 * Adds `upload` (prepared by `prepareOfferPhotoUpload`) to the offer's
 * photos. The first becomes the cover.
 */
export async function addOfferPhoto(
  ctx: StorageContext,
  offerId: string,
  upload: Upload,
): Promise<Result<{ id: string }, UploadError | "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    // Locked, so two photos added at once can't both become the cover.
    if (!(await offerExists(txCtx, offerId, true))) return err("not-found");
    const recorded = await recordUpload(
      txCtx,
      workspaceFiles(ctx),
      upload,
      offerPhotoKinds,
    );
    if (!recorded.ok) return recorded;
    const fileId = recorded.value.id;
    await tx.insert(offerPhotos).values({
      fileId,
      offerId,
      cover: sql`not exists (select 1 from ${offerPhotos} where ${offerPhotos.offerId} = ${offerId} and ${offerPhotos.cover})`,
    });
    return ok({ id: fileId });
  });
}

/** The photo `fileId` of one of the workspace's offers. */
async function findPhoto(ctx: WorkspaceScope, fileId: string) {
  if (!isId(fileId)) return undefined;
  const [photo] = await ctx.db
    .select({ offerId: offerPhotos.offerId, cover: offerPhotos.cover })
    .from(offerPhotos)
    .innerJoin(files, eq(files.id, offerPhotos.fileId))
    .where(and(eq(files.id, fileId), eq(files.workspaceId, ctx.workspaceId)));
  return photo;
}

/**
 * As `findPhoto`, with its offer locked until the transaction `ctx.db`
 * ends, so that changes to its photos go one at a time.
 */
async function lockPhoto(ctx: WorkspaceScope, fileId: string) {
  const found = await findPhoto(ctx, fileId);
  if (!found) return undefined;
  await offerExists(ctx, found.offerId, true);
  // Again: it may have changed, or gone, while waiting for the lock.
  return findPhoto(ctx, fileId);
}

/** Makes the photo `fileId` its offer's cover. */
export async function setOfferCoverPhoto(
  ctx: StorageContext,
  fileId: string,
): Promise<Result<undefined, "not-found">> {
  return ctx.db.transaction(async (tx) => {
    const photo = await lockPhoto({ ...ctx, db: tx }, fileId);
    if (!photo) return err("not-found");
    await tx
      .update(offerPhotos)
      .set({ cover: false })
      .where(
        and(
          eq(offerPhotos.offerId, photo.offerId),
          eq(offerPhotos.cover, true),
        ),
      );
    await tx
      .update(offerPhotos)
      .set({ cover: true })
      .where(eq(offerPhotos.fileId, fileId));
    return ok();
  });
}

/**
 * Deletes the photo `fileId` and, once that is committed, its stored file.
 * When it was the cover, the offer's next photo takes its place.
 */
export async function deleteOfferPhoto(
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
        .select({ fileId: offerPhotos.fileId })
        .from(offerPhotos)
        .innerJoin(files, eq(files.id, offerPhotos.fileId))
        .where(eq(offerPhotos.offerId, photo.offerId))
        .orderBy(asc(files.createdAt), asc(files.id))
        .limit(1);
      if (next) {
        await tx
          .update(offerPhotos)
          .set({ cover: true })
          .where(eq(offerPhotos.fileId, next.fileId));
      }
    }
    return deleteStored;
  });
  if (!deleted) return err("not-found");
  await deleted();
  return ok();
}
