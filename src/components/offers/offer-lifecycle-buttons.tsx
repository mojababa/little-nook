"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  offerLifecycleAction,
  type FormState,
} from "@/app/[locale]/(app)/offers/actions";
import { Button } from "@/components/ui/button";

import { OfferFormError } from "./offer-form-error";

const initialState: FormState = { error: null };

/**
 * Archive or restore, and delete, for an offer. Deleting asks first; when
 * a project is linked to the offer, the refusal says to archive it.
 */
export function OfferLifecycleButtons({
  id,
  archived,
}: {
  id: string;
  archived: boolean;
}) {
  const t = useTranslations("Offers.lifecycle");
  const [state, formAction, pending] = useActionState(
    offerLifecycleAction,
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
      <OfferFormError code={state.error} />
    </form>
  );
}
