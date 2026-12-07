import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
} from "drizzle-orm";

import type { Db } from "@/db/client";
import { notifications, projects } from "@/db/schema";
import { addDays, today } from "@/lib/dates";
import { dueSoonDays, dueSoonStatuses, isDueSoon } from "@/lib/projects";
import type { WorkspaceContext } from "@/server/context";

import { bestEffort } from "./notifications";

// Due-soon notifications remind the maker of client orders coming due: a
// project that is Planned or In progress, due within `dueSoonDays` or overdue
// (`isDueSoon`). There is at most one open per project, raised for its
// due date then: it resolves once the project moves on (to Paused, Done,
// or back to Wishlist) or its due date changes, when it is raised anew
// should the new date be near too.
//
// A daily job raises them as due dates come near; changes to a project's
// status or due date refresh its own at once.

/**
 * The condition picking the projects due soon on `day` (YYYY-MM-DD), as
 * `isDueSoon` has it.
 */
export function dueSoonOn(day: string): SQL {
  return and(
    inArray(projects.status, dueSoonStatuses),
    lte(projects.dueDate, addDays(day, dueSoonDays)),
  )!;
}

/**
 * Raises and resolves the due-soon notifications of every workspace as of
 * `now`: the daily job.
 */
export async function refreshDueSoonNotifications(
  db: Db,
  now: Date,
): Promise<void> {
  await updateDueSoon(db, undefined, now);
}

/**
 * Raises or resolves the due-soon notifications of the workspace's
 * `projectIds`. Run after anything that changes their status or due date,
 * once that change is saved.
 *
 * Never throws: the change it follows went through, so failing it would
 * only invite the change again. A failure is logged, and the daily job
 * catches up.
 */
export async function refreshProjectsDueSoon(
  ctx: WorkspaceContext,
  projectIds: string[],
): Promise<void> {
  if (!projectIds.length) return;
  await bestEffort("due-soon", () =>
    updateDueSoon(
      ctx.db,
      and(
        eq(projects.workspaceId, ctx.workspaceId),
        inArray(projects.id, projectIds),
      ),
      new Date(),
    ),
  );
}

/**
 * Brings the due-soon notifications of the projects `scope` picks up to
 * `now`; with no `scope`, of every workspace's.
 */
async function updateDueSoon(db: Db, scope: SQL | undefined, now: Date) {
  const day = today(now);
  await db.transaction(async (tx) => {
    // Refreshes of the same projects take turns, and wait for changes to
    // them in progress, so the last one to run sees the latest.
    const rows = await tx
      .select({
        id: projects.id,
        workspaceId: projects.workspaceId,
        status: projects.status,
        dueDate: projects.dueDate,
        open: { id: notifications.id, dueDate: notifications.dueDate },
      })
      .from(projects)
      .leftJoin(
        notifications,
        and(
          eq(notifications.projectId, projects.id),
          eq(notifications.kind, "due_soon"),
          isNull(notifications.resolvedAt),
        ),
      )
      .where(
        and(
          scope,
          // Those that may be due soon, and those said to be.
          or(dueSoonOn(day), isNotNull(notifications.id)),
        ),
      )
      .orderBy(projects.id)
      .for("no key update", { of: projects });

    const resolve: string[] = [];
    const raise: typeof rows = [];
    for (const row of rows) {
      const due = isDueSoon(row.status, row.dueDate, day);
      const forItsDueDate = row.open?.dueDate === row.dueDate;
      if (row.open && !(due && forItsDueDate)) resolve.push(row.open.id);
      if (due && !forItsDueDate) raise.push(row);
    }

    if (resolve.length) {
      await tx
        .update(notifications)
        .set({ resolvedAt: now })
        .where(
          and(
            inArray(notifications.id, resolve),
            isNull(notifications.resolvedAt),
          ),
        );
    }
    if (raise.length) {
      await tx
        .insert(notifications)
        .values(
          raise.map((row) => ({
            workspaceId: row.workspaceId,
            kind: "due_soon" as const,
            projectId: row.id,
            dueDate: row.dueDate,
          })),
        )
        .onConflictDoNothing();
    }
  });
}
