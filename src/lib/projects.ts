import { addDays } from "./dates";
import type { FileKind } from "./files";

/** The board's fixed columns, in order: where a project stands. */
export const projectStatuses = [
  "wishlist",
  "planned",
  "in_progress",
  "paused",
  "done",
  "sold",
] as const;

export type ProjectStatus = (typeof projectStatuses)[number];

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return (projectStatuses as readonly unknown[]).includes(value);
}

/**
 * The project state machine: where a project in each status may move.
 * Moves into and out of Done record and delete Consumption transactions,
 * and moves into and out of Sold a Sale transaction, so they are confirmed
 * first. Only a Done project can be sold, and a sale is undone by moving
 * it back to Done.
 */
const moves: Record<ProjectStatus, readonly ProjectStatus[]> = {
  wishlist: ["planned", "in_progress"],
  planned: ["wishlist", "in_progress"],
  in_progress: ["wishlist", "planned", "paused", "done"],
  paused: ["wishlist", "planned", "in_progress", "done"],
  done: ["in_progress", "paused", "sold"],
  sold: ["done"],
};

/** Whether a project may move from `from` to `to`. */
export function canMove(from: ProjectStatus, to: ProjectStatus): boolean {
  return moves[from].includes(to);
}

/**
 * Whether a project in `status` is finished: what it used is recorded, so
 * its materials no longer change.
 */
export function isFinished(status: ProjectStatus): boolean {
  return (finishedStatuses as readonly ProjectStatus[]).includes(status);
}

/** The statuses `isFinished` holds for. */
export const finishedStatuses = [
  "done",
  "sold",
] as const satisfies readonly ProjectStatus[];

/**
 * The statuses whose projects reserve their materials: from the moment
 * work starts, kept while it's paused. Moving back to Wishlist or Planned
 * releases them.
 */
export const reservingStatuses = [
  "in_progress",
  "paused",
] as const satisfies readonly ProjectStatus[];

/** Whether a project in `status` reserves its materials. */
export function reserves(status: ProjectStatus): boolean {
  return (reservingStatuses as readonly ProjectStatus[]).includes(status);
}

/**
 * The statuses whose projects are reminded of their due date: from when
 * they're planned until work on them stops, by pausing or finishing.
 */
export const dueSoonStatuses = [
  "planned",
  "in_progress",
] as const satisfies readonly ProjectStatus[];

/** How many days ahead a due date counts as soon. */
export const dueSoonDays = 3;

/**
 * Whether a project in `status`, due on `dueDate` (YYYY-MM-DD, or null for
 * none), is due soon on `today`: due within `dueSoonDays`, or overdue.
 */
export function isDueSoon(
  status: ProjectStatus,
  dueDate: string | null,
  today: string,
): boolean {
  return (
    (dueSoonStatuses as readonly ProjectStatus[]).includes(status) &&
    dueDate !== null &&
    dueDate <= addDays(today, dueSoonDays)
  );
}

/** The kinds of file a project's photos can be: only images. */
export const projectPhotoKinds = [
  "image",
] as const satisfies readonly FileKind[];
