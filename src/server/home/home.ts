import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";

import {
  categories,
  items,
  patterns,
  projectParts,
  projectRows,
  projects,
} from "@/db/schema";
import { today } from "@/lib/dates";
import {
  projectProgress,
  type Bookmark,
  type ProjectProgress,
} from "@/lib/progress";
import type { MemberContext } from "@/server/accounts/workspace-context";
import type { WorkspaceContext } from "@/server/context";
import { dueSoonOn } from "@/server/notifications/due-soon";
import {
  listNotifications,
  type LowStockNotification,
} from "@/server/notifications/notifications";
import { partProgress } from "@/server/projects/progress";
import {
  runningTimer,
  type RunningTimer,
} from "@/server/projects/work-sessions";

// Home: what matters on opening the app, read from the modules that own it.

/** The Home dashboard, as the member sees it. */
export type Home = {
  /** The member's running timer, or null when none runs. */
  timer: RunningTimer | null;
  /** The projects In progress, the latest started first. */
  inProgress: HomeProject[];
  /**
   * The client orders due soon (`isDueSoon`), overdue ones included, the
   * soonest first.
   */
  dueSoon: DueProject[];
  /**
   * The variants running low, newest alert first: those with an open
   * low-stock notification, read or not.
   */
  lowStock: LowStockNotification["variant"][];
  /**
   * The bookmarks to continue from, in projects In progress (as
   * `inProgress` lists them) and then Paused ones (the latest paused
   * first), each by part.
   */
  bookmarks: ContinuePoint[];
  /** What the workspace has, to guide a new user to set it up. */
  setUp: { inventory: boolean; patterns: boolean };
};

/** A project in progress, as Home lists it. */
export type HomeProject = {
  id: string;
  name: string;
  /** Its parts and rows done, over its part instances with written rows. */
  progress: ProjectProgress;
};

/** A client order due soon, as Home lists it. */
export type DueProject = {
  id: string;
  name: string;
  clientName: string;
  /** YYYY-MM-DD. */
  dueDate: string;
  /** Whether its due date has passed. */
  overdue: boolean;
};

/** A bookmark to continue work from: where work on a part stopped. */
export type ContinuePoint = {
  projectId: string;
  projectName: string;
  /** The part instance it is in. */
  partId: string;
  partName: string;
  /** Which of its part's pieces it is, from 1; null for a part made once. */
  instance: number | null;
  bookmark: Bookmark;
};

/** The workspace's Home, as the member sees it `now`. */
export async function getHome(
  ctx: MemberContext,
  now = new Date(),
): Promise<Home> {
  const [timer, { inProgress, bookmarks }, dueSoon, notifications, setUp] =
    await Promise.all([
      runningTimer(ctx),
      workInProgress(ctx),
      projectsDueSoon(ctx, today(now)),
      listNotifications(ctx),
      whatIsSetUp(ctx),
    ]);
  return {
    timer,
    inProgress,
    dueSoon,
    lowStock: notifications.flatMap((notification) =>
      notification.kind === "low-stock" ? [notification.variant] : [],
    ),
    bookmarks,
    setUp,
  };
}

/**
 * The workspace's projects In progress, the latest started first, and the
 * bookmarks in them and in its Paused projects.
 */
async function workInProgress(
  ctx: WorkspaceContext,
): Promise<Pick<Home, "inProgress" | "bookmarks">> {
  const rows = await ctx.db
    .select({ id: projects.id, name: projects.name, status: projects.status })
    .from(projects)
    .where(
      and(
        eq(projects.workspaceId, ctx.workspaceId),
        inArray(projects.status, ["in_progress", "paused"]),
      ),
    )
    .orderBy(desc(projects.movedAt), asc(projects.id));
  if (!rows.length) return { inProgress: [], bookmarks: [] };
  const working = rows.filter((row) => row.status === "in_progress");
  const paused = rows.filter((row) => row.status === "paused");
  const parts = await ctx.db
    .select({
      id: projectParts.id,
      projectId: projectParts.projectId,
      name: projectParts.name,
      instance: projectParts.instance,
      done: projectParts.done,
      bookmarkRow: projectParts.bookmarkRow,
      bookmarkStitch: projectParts.bookmarkStitch,
      rowCount: count(projectRows.id),
    })
    .from(projectParts)
    .leftJoin(projectRows, eq(projectRows.partId, projectParts.id))
    .where(
      inArray(
        projectParts.projectId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(projectParts.id)
    .orderBy(asc(projectParts.position));
  const partsOf = (projectId: string) =>
    parts
      .filter((part) => part.projectId === projectId)
      .map((part) => ({ ...part, progress: partProgress(part) }));
  return {
    inProgress: working.map(({ id, name }) => ({
      id,
      name,
      progress: projectProgress(partsOf(id)),
    })),
    bookmarks: [...working, ...paused].flatMap((row) =>
      partsOf(row.id).flatMap(({ progress: { bookmark }, ...part }) =>
        bookmark
          ? [
              {
                projectId: row.id,
                projectName: row.name,
                partId: part.id,
                partName: part.name,
                instance: part.instance,
                bookmark,
              },
            ]
          : [],
      ),
    ),
  };
}

/**
 * The workspace's client orders due soon on `day` (YYYY-MM-DD), the
 * soonest first. Read from the projects themselves, as `isDueSoon` has
 * it, rather than from their notifications: those catch up on due dates
 * coming near only once a day.
 */
async function projectsDueSoon(
  ctx: WorkspaceContext,
  day: string,
): Promise<DueProject[]> {
  const rows = await ctx.db
    .select({
      id: projects.id,
      name: projects.name,
      clientName: projects.clientName,
      dueDate: projects.dueDate,
    })
    .from(projects)
    .where(and(eq(projects.workspaceId, ctx.workspaceId), dueSoonOn(day)))
    .orderBy(asc(projects.dueDate), asc(projects.name), asc(projects.id));
  return rows.flatMap(({ dueDate, ...row }) =>
    dueDate === null ? [] : [{ ...row, dueDate, overdue: dueDate < day }],
  );
}

/**
 * Whether the workspace has inventory and patterns: any that aren't
 * archived.
 */
async function whatIsSetUp(ctx: WorkspaceContext): Promise<Home["setUp"]> {
  const [item, pattern] = await Promise.all([
    ctx.db
      .select({ id: items.id })
      .from(items)
      .innerJoin(categories, eq(categories.id, items.categoryId))
      .where(
        and(
          eq(items.workspaceId, ctx.workspaceId),
          isNull(items.archivedAt),
          isNull(categories.archivedAt),
        ),
      )
      .limit(1),
    ctx.db
      .select({ id: patterns.id })
      .from(patterns)
      .where(
        and(
          eq(patterns.workspaceId, ctx.workspaceId),
          isNull(patterns.archivedAt),
        ),
      )
      .limit(1),
  ]);
  return { inventory: item.length > 0, patterns: pattern.length > 0 };
}
