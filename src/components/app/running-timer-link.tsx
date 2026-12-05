"use client";

import { cn } from "cn";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { clock } from "@/lib/work-time";
import type { RunningTimer } from "@/server/projects/work-sessions";

import { useNow } from "./use-now";

/**
 * A link to the project the member's timer runs on, with its time so far.
 * `compact` shows only the time, for the mobile header. Its name is only
 * the project's: a ticking clock would be read out over and over.
 */
export function RunningTimerLink({
  timer,
  compact,
}: {
  timer: RunningTimer;
  compact: boolean;
}) {
  const t = useTranslations("Projects.timer");
  const now = useNow();
  const label = t("runningOn", { name: timer.projectName });
  return (
    <Link
      href={`/projects/${timer.projectId}`}
      title={label}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg border border-green-300 bg-green-50 text-sm text-green-900 hover:bg-green-100 dark:border-green-800 dark:bg-green-900/30 dark:text-green-100 dark:hover:bg-green-900/50",
        compact ? "h-9 px-2.5" : "px-3 py-2",
      )}
    >
      <span
        aria-hidden
        className="size-2 shrink-0 animate-pulse rounded-full bg-green-600"
      />
      <span className="sr-only">{label}</span>
      {!compact && (
        <span aria-hidden className="min-w-0 flex-1 truncate">
          {timer.projectName}
        </span>
      )}
      <span aria-hidden className="font-mono tabular-nums">
        {now === null ? "" : clock(now - timer.startedAt.getTime())}
      </span>
    </Link>
  );
}
