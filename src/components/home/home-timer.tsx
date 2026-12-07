"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";

import { stopTimerAction } from "@/app/[locale]/(app)/projects/actions";
import type { ProjectError } from "@/app/[locale]/(app)/projects/errors";
import { useNow } from "@/components/app/use-now";
import { ProjectFormError } from "@/components/projects/project-form-error";
import { Button } from "@/components/ui/button";
import { clock } from "@/lib/work-time";
import type { RunningTimer } from "@/server/projects/work-sessions";

/** The member's running timer, with its time so far, to stop from Home. */
export function HomeTimer({ timer }: { timer: RunningTimer }) {
  const t = useTranslations("Home");
  const headingId = useId();
  const now = useNow();
  const [error, setError] = useState<ProjectError | null>(null);
  const [pending, startPending] = useTransition();

  function stop() {
    startPending(async () => {
      setError(null);
      setError((await stopTimerAction()).error);
    });
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-green-900 dark:border-green-800 dark:bg-green-900/30 dark:text-green-100"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2
            id={headingId}
            className="flex items-center gap-2 text-sm font-medium"
          >
            <span
              aria-hidden
              className="size-2 shrink-0 animate-pulse rounded-full bg-green-600"
            />
            {t("timer")}
          </h2>
          <Link
            href={`/projects/${timer.projectId}`}
            className="truncate text-lg font-semibold underline-offset-4 hover:underline"
          >
            {timer.projectName}
          </Link>
        </div>
        <div className="flex items-center gap-3">
          <span aria-hidden className="font-mono text-lg tabular-nums">
            {now === null ? "" : clock(now - timer.startedAt.getTime())}
          </span>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={stop}
          >
            {pending ? t("stopping") : t("stop")}
          </Button>
        </div>
      </div>
      <ProjectFormError code={error} />
    </section>
  );
}
