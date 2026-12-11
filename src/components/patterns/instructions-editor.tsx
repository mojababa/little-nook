"use client";

import { ArrowDown, ArrowUp, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import {
  addPartAction,
  addRowAction,
  arrangeInstructionsAction,
  updatePartAction,
  updateRowAction,
  type FormState,
} from "@/app/[locale]/(app)/patterns/actions";
import { useSentValues } from "@/components/app/use-sent-values";
import {
  LabeledInput,
  NumberInput,
  type NumberHints,
} from "@/components/forms/inputs";
import {
  inputMessages,
  useFocusOnRefusedInput,
} from "@/components/forms/refused-inputs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseCrochetRow } from "@/lib/notation/crochet";
import { insertNotation, type Insertion } from "@/lib/notation/insert";
import type { Terminology } from "@/lib/notation/terminology";
import type { PatternPart, PatternRow } from "@/server/patterns/instructions";

import { PartHeading, RowText } from "./instructions-view";
import { ArrangeButton } from "./arrange-button";
import { IconButton } from "./icon-button";
import { PatternFormError } from "./pattern-form-error";
import { countMismatch, CountMismatchWarning, RowPreview } from "./row-preview";
import { StitchBar } from "./stitch-bar";

const initialState: FormState = { error: null };

/** A count of parts or stitches: a whole number. */
const countHints: NumberHints = {
  example: 3,
  exampleDigits: 0,
  inputMode: "numeric",
};

type Arrange = (form: FormData) => void;

/** The whole number typed in `input`, or null when it isn't one. */
function typedCount(input: string): number | null {
  return /^\d+$/.test(input.trim()) ? Number(input) : null;
}

/**
 * Edits a pattern's written instructions on the spot: parts with their
 * rows, each saved as it changes. A row's actions show once it is tapped,
 * so long parts stay readable on a phone. Rows are read in the user's
 * stitch `terminology`.
 */
export function InstructionsEditor({
  patternId,
  parts,
  terminology,
}: {
  patternId: string;
  parts: PatternPart[];
  terminology: Terminology;
}) {
  const t = useTranslations("Patterns.instructions");
  // Moves, copies and deletions share one action: one runs at a time.
  const [state, arrange, arranging] = useActionState(
    arrangeInstructionsAction,
    initialState,
  );
  const addPartId = useId();

  return (
    <div className="flex flex-col gap-6">
      <PatternFormError code={state.error} />
      {parts.length === 0 && (
        <p className="text-muted-foreground">{t("noParts")}</p>
      )}
      {parts.map((part, index) => (
        <PartEditor
          key={part.id}
          part={part}
          place={index + 1}
          last={index === parts.length - 1}
          arrange={arrange}
          arranging={arranging}
          terminology={terminology}
        />
      ))}
      <section
        aria-labelledby={addPartId}
        className="flex flex-col gap-3 rounded-lg border border-dashed p-3 sm:p-4"
      >
        <h2 id={addPartId} className="font-semibold">
          {t("addPart")}
        </h2>
        <PartForm target={{ patternId }} />
      </section>
    </div>
  );
}

function PartEditor({
  part,
  place,
  last,
  arrange,
  arranging,
  terminology,
}: {
  part: PatternPart;
  /** Among the pattern's parts, from 1. */
  place: number;
  last: boolean;
  arrange: Arrange;
  arranging: boolean;
  terminology: Terminology;
}) {
  const t = useTranslations("Patterns.instructions");
  const [editing, setEditing] = useState(false);
  const [selectedRow, setSelectedRow] = useState<string>();
  const [editingRow, setEditingRow] = useState<string>();
  const [addingRows, setAddingRows] = useState(part.rows.length === 0);
  const target = { of: "part", id: part.id } as const;

  return (
    <section
      aria-label={part.name}
      className="flex flex-col gap-3 rounded-lg border p-3 sm:p-4"
    >
      {editing ? (
        <PartForm
          target={{ part }}
          onDone={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PartHeading part={part} as="h2" />
          <div
            role="group"
            aria-label={t("partActions", { name: part.name })}
            className="flex flex-wrap"
          >
            <IconButton
              icon={Pencil}
              label={t("editPart")}
              onClick={() => setEditing(true)}
            />
            <ArrangeButton
              arrange={arrange}
              fields={target}
              intent="move"
              to={place - 1}
              icon={ArrowUp}
              label={t("moveUp")}
              disabled={arranging || place === 1}
            />
            <ArrangeButton
              arrange={arrange}
              fields={target}
              intent="move"
              to={place + 1}
              icon={ArrowDown}
              label={t("moveDown")}
              disabled={arranging || last}
            />
            <ArrangeButton
              arrange={arrange}
              fields={target}
              intent="duplicate"
              icon={Copy}
              label={t("duplicate")}
              disabled={arranging}
            />
            <ArrangeButton
              arrange={arrange}
              fields={target}
              intent="delete"
              icon={Trash2}
              label={t("delete")}
              disabled={arranging}
              confirm={
                part.rows.length > 0
                  ? t("confirmDeletePart", { name: part.name })
                  : undefined
              }
            />
          </div>
        </div>
      )}
      {part.rows.length > 0 && (
        <ol className="flex flex-col">
          {part.rows.map((row) =>
            editingRow === row.id ? (
              <li key={row.id} className="py-2">
                <RowForm
                  target={{ row }}
                  terminology={terminology}
                  onDone={() => setEditingRow(undefined)}
                  onCancel={() => setEditingRow(undefined)}
                />
              </li>
            ) : (
              <RowItem
                key={row.id}
                row={row}
                last={row.number === part.rows.length}
                selected={selectedRow === row.id}
                onSelect={() =>
                  setSelectedRow(selectedRow === row.id ? undefined : row.id)
                }
                onEdit={() => setEditingRow(row.id)}
                arrange={arrange}
                arranging={arranging}
                terminology={terminology}
              />
            ),
          )}
        </ol>
      )}
      {/* A part without rows always offers to add the first. */}
      {addingRows || part.rows.length === 0 ? (
        <div className="flex flex-col gap-2 border-t pt-3">
          {part.rows.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("noRows")}</p>
          )}
          <RowForm
            target={{ partId: part.id }}
            terminology={terminology}
            // Stays open for the next row, also once the part has its first.
            onDone={() => setAddingRows(true)}
            onCancel={part.rows.length ? () => setAddingRows(false) : undefined}
          />
        </div>
      ) : (
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setAddingRows(true)}
          >
            <Plus aria-hidden />
            {t("addRow")}
          </Button>
        </div>
      )}
    </section>
  );
}

function RowItem({
  row,
  last,
  selected,
  onSelect,
  onEdit,
  arrange,
  arranging,
  terminology,
}: {
  row: PatternRow;
  last: boolean;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  arrange: Arrange;
  arranging: boolean;
  terminology: Terminology;
}) {
  const t = useTranslations("Patterns.instructions");
  const target = { of: "row", id: row.id } as const;
  const actionsId = useId();
  const mismatch = countMismatch(
    parseCrochetRow(row.instruction, terminology),
    row.stitchCount,
  );

  return (
    <li className="flex flex-col border-b last:border-b-0">
      <button
        type="button"
        aria-expanded={selected}
        aria-controls={actionsId}
        onClick={onSelect}
        className="-mx-2 flex gap-3 rounded-md px-2 py-2 text-left hover:bg-muted aria-expanded:bg-muted"
      >
        <RowText row={row} />
      </button>
      {mismatch && (
        <CountMismatchWarning mismatch={mismatch} className="pb-2 pl-9" />
      )}
      {selected && (
        <div
          id={actionsId}
          role="group"
          aria-label={t("rowActions", { number: row.number })}
          className="flex flex-wrap gap-1 pb-2 pl-9"
        >
          <Button type="button" variant="outline" size="sm" onClick={onEdit}>
            <Pencil aria-hidden />
            {t("editRow")}
          </Button>
          <ArrangeButton
            arrange={arrange}
            fields={target}
            small
            intent="move"
            to={row.number - 1}
            icon={ArrowUp}
            label={t("moveUp")}
            disabled={arranging || row.number === 1}
          />
          <ArrangeButton
            arrange={arrange}
            fields={target}
            small
            intent="move"
            to={row.number + 1}
            icon={ArrowDown}
            label={t("moveDown")}
            disabled={arranging || last}
          />
          <ArrangeButton
            arrange={arrange}
            fields={target}
            small
            intent="duplicate"
            icon={Copy}
            label={t("duplicate")}
            disabled={arranging}
            labelled
          />
          <ArrangeButton
            arrange={arrange}
            fields={target}
            small
            intent="delete"
            icon={Trash2}
            label={t("delete")}
            disabled={arranging}
            labelled
          />
        </div>
      )}
    </li>
  );
}

/**
 * Adds a part to the pattern (`patternId`), or edits one (`part`). Kept
 * controlled, so what was typed stays when the save is refused: the form
 * then renders afresh on it (see `useSentValues`).
 */
function PartForm({
  target,
  onDone,
  onCancel,
}: {
  target: { patternId: string } | { part: PatternPart };
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("Patterns.instructions");
  const tError = useTranslations("Patterns.errors");
  const adding = "patternId" in target;
  const blank = { name: "", repeatCount: "" };
  const [draft, setDraft] = useState(() =>
    adding
      ? blank
      : {
          name: target.part.name,
          repeatCount:
            target.part.repeatCount > 1 ? String(target.part.repeatCount) : "",
        },
  );
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await (adding ? addPartAction : updatePartAction)(
        previous,
        form,
      );
      if (!next.error && !next.fieldErrors) {
        if (adding) setDraft(blank);
        onDone?.();
      }
      return next;
    },
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(state.fieldErrors, tError);

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-3"
    >
      {adding ? (
        <input type="hidden" name="patternId" value={target.patternId} />
      ) : (
        <input type="hidden" name="id" value={target.part.id} />
      )}
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <LabeledInput
          label={t("partName")}
          name="name"
          placeholder={t("partNamePlaceholder")}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          error={errors.name}
          required
        />
        <LabeledInput
          label={t("repeatCount")}
          hint={t("repeatCountHint")}
          name="repeatCount"
          number={countHints}
          value={draft.repeatCount}
          onChange={(event) =>
            setDraft({ ...draft, repeatCount: event.target.value })
          }
          error={errors.repeatCount}
        />
      </div>
      <PatternFormError code={state.error} />
      <FormButtons
        pending={pending}
        label={adding ? t("addPart") : t("save")}
        pendingLabel={adding ? t("addingPart") : t("saving")}
        onCancel={onCancel}
      />
    </form>
  );
}

/**
 * Adds a row at the end of a part (`partId`), or edits one (`row`). After
 * adding, it clears and stays open for the next row. Kept controlled, like
 * the part form.
 */
function RowForm({
  target,
  terminology,
  onDone,
  onCancel,
}: {
  target: { partId: string } | { row: PatternRow };
  terminology: Terminology;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("Patterns.instructions");
  const tError = useTranslations("Patterns.errors");
  const adding = "partId" in target;
  const blank = { instruction: "", stitchCount: "", note: "" };
  const [draft, setDraft] = useState(() =>
    adding
      ? blank
      : {
          instruction: target.row.instruction,
          stitchCount: target.row.stitchCount?.toString() ?? "",
          note: target.row.note,
        },
  );
  const instructionRef = useRef<HTMLTextAreaElement>(null);
  const [state, action, pending] = useActionState(
    async (previous: FormState, form: FormData) => {
      const next = await (adding ? addRowAction : updateRowAction)(
        previous,
        form,
      );
      if (!next.error && !next.fieldErrors) {
        if (adding) {
          setDraft(blank);
          instructionRef.current?.focus();
        }
        onDone?.();
      }
      return next;
    },
    initialState,
  );
  const sent = useSentValues(state);
  const formRef = useFocusOnRefusedInput(state);
  const errors = inputMessages(state.fieldErrors, tError);
  const instructionId = useId();
  const stitchCountId = useId();
  const noteId = useId();
  const mismatchId = useId();
  const parsed = parseCrochetRow(draft.instruction, terminology);
  const mismatch = countMismatch(parsed, typedCount(draft.stitchCount));

  /** Puts what a stitch bar button types at the instruction's cursor. */
  function insert(insertion: Insertion) {
    const field = instructionRef.current;
    if (!field) return;
    const { value, cursor } = insertNotation(field, insertion);
    // Rendered now, so the cursor goes where the new value has it.
    flushSync(() => setDraft((draft) => ({ ...draft, instruction: value })));
    field.focus();
    field.setSelectionRange(cursor, cursor);
  }

  return (
    <form
      key={sent.key}
      ref={formRef}
      action={action}
      className="flex flex-col gap-3"
    >
      {adding ? (
        <input type="hidden" name="partId" value={target.partId} />
      ) : (
        <input type="hidden" name="id" value={target.row.id} />
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={instructionId}>
          {adding ? t("instruction") : t("row", { number: target.row.number })}
        </Label>
        <Textarea
          ref={instructionRef}
          id={instructionId}
          name="instruction"
          rows={1}
          required
          // Refused, the form renders afresh: focus stays here, as Enter
          // sends from here, unless an input is to be fixed.
          autoFocus={!adding || sent.refused}
          aria-invalid={errors.instruction ? true : undefined}
          aria-describedby={
            errors.instruction ? `${instructionId}-error` : undefined
          }
          placeholder={t("instructionPlaceholder")}
          value={draft.instruction}
          onChange={(event) =>
            setDraft({ ...draft, instruction: event.target.value })
          }
          onKeyDown={(event) => {
            // Enter saves, for typing row after row; Shift+Enter breaks a line.
            // While composing (an IME), Enter picks a candidate instead.
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              // Unlike the disabled button, this would send the row twice.
              if (!pending) event.currentTarget.form?.requestSubmit();
            }
          }}
          className="min-h-10"
        />
        {errors.instruction && (
          <p id={`${instructionId}-error`} className="text-xs text-destructive">
            {errors.instruction}
          </p>
        )}
        <StitchBar terminology={terminology} onInsert={insert} />
        <RowPreview row={parsed} terminology={terminology} />
      </div>
      <div className="grid grid-cols-[6rem_1fr] gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor={stitchCountId}>{t("stitchCount")}</Label>
          {/* Its message goes under the row, wider than the input. */}
          <NumberInput
            {...countHints}
            id={stitchCountId}
            name="stitchCount"
            aria-invalid={errors.stitchCount ? true : undefined}
            aria-describedby={[
              errors.stitchCount && `${stitchCountId}-error`,
              `${stitchCountId}-hint`,
              mismatch && mismatchId,
            ]
              .filter(Boolean)
              .join(" ")}
            value={draft.stitchCount}
            onChange={(event) =>
              setDraft({ ...draft, stitchCount: event.target.value })
            }
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={noteId}>{t("note")}</Label>
          <Input
            id={noteId}
            name="note"
            placeholder={t("notePlaceholder")}
            value={draft.note}
            onChange={(event) =>
              setDraft({ ...draft, note: event.target.value })
            }
            className="h-10"
          />
        </div>
        {errors.stitchCount && (
          <p
            id={`${stitchCountId}-error`}
            className="col-span-2 -mt-1 text-xs text-destructive"
          >
            {errors.stitchCount}
          </p>
        )}
        <p
          id={`${stitchCountId}-hint`}
          className="col-span-2 -mt-1 text-xs text-muted-foreground"
        >
          {t("stitchCountHint")}
        </p>
        {mismatch && (
          <CountMismatchWarning
            id={mismatchId}
            mismatch={mismatch}
            className="col-span-2"
          />
        )}
      </div>
      <PatternFormError code={state.error} />
      <FormButtons
        pending={pending}
        label={adding ? t("addRow") : t("save")}
        pendingLabel={adding ? t("addingRow") : t("saving")}
        onCancel={onCancel}
      />
    </form>
  );
}

function FormButtons({
  pending,
  label,
  pendingLabel,
  onCancel,
}: {
  pending: boolean;
  label: string;
  pendingLabel: string;
  onCancel?: () => void;
}) {
  const t = useTranslations("Patterns.instructions");
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" size="lg" className="h-10" disabled={pending}>
        {pending ? pendingLabel : label}
      </Button>
      {onCancel && (
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="h-10"
          onClick={onCancel}
        >
          {t("cancel")}
        </Button>
      )}
    </div>
  );
}
