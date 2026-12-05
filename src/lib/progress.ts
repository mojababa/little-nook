// Progress through a project's written rows: per part instance, at most one
// bookmark, and whether the part is done. Rows within a part are worked in
// order, so a bookmark says everything before it is done; parts may be
// worked in any order. The rules here are the domain's: the projects module
// saves what they give, and the project page shows it at once, before the
// save lands.

/**
 * Where work on a part stopped: on its row `row` (from 0), at the stitch
 * `stitch` (from 0) of that row's stitch tokens, or at the end of the row
 * when `stitch` is null.
 */
export type Bookmark = { row: number; stitch: number | null };

/** A part instance's progress. A done part has no bookmark. */
export type PartProgress = { done: boolean; bookmark: Bookmark | null };

export const partStates = ["not_started", "in_progress", "done"] as const;

export type PartState = (typeof partStates)[number];

/** A part nobody has worked on yet. */
export const notStarted: PartProgress = { done: false, bookmark: null };

export function partState(progress: PartProgress): PartState {
  if (progress.done) return "done";
  return progress.bookmark ? "in_progress" : "not_started";
}

/** Whether the part's row `row` is done: its checkbox is ticked. */
export function isRowDone(progress: PartProgress, row: number): boolean {
  if (progress.done) return true;
  const { bookmark } = progress;
  if (!bookmark) return false;
  return (
    row < bookmark.row || (row === bookmark.row && bookmark.stitch === null)
  );
}

/** How many of the part's `rowCount` rows are done. */
export function rowsDone(progress: PartProgress, rowCount: number): number {
  if (progress.done) return rowCount;
  const { bookmark } = progress;
  if (!bookmark) return 0;
  return bookmark.row + (bookmark.stitch === null ? 1 : 0);
}

/**
 * How many of the stitch tokens of the part's row `row` are done, out of
 * the row's `tokenCount`: those before the bookmark, on its row.
 */
export function stitchesDone(
  progress: PartProgress,
  row: number,
  tokenCount: number,
): number {
  if (isRowDone(progress, row)) return tokenCount;
  const { bookmark } = progress;
  if (bookmark?.row !== row || bookmark.stitch === null) return 0;
  return Math.min(bookmark.stitch, tokenCount);
}

/**
 * The bookmark set on the stitch `stitch` of the row `row`: the stitches
 * before it and every earlier row are done. Reopens a done part.
 */
export function bookmarkAt(row: number, stitch: number): PartProgress {
  return { done: false, bookmark: { row, stitch } };
}

/**
 * The part's progress once its row `row`, of `rowCount`, is ticked: the
 * bookmark at the end of that row, or the part done when it was the last
 * row. A row already done stays as it is.
 */
export function checkRow(
  progress: PartProgress,
  row: number,
  rowCount: number,
): PartProgress {
  if (isRowDone(progress, row)) return progress;
  if (row === rowCount - 1) return { done: true, bookmark: null };
  return { done: false, bookmark: { row, stitch: null } };
}

/**
 * The part's progress once its row `row` is unticked: the bookmark at the
 * end of the row before, or not started when it was the first row. Reopens
 * a done part. A row not done stays as it is.
 */
export function uncheckRow(progress: PartProgress, row: number): PartProgress {
  if (!isRowDone(progress, row)) return progress;
  if (row === 0) return notStarted;
  return { done: false, bookmark: { row: row - 1, stitch: null } };
}

/**
 * The part's progress once its row `row`, of `rowCount`, is ticked
 * (`done`) or unticked.
 */
export function setRowDone(
  progress: PartProgress,
  row: number,
  rowCount: number,
  done: boolean,
): PartProgress {
  return done ? checkRow(progress, row, rowCount) : uncheckRow(progress, row);
}

/** A project's progress over its part instances. */
export type ProjectProgress = {
  parts: number;
  partsDone: number;
  rows: number;
  rowsDone: number;
};

/**
 * A project's progress over its part instances with written rows: a part
 * without any has nothing to tick, so it never counts.
 */
export function projectProgress(
  parts: { progress: PartProgress; rowCount: number }[],
): ProjectProgress {
  return parts.reduce(
    (total, { progress, rowCount }) =>
      rowCount === 0
        ? total
        : {
            parts: total.parts + 1,
            partsDone: total.partsDone + (progress.done ? 1 : 0),
            rows: total.rows + rowCount,
            rowsDone: total.rowsDone + rowsDone(progress, rowCount),
          },
    { parts: 0, partsDone: 0, rows: 0, rowsDone: 0 },
  );
}
