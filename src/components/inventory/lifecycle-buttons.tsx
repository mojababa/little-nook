"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import type { FormState } from "@/app/[locale]/(app)/inventory/actions";
import { Button } from "@/components/ui/button";

import { InventoryFormError } from "./form-status";

const initialState: FormState = { error: null };

/**
 * Archive or restore, and delete, for a category, item or variant. Deleting
 * asks first; when history uses the record, the refusal says to archive it.
 */
export function LifecycleButtons({
  id,
  archived,
  action,
  confirmDelete,
  size = "default",
}: {
  id: string;
  archived: boolean;
  /** One of the `…LifecycleAction`s, taking `id` and `intent`. */
  action: (state: FormState, form: FormData) => Promise<FormState>;
  confirmDelete: string;
  size?: "default" | "sm";
}) {
  const t = useTranslations("Inventory.lifecycle");
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="intent"
          value={archived ? "restore" : "archive"}
          variant="outline"
          size={size}
          disabled={pending}
        >
          {archived ? t("restore") : t("archive")}
        </Button>
        <Button
          type="submit"
          name="intent"
          value="delete"
          variant="destructive"
          size={size}
          disabled={pending}
          onClick={(event) => {
            if (!window.confirm(confirmDelete)) event.preventDefault();
          }}
        >
          {t("delete")}
        </Button>
      </div>
      <InventoryFormError code={state.error} />
    </form>
  );
}
