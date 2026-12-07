"use client";

import { cn } from "cn";
import { Bookmark, Minus, Plus } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  startTransition,
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
} from "react";

import {
  countRowAction,
  setBookmarkAction,
  setRowDoneAction,
} from "@/app/[locale]/(app)/projects/actions";
import type { ProjectError } from "@/app/[locale]/(app)/projects/errors";
import { Button } from "@/components/ui/button";
import {
  bookmarkAt,
  isRowDone,
  partState,
  projectProgress,
  rowsDone,
  stitchesDone,
  setRowDone,
  type PartProgress,
} from "@/lib/progress";

import { bookmarkAnchor, isBookmarkAnchor } from "./bookmark-link";
import { ProjectFormError } from "./project-form-error";

/** A row as the tracker shows it. */
export type TrackedRow = {
  id: string;
  instruction: string;
  stitchCount: number | null;
  note: string;
  /** Whether its instruction was read as stitches, not left as words. */
  parsed: boolean;
  /** Its stitch tokens, as the user reads them: stitches, or its words. */
  tokens: {
    label: string;
    /** Leaves no stitch of its own (a ring, chain or slip stitch). */
    empty: boolean;
  }[];
};

/** A part instance as the tracker shows it. */
export type TrackedPart = {
  id: string;
  /** Its name, numbered when the part is made more than once. */
  name: string;
  rows: TrackedRow[];
  progress: PartProgress;
};

/** A change of progress the user makes, on the part `partId`. */
type Change = { partId: string } & (
  | { kind: "bookmark"; row: number; stitch: number }
  | { kind: "row"; row: number; done: boolean }
);

/** The parts' progress after `change`, by the domain's rules. */
function applyChange(parts: TrackedPart[], change: Change): TrackedPart[] {
  return parts.map((part) => {
    if (part.id !== change.partId) return part;
    const progress =
      change.kind === "bookmark"
        ? bookmarkAt(change.row, change.stitch)
        : setRowDone(part.progress, change.row, part.rows.length, change.done);
    return { ...part, progress };
  });
}

/**
 * The project's part instances, row by row, to follow while working: each
 * row's stitches can be tapped to bookmark where work stopped, and each
 * row ticked once done. Shows every change at once, before it is saved.
 * Opened at a bookmark's anchor (`bookmarkHref`), it scrolls to it.
 */
export function ProgressTracker({ parts }: { parts: TrackedPart[] }) {
  const t = useTranslations("Projects.progress");
  useScrollToBookmark(parts);
  const [shown, showChange] = useOptimistic(parts, applyChange);
  const [error, setError] = useState<{
    partId: string;
    code: ProjectError;
  }>();
  const total = projectProgress(
    shown.map((part) => ({
      progress: part.progress,
      rowCount: part.rows.length,
    })),
  );

  function send(next: Change) {
    startTransition(async () => {
      showChange(next);
      setError(undefined);
      const { error } =
        next.kind === "bookmark"
          ? await setBookmarkAction(next)
          : await setRowDoneAction(next);
      if (error) setError({ partId: next.partId, code: error });
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="font-medium">{t("summary", total)}</p>
        <ProgressBar done={total.rowsDone} total={total.rows} />
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      {shown.map((part) => (
        <PartTracker
          key={part.id}
          part={part}
          send={send}
          error={error?.partId === part.id ? error.code : null}
        />
      ))}
    </div>
  );
}

/**
 * Scrolls to the bookmark the page was opened at, once it shows. Neither
 * the browser nor the router finds it reliably: a page visited before
 * comes back as it was, the bookmark perhaps elsewhere or not there yet,
 * until its `parts` arrive afresh.
 */
function useScrollToBookmark(parts: TrackedPart[]) {
  // The anchor scrolled to on this visit: working on moves the bookmark,
  // and that shouldn't scroll again.
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    const id = bookmarkInUrl();
    if (!id || scrolledTo.current === id) return;
    const row = document.getElementById(id);
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    scrolledTo.current = id;
  }, [parts]);
  // Hidden on leaving, the page may come back to the same bookmark.
  useEffect(
    () => () => {
      scrolledTo.current = null;
    },
    [],
  );
}

/**
 * The bookmark anchor the page's URL ends in, if any. A page visited
 * before may come back with its old anchor still in front of the new one.
 */
function bookmarkInUrl(): string | null {
  const id = decodeURIComponent(window.location.hash.split("#").pop() ?? "");
  return isBookmarkAnchor(id) ? id : null;
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  return (
    <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full bg-green-600 transition-[width] dark:bg-green-500"
        style={{ width: `${total ? (done / total) * 100 : 0}%` }}
      />
    </div>
  );
}

const stateStyles = {
  not_started: "bg-muted text-muted-foreground",
  in_progress:
    "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
  done: "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-100",
};

/**
 * A part instance with its state and rows. A done part folds its rows
 * away, to be opened again when needed.
 */
function PartTracker({
  part,
  send,
  error,
}: {
  part: TrackedPart;
  send: (change: Change) => void;
  error: ProjectError | null;
}) {
  const t = useTranslations("Projects.progress");
  const state = partState(part.progress);
  const headingId = useId();
  const heading = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h3 id={headingId} className="font-semibold break-words">
        {part.name}
      </h3>
      {/* A part without written rows has nothing to track. */}
      {part.rows.length > 0 && (
        <>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              stateStyles[state],
            )}
          >
            {t(`states.${state}`)}
          </span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {t("partRows", {
              done: rowsDone(part.progress, part.rows.length),
              total: part.rows.length,
            })}
          </span>
        </>
      )}
    </div>
  );
  const rows = part.rows.length > 0 && (
    <ol className="flex flex-col gap-3">
      {part.rows.map((row, index) => (
        <RowTracker
          key={row.id}
          partId={part.id}
          row={row}
          index={index}
          progress={part.progress}
          send={send}
        />
      ))}
    </ol>
  );

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border px-4 py-3"
    >
      {state === "done" && rows ? (
        <details
          // Keyed by state: a part done afresh folds its rows away.
          key={state}
          className="group flex flex-col gap-3"
        >
          <summary className="flex cursor-pointer list-none flex-col gap-1">
            {heading}
            <span className="text-sm text-muted-foreground underline underline-offset-4 group-open:hidden">
              {t("showRows")}
            </span>
          </summary>
          <div className="mt-3">{rows}</div>
        </details>
      ) : (
        <>
          {heading}
          {rows}
        </>
      )}
      <ProjectFormError code={error} />
    </section>
  );
}

/**
 * A row: its checkbox, its instruction, and its stitches to tap. Stitches
 * done are green; the bookmarked one is marked.
 */
function RowTracker({
  partId,
  row,
  index,
  progress,
  send,
}: {
  partId: string;
  row: TrackedRow;
  index: number;
  progress: PartProgress;
  send: (change: Change) => void;
}) {
  const t = useTranslations("Projects.progress");
  const tRows = useTranslations("Patterns.instructions");
  const format = useFormatter();
  const number = index + 1;
  const done = isRowDone(progress, index);
  const stitches = stitchesDone(progress, index, row.tokens.length);
  const bookmark =
    !done && progress.bookmark?.row === index ? progress.bookmark.stitch : null;
  // Whether work on the part stopped on this row, or at its end: Continue
  // links here.
  const holdsBookmark = !progress.done && progress.bookmark?.row === index;

  return (
    <li
      id={holdsBookmark ? bookmarkAnchor(partId) : undefined}
      className="flex scroll-mt-20 gap-3"
    >
      <input
        type="checkbox"
        checked={done}
        onChange={(event) =>
          send({ partId, kind: "row", row: index, done: event.target.checked })
        }
        aria-label={t("rowDone", { number })}
        className="mt-0.5 size-5 shrink-0 accent-green-600"
      />
      <span
        aria-hidden
        className="w-7 shrink-0 text-right text-muted-foreground tabular-nums"
      >
        {format.number(number)}.
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {row.parsed && (
          <span
            className={cn(
              "break-words whitespace-pre-wrap",
              done && "text-muted-foreground",
            )}
          >
            {row.instruction}
            {row.stitchCount !== null && (
              <>
                {" "}
                <span
                  aria-hidden
                  className="text-muted-foreground tabular-nums"
                >
                  ({format.number(row.stitchCount)})
                </span>
                <span className="sr-only">
                  {tRows("stitches", { count: row.stitchCount })}
                </span>
              </>
            )}
          </span>
        )}
        <ol
          aria-label={t("stitchesOf", { number })}
          className="flex flex-wrap gap-1"
        >
          {row.tokens.map((token, stitch) => {
            const isBookmark = bookmark === stitch;
            return (
              <li key={stitch}>
                <button
                  type="button"
                  onClick={() =>
                    send({ partId, kind: "bookmark", row: index, stitch })
                  }
                  aria-label={t("bookmarkStitch", {
                    stitch: stitch + 1,
                    number,
                    label: token.label,
                  })}
                  aria-current={isBookmark ? "step" : undefined}
                  className={cn(
                    "flex min-h-8 min-w-8 items-center justify-center gap-1 rounded-md border px-1.5 font-mono text-xs transition-colors",
                    row.parsed ? "bg-muted/50" : "font-sans",
                    token.empty && "border-dashed bg-transparent",
                    stitch < stitches &&
                      "border-green-300 bg-green-100 text-green-900 dark:border-green-800 dark:bg-green-900/40 dark:text-green-100",
                    isBookmark &&
                      "border-primary bg-background font-semibold ring-2 ring-primary",
                  )}
                >
                  {isBookmark && (
                    <Bookmark aria-hidden className="size-3 fill-current" />
                  )}
                  {token.label}
                </button>
              </li>
            );
          })}
        </ol>
        {row.note && (
          <span className="text-sm break-words whitespace-pre-wrap text-muted-foreground">
            {row.note}
          </span>
        )}
      </div>
    </li>
  );
}

/**
 * Counts rows by hand, for a project without written rows: one up or down
 * a tap, shown at once, before it is saved. `compact` leaves out the hint,
 * to sit beside the pattern.
 */
export function RowCounter({
  projectId,
  count,
  compact = false,
}: {
  projectId: string;
  count: number;
  compact?: boolean;
}) {
  const t = useTranslations("Projects.progress");
  const headingId = useId();
  const [shown, add] = useOptimistic(count, (current, by: number) =>
    Math.max(current + by, 0),
  );
  const [error, setError] = useState<ProjectError | null>(null);

  function countBy(by: 1 | -1) {
    startTransition(async () => {
      add(by);
      setError(null);
      setError((await countRowAction({ projectId, by })).error);
    });
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border px-4 py-3"
    >
      <h2 id={headingId} className="text-lg font-semibold tracking-tight">
        {t("counter")}
      </h2>
      <div className="flex items-center gap-4">
        <Button
          type="button"
          variant="outline"
          size="icon-lg"
          className="size-12"
          aria-label={t("countDown")}
          disabled={shown === 0}
          onClick={() => countBy(-1)}
        >
          <Minus aria-hidden />
        </Button>
        <p
          aria-live="polite"
          className="min-w-24 text-center text-lg font-medium tabular-nums"
        >
          {t("rowsWorked", { count: shown })}
        </p>
        <Button
          type="button"
          size="icon-lg"
          className="size-12"
          aria-label={t("countUp")}
          onClick={() => countBy(1)}
        >
          <Plus aria-hidden />
        </Button>
      </div>
      {!compact && (
        <p className="text-sm text-muted-foreground">{t("counterHint")}</p>
      )}
      <ProjectFormError code={error} />
    </section>
  );
}
