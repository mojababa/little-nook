"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState } from "react";

import {
  moveProjectAction,
  type MoveState,
} from "@/app/[locale]/(app)/projects/actions";
import { MoveConfirmation } from "@/components/projects/move-confirmation";
import { ProjectFormError } from "@/components/projects/project-form-error";
import { Button } from "@/components/ui/button";

const initialState: MoveState = { error: null };

/**
 * Sells one of an offer's finished pieces, `piece` (the one in stock
 * longest), as dragging it to Sold on the board does: the price, date
 * and buyer are asked in a dialog first.
 */
export function OfferSellButton({
  piece,
}: {
  piece: { id: string; name: string };
}) {
  const t = useTranslations("Offers.offer");
  const [state, action, pending] = useActionState(
    moveProjectAction,
    initialState,
  );

  return (
    <div className="flex flex-col gap-2">
      <form action={action} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="id" value={piece.id} />
        <input type="hidden" name="to" value="sold" />
        <Button type="submit" disabled={pending}>
          {t("sell")}
        </Button>
        <span className="text-sm text-muted-foreground">
          {t("sellHint", { name: piece.name })}
        </span>
      </form>
      {!state.confirm && <ProjectFormError code={state.error} />}
      <MoveConfirmation
        state={state}
        name={piece.name}
        pending={pending}
        confirm={(form) => startTransition(() => action(form))}
      />
    </div>
  );
}
