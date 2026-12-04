import { and, eq, inArray, ne, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { Db } from "@/db/client";
import { users, workspaceMembers, workspaces } from "@/db/schema";
import {
  deleteEveryFile,
  userFiles,
  workspaceFiles,
} from "@/server/files/files";
import type { FileStore } from "@/server/files/store";

/**
 * Deletes everything that is only the user's, for when their account is
 * deleted: the workspaces no one else belongs to, with all their data, and
 * the stored files of those and of the user's own (their avatar). Run
 * before the user is deleted.
 *
 * Every stored file goes: the workspace and user rows are locked first,
 * and recording a file key-share locks its owner's row, so an upload being
 * recorded either commits first, and is deleted here, or fails after.
 */
export async function deleteUserData(
  ctx: { db: Db; files: FileStore },
  userId: string,
): Promise<void> {
  const deleteStored = await ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    const others = alias(workspaceMembers, "others");
    const ownWorkspaces = await tx
      .select({ id: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          notExists(
            tx
              .select({ userId: others.userId })
              .from(others)
              .where(
                and(
                  eq(others.workspaceId, workspaceMembers.workspaceId),
                  ne(others.userId, userId),
                ),
              ),
          ),
        ),
      );
    const workspaceIds = ownWorkspaces.map(({ id }) => id);

    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    const cleanUps = [await deleteEveryFile(txCtx, userFiles({ userId }))];
    if (workspaceIds.length) {
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(inArray(workspaces.id, workspaceIds))
        .for("update");
      for (const workspaceId of workspaceIds) {
        cleanUps.push(
          await deleteEveryFile(txCtx, workspaceFiles({ workspaceId })),
        );
      }
      // Everything in them goes with them (foreign keys cascade).
      await tx.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
    }
    return cleanUps;
  });
  for (const cleanUp of deleteStored) await cleanUp();
}
