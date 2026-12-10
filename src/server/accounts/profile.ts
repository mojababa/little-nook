import { eq } from "drizzle-orm";

import type { Db, Tx } from "@/db/client";
import { userAvatars, users } from "@/db/schema";
import type { FileKind } from "@/lib/files";
import {
  deleteFiles,
  prepareUpload,
  recordUpload,
  userFiles,
  type PreparedUpload,
  type Upload,
  type UploadError,
  type UploadRequest,
} from "@/server/files/files";
import type { FileStore } from "@/server/files/store";
import { ok, refuseFields, type Result } from "@/server/result";

// The user's profile: their name and avatar, as settings edits them. The
// avatar is one of the user's own files, not their workspace's.

/** Acting for the user `userId`. */
export type UserContext = { db: Db; userId: string };

/** Acting for the user `userId`, with the app's object storage. */
export type ProfileContext = UserContext & { files: FileStore };

/** What an avatar may be. */
export const avatarKinds: readonly FileKind[] = ["image"];

export type Profile = {
  name: string;
  email: string;
  /** The avatar's file id, or null when they have none. */
  avatarId: string | null;
};

export async function getProfile(ctx: UserContext): Promise<Profile> {
  const [profile] = await ctx.db
    .select({
      name: users.name,
      email: users.email,
      avatarId: userAvatars.fileId,
    })
    .from(users)
    .leftJoin(userAvatars, eq(userAvatars.userId, users.id))
    .where(eq(users.id, ctx.userId));
  return profile;
}

/** Changes the name the user goes by. */
export async function renameUser(
  ctx: UserContext,
  input: { name: string },
): Promise<Result<undefined, never, "name-required">> {
  const name = input.name.trim();
  if (!name) return refuseFields({ name: "name-required" })!;
  await ctx.db
    .update(users)
    .set({ name, updatedAt: new Date() })
    .where(eq(users.id, ctx.userId));
  return ok();
}

/** Where the browser uploads a picture to make the user's avatar. */
export function prepareAvatarUpload(
  ctx: ProfileContext,
  request: UploadRequest,
): Promise<Result<PreparedUpload, UploadError>> {
  return prepareUpload(ctx, userFiles(ctx), request, avatarKinds);
}

/**
 * Locks the user's row until the transaction `tx` ends, so changes to
 * their avatar go one at a time and the one replaced is always deleted.
 * Then the avatar's file id, if they have one.
 */
async function lockAvatar(tx: Tx, userId: string) {
  await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for("update");
  const [avatar] = await tx
    .select({ fileId: userAvatars.fileId })
    .from(userAvatars)
    .where(eq(userAvatars.userId, userId));
  return avatar?.fileId;
}

/**
 * Makes `upload` (prepared by `prepareAvatarUpload`) the user's avatar.
 * The one it replaces is deleted, stored file and all.
 */
export async function setAvatar(
  ctx: ProfileContext,
  upload: Upload,
): Promise<Result<{ id: string }, UploadError>> {
  const result = await ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    const replaced = await lockAvatar(tx, ctx.userId);
    const recorded = await recordUpload(
      txCtx,
      userFiles(ctx),
      upload,
      avatarKinds,
    );
    if (!recorded.ok) return recorded;
    const fileId = recorded.value.id;
    await tx
      .insert(userAvatars)
      .values({ userId: ctx.userId, fileId })
      .onConflictDoUpdate({
        target: userAvatars.userId,
        set: { fileId, updatedAt: new Date() },
      });
    const deleteStored = await deleteFiles(
      txCtx,
      userFiles(ctx),
      replaced ? [replaced] : [],
    );
    return ok({ id: fileId, deleteStored });
  });
  if (!result.ok) return result;
  await result.value.deleteStored();
  return ok({ id: result.value.id });
}

/** Removes the user's avatar, if they have one, stored file and all. */
export async function removeAvatar(
  ctx: ProfileContext,
): Promise<Result<undefined, never>> {
  const deleteStored = await ctx.db.transaction(async (tx) => {
    const current = await lockAvatar(tx, ctx.userId);
    return deleteFiles(
      { ...ctx, db: tx },
      userFiles(ctx),
      current ? [current] : [],
    );
  });
  await deleteStored();
  return ok();
}
