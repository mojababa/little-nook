"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  patternLifecycleAction,
  type FormState,
} from "@/app/[locale]/(app)/patterns/actions";
import { Button } from "@/components/ui/button";

import { PatternFormError } from "./pattern-form-error";

const initialState: FormState = { error: null };

/**
 * Archive or restore, and delete, for a pattern. Deleting asks first; when
 * a project or offer uses the pattern, the refusal says to archive it.
 */
export function PatternLifecycleButtons({
  id,
  archived,
}: {
  id: string;
  archived: boolean;
}) {
  const t = useTranslations("Patterns.lifecycle");
  const [state, formAction, pending] = useActionState(
    patternLifecycleAction,
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="intent"
          value={archived ? "restore" : "archive"}
          variant="outline"
          disabled={pending}
        >
          {archived ? t("restore") : t("archive")}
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
      <PatternFormError code={state.error} />
    </form>
  );
}
