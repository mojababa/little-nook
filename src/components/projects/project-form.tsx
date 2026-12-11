"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import {
  createProjectAction,
  updateProjectAction,
  type FormState,
} from "@/app/[locale]/(app)/projects/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import { LabeledInput, moneyHints } from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { minorUnitDigits, type Currency } from "@/lib/currencies";
import { editableNumber, fromMinorUnits } from "@/lib/money";
import type { OfferChoice } from "@/server/offers/offers";
import type { Project } from "@/server/projects/projects";

import { ProjectFormError } from "./project-form-error";

const initialState: FormState = { error: null };

/**
 * A project's name, client details and notes: to start one, freeform or
 * from one of `patterns`, and a piece of one of `offers` or none, or to
 * edit `project`'s.
 */
export function ProjectForm({
  project,
  patterns = [],
  patternId = "",
  offers = [],
  offerId = "",
  currency,
}: {
  project?: Project;
  /** The patterns a new project can start from. */
  patterns?: { id: string; name: string }[];
  /** The pattern picked to start with. */
  patternId?: string;
  /** The offers a new project can be a piece of. */
  offers?: OfferChoice[];
  /** The offer picked to start with. */
  offerId?: string;
  currency: Currency;
}) {
  const t = useTranslations("Projects.project");
  const tError = useTranslations("Projects.errors");
  const locale = useLocale();
  const [state, action, pending] = useActionState(
    project ? updateProjectAction : createProjectAction,
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(state.fieldErrors, tError);
  // Controlled: picking an offer picks its pattern, and the name's hint
  // follows both. Refused, it starts from what was sent.
  const [details, setDetails] = useState(() => ({
    patternId:
      sent.value("patternId") ??
      (patterns.some((pattern) => pattern.id === patternId) ? patternId : ""),
    offerId:
      sent.value("offerId") ??
      (offers.some((offer) => offer.id === offerId) ? offerId : ""),
    name: sent.value("name") ?? project?.name ?? "",
    clientName: sent.value("clientName") ?? project?.clientName ?? "",
    dueDate: sent.value("dueDate") ?? project?.dueDate ?? "",
    agreedPrice:
      sent.value("agreedPrice") ??
      (project?.agreedPrice == null
        ? ""
        : editableNumber(
            fromMinorUnits(project.agreedPrice, currency),
            locale,
            {
              max: minorUnitDigits(currency),
            },
          )),
    notes: sent.value("notes") ?? project?.notes ?? "",
  }));
  const change =
    (name: keyof typeof details) => (event: { target: { value: string } }) =>
      setDetails({ ...details, [name]: event.target.value });
  const ids = { pattern: useId(), offer: useId(), notes: useId() };
  const fromPattern = !project && details.patternId !== "";
  const forOffer = !project && details.offerId !== "";

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-6"
    >
      {project && <input type="hidden" name="id" value={project.id} />}
      {!project && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.pattern}>{t("pattern")}</Label>
          <NativeSelect
            id={ids.pattern}
            name="patternId"
            value={details.patternId}
            onChange={change("patternId")}
            disabled={!patterns.length}
            className="w-full [&_select]:h-10"
            aria-describedby={`${ids.pattern}-hint`}
          >
            <NativeSelectOption value="">{t("freeform")}</NativeSelectOption>
            {patterns.map((pattern) => (
              <NativeSelectOption key={pattern.id} value={pattern.id}>
                {pattern.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <p
            id={`${ids.pattern}-hint`}
            className="text-xs text-muted-foreground"
          >
            {patterns.length ? t("patternHint") : t("noPatterns")}
          </p>
        </div>
      )}
      {!project && offers.length > 0 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.offer}>{t("offer")}</Label>
          <NativeSelect
            id={ids.offer}
            name="offerId"
            value={details.offerId}
            onChange={(event) => {
              // Picking an offer picks the pattern it is made from, too.
              const offerId = event.target.value;
              const madeFrom = offers.find(({ id }) => id === offerId);
              setDetails({
                ...details,
                offerId,
                patternId: patterns.some(({ id }) => id === madeFrom?.patternId)
                  ? madeFrom!.patternId!
                  : details.patternId,
              });
            }}
            className="w-full [&_select]:h-10"
            aria-describedby={`${ids.offer}-hint`}
          >
            <NativeSelectOption value="">{t("noOffer")}</NativeSelectOption>
            {offers.map((offer) => (
              <NativeSelectOption key={offer.id} value={offer.id}>
                {offer.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <p id={`${ids.offer}-hint`} className="text-xs text-muted-foreground">
            {t("offerHint")}
          </p>
        </div>
      )}
      <LabeledInput
        label={t("name")}
        hint={
          forOffer
            ? t("nameFromOffer")
            : fromPattern
              ? t("nameFromPattern")
              : undefined
        }
        name="name"
        placeholder={t("namePlaceholder")}
        value={details.name}
        onChange={change("name")}
        error={errors.name}
        required={!fromPattern && !forOffer}
      />
      <fieldset className="flex flex-col gap-4">
        <legend className="text-sm font-medium">{t("commission")}</legend>
        <p className="-mt-2 text-xs text-muted-foreground">
          {t("commissionHint")}
        </p>
        <LabeledInput
          label={t("clientName")}
          name="clientName"
          placeholder={t("clientNamePlaceholder")}
          value={details.clientName}
          onChange={change("clientName")}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <LabeledInput
            label={t("dueDate")}
            name="dueDate"
            type="date"
            value={details.dueDate}
            onChange={change("dueDate")}
            error={errors.dueDate}
          />
          <LabeledInput
            label={t("agreedPrice", { currency })}
            name="agreedPrice"
            number={moneyHints(currency)}
            value={details.agreedPrice}
            onChange={change("agreedPrice")}
            error={errors.agreedPrice}
          />
        </div>
      </fieldset>
      <div className="flex flex-col gap-2">
        <Label htmlFor={ids.notes}>{t("notes")}</Label>
        <Textarea
          id={ids.notes}
          name="notes"
          rows={5}
          value={details.notes}
          onChange={change("notes")}
          placeholder={t("notesPlaceholder")}
        />
      </div>
      <ProjectFormError code={state.error} />
      <div>
        <Button type="submit" size="lg" className="h-10" disabled={pending}>
          {project
            ? pending
              ? t("saving")
              : t("save")
            : pending
              ? t("creating")
              : t("create")}
        </Button>
      </div>
    </form>
  );
}
