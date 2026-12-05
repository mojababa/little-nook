"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";

import {
  moveProjectAction,
  projectAction,
  type FormState,
} from "@/app/[locale]/(app)/projects/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { canMove, projectStatuses, type ProjectStatus } from "@/lib/projects";

import { ProjectFormError } from "./project-form-error";
import { ShortfallWarning } from "./shortfall-warning";

const initialState: FormState = { error: null };

/**
 * Moves the project to another column, as dragging its card on the board
 * does: for when dragging isn't handy. Lists only the columns it can move
 * to.
 */
export function ProjectMove({
  id,
  status,
}: {
  id: string;
  status: ProjectStatus;
}) {
  const t = useTranslations("Projects");
  const [state, action, pending] = useActionState(
    moveProjectAction,
    initialState,
  );
  const selectId = useId();
  const targets = projectStatuses.filter(
    (to) => to === status || canMove(status, to),
  );

  return (
    <form
      // Keyed by status: the select starts afresh on the new column.
      key={status}
      action={action}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <Label htmlFor={selectId}>{t("project.status")}</Label>
      <div className="flex flex-wrap gap-2">
        <NativeSelect
          id={selectId}
          name="to"
          defaultValue={status}
          disabled={targets.length < 2}
          className="[&_select]:h-9"
        >
          {targets.map((to) => (
            <NativeSelectOption key={to} value={to}>
              {t(`statuses.${to}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button
          type="submit"
          variant="outline"
          disabled={pending || targets.length < 2}
        >
          {pending ? t("moving") : t("project.move")}
        </Button>
      </div>
      <ProjectFormError code={state.error} />
      <ShortfallWarning shortfalls={state.shortfalls} />
    </form>
  );
}

/** Duplicate and delete, for a project. Deleting asks first. */
export function ProjectLifecycleButtons({ id }: { id: string }) {
  const t = useTranslations("Projects.project");
  const [state, action, pending] = useActionState(projectAction, initialState);

  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="intent"
          value="duplicate"
          variant="outline"
          disabled={pending}
        >
          {t("duplicate")}
        </Button>
        <Button
          type="submit"
          name="intent"
          value="delete"
          variant="destructive"
          disabled={pending}
          onClick={(event) => {
            if (!window.confirm(t("confirmDelete"))) event.preventDefault();
          }}
        >
          {t("delete")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("duplicateHint")}</p>
      <ProjectFormError code={state.error} />
    </form>
  );
}
