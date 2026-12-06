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
 * Moves into and out of Done and Sold record transactions (consumption,
 * sales), which later tickets add; until then those columns take no moves.
 */
const moves: Record<ProjectStatus, readonly ProjectStatus[]> = {
  wishlist: ["planned", "in_progress"],
  planned: ["wishlist", "in_progress"],
  in_progress: ["wishlist", "planned", "paused"],
  paused: ["wishlist", "planned", "in_progress"],
  done: [],
  sold: [],
};

/** Whether a project may move from `from` to `to`. */
export function canMove(from: ProjectStatus, to: ProjectStatus): boolean {
  return moves[from].includes(to);
}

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

/** The kinds of file a project's photos can be: only images. */
export const projectPhotoKinds = [
  "image",
] as const satisfies readonly FileKind[];
