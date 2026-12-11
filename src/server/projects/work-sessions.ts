import { and, desc, eq, gt, isNull, lt, ne, or, type SQL } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { projects, users, workSessions } from "@/db/schema";
import { isCalendarDate } from "@/lib/dates";
import type { MemberContext } from "@/server/accounts/workspace-context";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

// Time worked on projects, in work sessions: each start and stop of a
// member's work timer, or added by hand. A member has at most one timer
// running, and their sessions never overlap, so no time counts twice.
//
// Both rules hold per user, not per workspace: their time is theirs
// whichever workspace it was worked for. So the queries that keep them
// (the member's open session, overlaps, the lock on their row) are scoped
// by `userId`, the way profile queries are; everything else, by
// `ctx.workspaceId`. Every user has one workspace until invites exist.

/** A work session as a project's page lists it. */
export type WorkSession = {
  id: string;
  startedAt: Date;
  /** Null while its timer runs. */
  endedAt: Date | null;
};

/** The time worked on a project. */
export type WorkTime = {
  /** Its work sessions, the latest first. */
  sessions: WorkSession[];
  /**
   * The sum of its sessions that have ended, in milliseconds: running
   * timers add their time so far on top.
   */
  totalMs: number;
};

/**
 * Why a work session's times were refused, keyed by input: `startedAt`
 * or `endedAt`. (One that overlaps another session is refused as a
 * whole.)
 */
export type SessionInputError =
  "invalid-time" | "end-required" | "ends-before-start" | "in-future";

/** The member's running timer, as the app shell shows it. */
export type RunningTimer = {
  /** Its open work session. */
  sessionId: string;
  projectId: string;
  projectName: string;
  startedAt: Date;
};

/** Whether the workspace has the project `id`. */
async function hasProject(
  tx: Executor,
  ctx: WorkspaceContext,
  id: string,
): Promise<boolean> {
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.workspaceId, ctx.workspaceId)));
  return project !== undefined;
}

/**
 * Starts the member's timer on the project: a new running work session.
 */
export async function startTimer(
  ctx: MemberContext,
  projectId: string,
): Promise<Result<undefined, "not-found">> {
  if (!isId(projectId)) return err("not-found");
  return ctx.db.transaction(async (tx) => {
    await lockMember(tx, ctx.userId);
    if (!(await hasProject(tx, ctx, projectId))) return err("not-found");
    const open = await openSession(tx, ctx.userId);
    if (open?.projectId === projectId) return ok();
    const now = new Date();
    if (open) await endSession(tx, open, now);
    await tx.insert(workSessions).values({
      workspaceId: ctx.workspaceId,
      projectId,
      userId: ctx.userId,
      startedAt: now,
    });
    return ok();
  });
}

/** Stops the member's running timer, ending its work session. */
export async function stopTimer(
  ctx: MemberContext,
): Promise<Result<undefined, "not-running">> {
  return ctx.db.transaction(async (tx) => {
    await lockMember(tx, ctx.userId);
    const open = await openSession(tx, ctx.userId);
    if (!open) return err("not-running");
    await endSession(tx, open, new Date());
    return ok();
  });
}

/**
 * Locks the user's row until the transaction ends, so that changes to
 * their sessions take turns: each sees the others' done.
 */
async function lockMember(tx: Executor, userId: string) {
  await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for("update");
}

/** The user's open work session: their running timer. */
async function openSession(tx: Executor, userId: string) {
  const [open] = await tx
    .select({
      id: workSessions.id,
      projectId: workSessions.projectId,
      startedAt: workSessions.startedAt,
    })
    .from(workSessions)
    .where(and(eq(workSessions.userId, userId), isNull(workSessions.endedAt)));
  return open;
}

/**
 * Ends the open session at `now`. One that took no time (started that
 * same instant, or later by another server's clock) is dropped instead:
 * a session must end after it starts.
 */
async function endSession(
  tx: Executor,
  open: { id: string; startedAt: Date },
  now: Date,
) {
  if (now <= open.startedAt) {
    await tx.delete(workSessions).where(eq(workSessions.id, open.id));
    return;
  }
  await tx
    .update(workSessions)
    .set({ endedAt: now })
    .where(eq(workSessions.id, open.id));
}

/**
 * The member's running timer, or null when none runs. Their one timer, so
 * it shows whichever of their workspaces it runs in.
 */
export async function runningTimer(
  ctx: MemberContext,
): Promise<RunningTimer | null> {
  const [running] = await ctx.db
    .select({
      sessionId: workSessions.id,
      projectId: projects.id,
      projectName: projects.name,
      startedAt: workSessions.startedAt,
    })
    .from(workSessions)
    .innerJoin(projects, eq(projects.id, workSessions.projectId))
    .where(
      and(eq(workSessions.userId, ctx.userId), isNull(workSessions.endedAt)),
    );
  return running ?? null;
}

/** The time worked on the workspace's project, or undefined without it. */
export async function getWorkTime(
  ctx: WorkspaceContext,
  projectId: string,
): Promise<WorkTime | undefined> {
  if (!isId(projectId)) return undefined;
  if (!(await hasProject(ctx.db, ctx, projectId))) return undefined;
  const sessions = await ctx.db
    .select({
      id: workSessions.id,
      startedAt: workSessions.startedAt,
      endedAt: workSessions.endedAt,
    })
    .from(workSessions)
    .where(eq(workSessions.projectId, projectId))
    .orderBy(desc(workSessions.startedAt), desc(workSessions.id));
  const totalMs = sessions.reduce(
    (total, { startedAt, endedAt }) =>
      endedAt ? total + (endedAt.getTime() - startedAt.getTime()) : total,
    0,
  );
  return { sessions, totalMs };
}

/**
 * Adds time the member worked on the project without the timer (it was
 * forgotten): from `startedAt` to `endedAt`, as ISO 8601 instants with
 * their offset. It must end after it starts, by now, and not overlap
 * another of the member's sessions.
 */
export async function addWorkSession(
  ctx: MemberContext,
  input: { projectId: string; startedAt: string; endedAt: string },
): Promise<
  Result<{ id: string }, "not-found" | "overlaps", SessionInputError>
> {
  const times = parseTimes(input, { endRequired: true });
  if (!times.ok) return times;
  const { startedAt } = times.value;
  // Required, so there is one.
  const endedAt = times.value.endedAt!;
  if (!isId(input.projectId)) return err("not-found");
  return ctx.db.transaction(async (tx) => {
    await lockMember(tx, ctx.userId);
    if (!(await hasProject(tx, ctx, input.projectId))) {
      return err("not-found");
    }
    if (await overlaps(tx, { userId: ctx.userId, startedAt, endedAt })) {
      return err("overlaps");
    }
    const [added] = await tx
      .insert(workSessions)
      .values({
        workspaceId: ctx.workspaceId,
        projectId: input.projectId,
        userId: ctx.userId,
        startedAt,
        endedAt,
      })
      .returning({ id: workSessions.id });
    return ok(added);
  });
}

/**
 * Changes when the workspace's work session `id` started and ended, by
 * the rules of adding one. A running timer's session may stay running,
 * with a blank `endedAt`, or be ended; one that has ended needs an end.
 */
export async function updateWorkSession(
  ctx: WorkspaceContext,
  input: { id: string; startedAt: string; endedAt: string },
): Promise<Result<undefined, "not-found" | "overlaps", SessionInputError>> {
  const times = parseTimes(input, { endRequired: false });
  if (!times.ok) return times;
  const { startedAt, endedAt } = times.value;
  if (!isId(input.id)) return err("not-found");
  return ctx.db.transaction(async (tx) => {
    const owner = await sessionOwner(tx, ctx, input.id);
    if (!owner) return err("not-found");
    // Its owner's sessions take turns, so the overlap check stays true.
    await lockMember(tx, owner);
    const [session] = await tx
      .select({ endedAt: workSessions.endedAt })
      .from(workSessions)
      .where(eq(workSessions.id, input.id));
    if (!session) return err("not-found");
    if (session.endedAt && !endedAt) {
      return refuseFields({ endedAt: "end-required" })!;
    }
    const edited = { userId: owner, startedAt, endedAt, except: input.id };
    if (await overlaps(tx, edited)) return err("overlaps");
    await tx
      .update(workSessions)
      .set({ startedAt, endedAt })
      .where(eq(workSessions.id, input.id));
    return ok();
  });
}

/**
 * Deletes the workspace's work session `id`: a running timer's is
 * discarded, without counting its time.
 */
export async function deleteWorkSession(
  ctx: WorkspaceContext,
  id: string,
): Promise<Result<undefined, "not-found">> {
  if (!isId(id)) return err("not-found");
  const [deleted] = await ctx.db
    .delete(workSessions)
    .where(
      and(
        eq(workSessions.id, id),
        eq(workSessions.workspaceId, ctx.workspaceId),
      ),
    )
    .returning({ id: workSessions.id });
  return deleted ? ok() : err("not-found");
}

/** Whose the workspace's work session `id` is, if there is one. */
async function sessionOwner(
  tx: Executor,
  ctx: WorkspaceContext,
  id: string,
): Promise<string | undefined> {
  const [session] = await tx
    .select({ userId: workSessions.userId })
    .from(workSessions)
    .where(
      and(
        eq(workSessions.id, id),
        eq(workSessions.workspaceId, ctx.workspaceId),
      ),
    );
  return session?.userId;
}

/**
 * Whether the user has a session, other than `except`, that shares time
 * with the one from `startedAt` to `endedAt` (null: still running).
 * Sessions may meet, one ending as the next starts.
 */
async function overlaps(
  tx: Executor,
  session: {
    userId: string;
    startedAt: Date;
    endedAt: Date | null;
    except?: string;
  },
): Promise<boolean> {
  const conditions: (SQL | undefined)[] = [
    eq(workSessions.userId, session.userId),
    or(
      isNull(workSessions.endedAt),
      gt(workSessions.endedAt, session.startedAt),
    ),
    session.endedAt ? lt(workSessions.startedAt, session.endedAt) : undefined,
    session.except ? ne(workSessions.id, session.except) : undefined,
  ];
  const [found] = await tx
    .select({ id: workSessions.id })
    .from(workSessions)
    .where(and(...conditions))
    .limit(1);
  return found !== undefined;
}

/**
 * A session's times as sent: `endedAt` blank for one still running,
 * unless `endRequired`. Each must be an ISO 8601 instant with its offset,
 * not in the future (give or take `clockSlackMs`), and the end after the
 * start: every wrong time is refused at once. (An edit learns whether its
 * session needs an end only from the session, so refuses a missing one on
 * its own.)
 */
function parseTimes(
  input: { startedAt: string; endedAt: string },
  { endRequired }: { endRequired: boolean },
): Result<{ startedAt: Date; endedAt: Date | null }, never, SessionInputError> {
  const fieldErrors: FieldErrors<SessionInputError> = {};
  const latest = Date.now() + clockSlackMs;
  const startedAt = parseInstant(input.startedAt);
  if (!startedAt) fieldErrors.startedAt = "invalid-time";
  else if (startedAt.getTime() > latest) fieldErrors.startedAt = "in-future";
  const endedAt = input.endedAt.trim() ? parseInstant(input.endedAt) : null;
  if (endedAt === undefined) fieldErrors.endedAt = "invalid-time";
  else if (endedAt === null) {
    if (endRequired) fieldErrors.endedAt = "end-required";
  } else if (startedAt && endedAt <= startedAt) {
    fieldErrors.endedAt = "ends-before-start";
  } else if (endedAt.getTime() > latest) fieldErrors.endedAt = "in-future";
  const refused = refuseFields(fieldErrors);
  if (refused) return refused;
  // Neither is undefined (invalid) once refused times are out.
  return ok({ startedAt: startedAt!, endedAt: endedAt ?? null });
}

/**
 * How far ahead of the server's clock a time may be: the device's, which
 * the form starts from, may run a little fast.
 */
const clockSlackMs = 60_000;

const instantPattern =
  /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The instant `text` names, as ISO 8601 with an offset, if it is one. */
function parseInstant(text: string): Date | undefined {
  const match = instantPattern.exec(text.trim());
  if (!match || !isCalendarDate(match[1])) return undefined;
  const instant = new Date(match[0]);
  return Number.isNaN(instant.getTime()) ? undefined : instant;
}
