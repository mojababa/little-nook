"use client";

import { Play, Square } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  startTransition,
  useActionState,
  useId,
  useState,
  useTransition,
} from "react";

import {
  addWorkSessionAction,
  deleteWorkSessionAction,
  startTimerAction,
  stopTimerAction,
  updateWorkSessionAction,
  type FormState,
} from "@/app/[locale]/(app)/projects/actions";
import type { ProjectError } from "@/app/[locale]/(app)/projects/errors";
import { useNow, useTimeZone } from "@/components/app/use-now";
import { CheckedInput } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  clock,
  hoursAndMinutes,
  localInputValue,
  typedInstant,
} from "@/lib/work-time";
import type {
  RunningTimer,
  WorkSession,
} from "@/server/projects/work-sessions";

import { ProjectFormError } from "./project-form-error";

const initialState: FormState = { error: null };

/**
 * The project's work timer: its total time worked, a button to start or
 * stop the member's timer on it, and its sessions to edit, or add to.
 */
export function WorkTimer({
  projectId,
  sessions,
  totalMs,
  running,
}: {
  projectId: string;
  /** The project's work sessions, the latest first. */
  sessions: WorkSession[];
  /** The time of its sessions that have ended. */
  totalMs: number;
  /** The member's running timer, on whichever project. */
  running: Pick<RunningTimer, "sessionId" | "projectId" | "projectName"> | null;
}) {
  const t = useTranslations("Projects.timer");
  const headingId = useId();
  const now = useNow();
  const [error, setError] = useState<ProjectError | null>(null);
  const [pending, startPending] = useTransition();
  const runningHere = running?.projectId === projectId;
  const myRunning = runningHere
    ? sessions.find((session) => session.id === running.sessionId)
    : undefined;
  const runningMs = (session: WorkSession) =>
    now === null ? 0 : now - session.startedAt.getTime();
  const total =
    totalMs +
    sessions
      .filter((session) => session.endedAt === null)
      .reduce((sum, session) => sum + Math.max(runningMs(session), 0), 0);

  function toggle() {
    startPending(async () => {
      setError(null);
      const { error } = runningHere
        ? await stopTimerAction()
        : await startTimerAction({ projectId });
      setError(error);
    });
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border px-4 py-3"
    >
      <h2 id={headingId} className="text-lg font-semibold tracking-tight">
        {t("title")}
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-lg font-medium tabular-nums">
            {sessions.length > 0
              ? t("total", hoursAndMinutes(total))
              : t("noTime")}
          </p>
          {myRunning && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden
                className="size-2 animate-pulse rounded-full bg-green-600"
              />
              {t("running")}
              {now !== null && (
                <span className="font-mono tabular-nums">
                  {clock(runningMs(myRunning))}
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={runningHere ? "destructive" : "default"}
            disabled={pending}
            onClick={toggle}
          >
            {runningHere ? <Square aria-hidden /> : <Play aria-hidden />}
            {pending
              ? t(runningHere ? "stopping" : "starting")
              : t(runningHere ? "stop" : "start")}
          </Button>
          <SessionDialog target={{ add: projectId }} label={t("addTime")} />
        </div>
      </div>
      {running && !runningHere && (
        <p className="text-sm text-muted-foreground">
          {t("runningElsewhere", { name: running.projectName })}
        </p>
      )}
      <ProjectFormError code={error} />
      <p className="text-sm text-muted-foreground">{t("hint")}</p>
      {sessions.length > 0 && (
        <SessionList sessions={sessions} runningMs={runningMs} />
      )}
    </section>
  );
}

/** The project's sessions, each with its edit button. */
function SessionList({
  sessions,
  runningMs,
}: {
  sessions: WorkSession[];
  runningMs: (session: WorkSession) => number;
}) {
  const t = useTranslations("Projects.timer");
  const format = useFormatter();
  const headingId = useId();
  // Times show in the device's time zone, so only once it is known.
  const timeZone = useTimeZone();
  if (timeZone === null) return null;
  const date = (instant: Date) =>
    format.dateTime(instant, { dateStyle: "medium", timeZone });
  const time = (instant: Date) =>
    format.dateTime(instant, { timeStyle: "short", timeZone });

  return (
    <div className="flex flex-col gap-2">
      <h3 id={headingId} className="font-medium">
        {t("sessions")}
      </h3>
      <ul
        aria-labelledby={headingId}
        className="flex flex-col divide-y rounded-lg border"
      >
        {sessions.map((session) => {
          const { startedAt, endedAt } = session;
          const label = endedAt
            ? t("session", {
                date: date(startedAt),
                start: time(startedAt),
                end: time(endedAt),
              })
            : t("sessionRunning", {
                date: date(startedAt),
                start: time(startedAt),
              });
          return (
            <li
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <span className="text-sm">{label}</span>
              <span className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground tabular-nums">
                  {endedAt
                    ? t(
                        "total",
                        hoursAndMinutes(
                          endedAt.getTime() - startedAt.getTime(),
                        ),
                      )
                    : clock(runningMs(session))}
                </span>
                <SessionDialog
                  target={{ edit: session }}
                  label={t("edit")}
                  ariaLabel={t("editSession", { session: label })}
                />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** What the dialog adds to (`add`, a project's id) or edits (`edit`). */
type SessionTarget = { add: string } | { edit: WorkSession };

/**
 * A button opening a form that adds a work session to a project, or edits
 * or deletes one. It closes once saved, and stays open when refused, each
 * refused time marked.
 */
function SessionDialog({
  target,
  label,
  ariaLabel,
}: {
  target: SessionTarget;
  label: string;
  ariaLabel?: string;
}) {
  const t = useTranslations("Projects.timer");
  const [open, setOpen] = useState(false);
  // Remounting the form on every opening starts it afresh (the time now).
  const [opened, setOpened] = useState(0);
  const editing = "edit" in target;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpened((count) => count + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant={editing ? "ghost" : "outline"}
            size={editing ? "sm" : "default"}
            aria-label={ariaLabel}
          />
        }
      >
        {label}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(editing ? "editTitle" : "addTitle")}</DialogTitle>
          <DialogDescription>
            {t(editing ? "editIntro" : "addIntro")}
          </DialogDescription>
        </DialogHeader>
        <SessionForm
          key={opened}
          target={target}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function SessionForm({
  target,
  onDone,
}: {
  target: SessionTarget;
  onDone: () => void;
}) {
  const t = useTranslations("Projects.timer");
  const tError = useTranslations("Projects.errors");
  const editing = "edit" in target ? target.edit : undefined;
  const stillRunning = editing?.endedAt === null;
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await (
        editing ? updateWorkSessionAction : addWorkSessionAction
      )(previous, form);
      if (!next.error && !next.fieldErrors) onDone();
      return next;
    },
    initialState,
  );
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(state.fieldErrors, tError);
  const ids = { startedAt: useId(), endedAt: useId(), endedHint: useId() };
  // A session added by hand starts as the hour up to now.
  const [defaults] = useState(() => {
    if (editing) {
      return {
        startedAt: localInputValue(editing.startedAt),
        endedAt: editing.endedAt ? localInputValue(editing.endedAt) : "",
      };
    }
    const end = new Date();
    return {
      startedAt: localInputValue(new Date(end.getTime() - 3_600_000)),
      endedAt: localInputValue(end),
    };
  });

  return (
    <>
      <form
        ref={formRef}
        // Sent from onSubmit, not `action`: a form action resets the form,
        // which would clear what was typed when the save is refused.
        onSubmit={(event) => {
          event.preventDefault();
          const typed = new FormData(event.currentTarget);
          const form = new FormData();
          if (editing) form.set("id", editing.id);
          if ("add" in target) form.set("projectId", target.add);
          form.set(
            "startedAt",
            typedInstant(String(typed.get("startedAt")), editing?.startedAt),
          );
          form.set(
            "endedAt",
            typedInstant(String(typed.get("endedAt")), editing?.endedAt),
          );
          startTransition(() => action(form));
        }}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.startedAt}>{t("startedAt")}</Label>
          <CheckedInput
            id={ids.startedAt}
            name="startedAt"
            type="datetime-local"
            required
            defaultValue={defaults.startedAt}
            error={errors.startedAt}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.endedAt}>{t("endedAt")}</Label>
          <CheckedInput
            id={ids.endedAt}
            name="endedAt"
            type="datetime-local"
            required={!stillRunning}
            defaultValue={defaults.endedAt}
            aria-describedby={stillRunning ? ids.endedHint : undefined}
            error={errors.endedAt}
          />
          {stillRunning && (
            <p id={ids.endedHint} className="text-sm text-muted-foreground">
              {t("endedAtRunning")}
            </p>
          )}
        </div>

        <ProjectFormError code={state.error} />

        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
          <DialogClose render={<Button type="button" variant="outline" />}>
            {t("cancel")}
          </DialogClose>
        </div>
      </form>
      {editing && <DeleteSession id={editing.id} onDeleted={onDone} />}
    </>
  );
}

/** Deletes the session, after asking: below its edit form. */
function DeleteSession({
  id,
  onDeleted,
}: {
  id: string;
  onDeleted: () => void;
}) {
  const t = useTranslations("Projects.timer");
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await deleteWorkSessionAction(previous, form);
      if (!next.error) onDeleted();
      return next;
    },
    initialState,
  );
  return (
    <form action={action} className="flex flex-col gap-2 border-t pt-4">
      <input type="hidden" name="id" value={id} />
      <div>
        <Button
          type="submit"
          variant="destructive"
          disabled={pending}
          onClick={(event) => {
            if (!window.confirm(t("confirmDelete"))) event.preventDefault();
          }}
        >
          {t("delete")}
        </Button>
      </div>
      <ProjectFormError code={state.error} />
    </form>
  );
}
