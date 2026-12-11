"use client";

import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import {
  createPatternAction,
  updatePatternAction,
  type FormState,
} from "@/app/[locale]/(app)/patterns/actions";
import type { PatternError } from "@/app/[locale]/(app)/patterns/errors";
import { useSentValues } from "@/components/app/use-sent-values";
import { CheckedInput, LabeledInput } from "@/components/forms/inputs";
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
import { editableNumber } from "@/lib/money";
import { hoursDigits, patternDifficulties } from "@/lib/patterns";
import type { Pattern } from "@/server/patterns/patterns";

import { PatternFormError } from "./pattern-form-error";

const initialState: FormState = { error: null };

type LinkRow = {
  key: string;
  url: string;
  label: string;
  /** Why the server refused its address, if it did. */
  error?: PatternError;
};

let nextKey = 0;
const newRow = (): LinkRow => ({ key: `new-${nextKey++}`, url: "", label: "" });

/**
 * A pattern's details, overview and links. Links are sent as parallel
 * `linkUrl` and `linkLabel` lists in display order; a refused address is
 * keyed by its row (`linkUrl.<row>`), and its refusal stays with the row as
 * rows move.
 */
export function PatternForm({ pattern }: { pattern?: Pattern }) {
  const t = useTranslations("Patterns");
  const tError = useTranslations("Patterns.errors");
  const tMarker = useTranslations("Forms.markers");
  const locale = useLocale();
  const [state, action, pending] = useActionState(
    pattern ? updatePatternAction : createPatternAction,
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = state.fieldErrors ?? {};
  const messages = inputMessages(errors, tError);
  const [rows, setRows] = useState<LinkRow[]>(() => {
    if (sent.refused) {
      const labels = sent.all("linkLabel");
      return sent.all("linkUrl").map((url, index) => ({
        ...newRow(),
        url,
        label: labels[index] ?? "",
        error: errors[`linkUrl.${index}`],
      }));
    }
    return pattern?.links.length
      ? pattern.links.map((link) => ({ key: link.id, ...link }))
      : [newRow()];
  });
  // Controlled, like the link rows. Both start from what was sent when the
  // save was refused.
  const [details, setDetails] = useState(() => ({
    name: sent.value("name") ?? pattern?.name ?? "",
    difficulty: sent.value("difficulty") ?? pattern?.difficulty ?? "",
    estimatedHours:
      sent.value("estimatedHours") ??
      (pattern?.estimatedHours == null
        ? ""
        : editableNumber(pattern.estimatedHours, locale, {
            max: hoursDigits,
          })),
    overview: sent.value("overview") ?? pattern?.overview ?? "",
  }));
  const change =
    (name: keyof typeof details) => (event: { target: { value: string } }) =>
      setDetails({ ...details, [name]: event.target.value });
  // The form is keyed by refusal, but its rows stay as they were sent:
  // each refusal marks them again, row by row.
  const [refusal, setRefusal] = useState(state);
  if (refusal !== state) {
    setRefusal(state);
    setRows(
      rows.map((row, index) => ({
        ...row,
        error: errors[`linkUrl.${index}`],
      })),
    );
  }
  const difficultyId = useId();
  const overviewId = useId();

  function update(index: number, change: Partial<LinkRow>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }
  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setRows(next);
  }

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-6"
    >
      {pattern && <input type="hidden" name="id" value={pattern.id} />}
      <LabeledInput
        label={t("pattern.name")}
        name="name"
        placeholder={t("pattern.namePlaceholder")}
        value={details.name}
        onChange={change("name")}
        error={messages.name}
        required
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={difficultyId}>{t("pattern.difficulty")}</Label>
          <NativeSelect
            id={difficultyId}
            name="difficulty"
            value={details.difficulty}
            onChange={change("difficulty")}
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">
              {t("pattern.noDifficulty")}
            </NativeSelectOption>
            {patternDifficulties.map((difficulty) => (
              <NativeSelectOption key={difficulty} value={difficulty}>
                {t(`difficulties.${difficulty}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <LabeledInput
          label={t("pattern.estimatedHours")}
          hint={t("pattern.estimatedHoursHint")}
          name="estimatedHours"
          number={{ marker: tMarker("hours"), example: 6.5 }}
          value={details.estimatedHours}
          onChange={change("estimatedHours")}
          error={messages.estimatedHours}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={overviewId}>{t("pattern.overview")}</Label>
        <Textarea
          id={overviewId}
          name="overview"
          rows={8}
          value={details.overview}
          onChange={change("overview")}
          placeholder={t("pattern.overviewHint")}
          className="min-h-32"
        />
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t("pattern.links")}</legend>
        <p className="text-xs text-muted-foreground">
          {t("pattern.linksHint")}
        </p>
        <ul className="flex flex-col gap-3">
          {rows.map((row, index) => (
            <li key={row.key} className="flex flex-wrap items-start gap-2">
              <CheckedInput
                name="linkUrl"
                type="text"
                inputMode="url"
                autoComplete="url"
                aria-label={t("pattern.linkUrl")}
                placeholder={t("pattern.linkUrl")}
                value={row.url}
                onChange={(event) => update(index, { url: event.target.value })}
                error={row.error && tError(row.error)}
                className="min-w-56 flex-[2]"
              />
              <CheckedInput
                name="linkLabel"
                aria-label={t("pattern.linkLabel")}
                placeholder={t("pattern.linkLabel")}
                value={row.label}
                onChange={(event) =>
                  update(index, { label: event.target.value })
                }
                className="min-w-40 flex-1"
              />
              <div className="flex">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("pattern.moveUp")}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("pattern.moveDown")}
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("pattern.removeLink")}
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                >
                  <X aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setRows([...rows, newRow()])}
          >
            <Plus aria-hidden />
            {t("pattern.addLink")}
          </Button>
        </div>
      </fieldset>
      <PatternFormError code={state.error} />
      <div>
        <Button type="submit" size="lg" className="h-10" disabled={pending}>
          {pattern
            ? pending
              ? t("pattern.saving")
              : t("pattern.save")
            : pending
              ? t("pattern.creating")
              : t("pattern.create")}
        </Button>
      </div>
    </form>
  );
}
