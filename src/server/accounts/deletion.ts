import { and, eq, inArray, ne, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { users, workspaceMembers, workspaces } from "@/db/schema";
import {
  deleteEveryFile,
  userFiles,
  workspaceFiles,
} from "@/server/files/files";

import type { ProfileContext } from "./profile";

/**
 * Deletes the user's account with everything that is only theirs: the
 * workspaces no one else belongs to, with all their data, and the stored
 * files of those and of the user's own (their avatar). Workspaces they
 * share would keep going without them.
 *
 * All in one transaction, so a failure deletes nothing; the stored bytes
 * go once it has committed. Better Auth's own delete, which runs after
 * this, finds nothing left. The workspace and user rows are locked first,
 * and recording a file key-share locks its owner's row, so an upload being
 * recorded either commits first, and is deleted here, or fails after.
 */
export async function deleteAccount(ctx: ProfileContext): Promise<void> {
  const cleanUps = await ctx.db.transaction(async (tx) => {
    const txCtx = { ...ctx, db: tx };
    const others = alias(workspaceMembers, "others");
    const ownWorkspaces = await tx
      .select({ id: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, ctx.userId),
          notExists(
            tx
              .select({ userId: others.userId })
              .from(others)
              .where(
                and(
                  eq(others.workspaceId, workspaceMembers.workspaceId),
                  ne(others.userId, ctx.userId),
                ),
              ),
          ),
        ),
      );
    const workspaceIds = ownWorkspaces.map(({ id }) => id);

    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .for("update");
    const pending = [await deleteEveryFile(txCtx, userFiles(ctx))];
    if (workspaceIds.length) {
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(inArray(workspaces.id, workspaceIds))
        .for("update");
      for (const workspaceId of workspaceIds) {
        pending.push(
          await deleteEveryFile(txCtx, workspaceFiles({ workspaceId })),
        );
      }
      // Everything in them goes with them (foreign keys cascade).
      await tx.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
    }
    // Their sessions, sign-in methods and memberships cascade.
    await tx.delete(users).where(eq(users.id, ctx.userId));
    return pending;
  });
  for (const cleanUp of cleanUps) await cleanUp();
}
