"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  byFormRow,
  inputsRefusal,
  refusal,
  type Refusable,
} from "@/lib/sent-values";
import type {
  PreparedUpload,
  Upload,
  UploadRequest,
} from "@/server/files/files";
import {
  attachUpload,
  prepareAttachmentUpload,
  removeAttachment,
  setCover,
} from "@/server/patterns/attachments";
import {
  addPart,
  addRow,
  deletePart,
  deleteRow,
  duplicatePart,
  duplicateRow,
  movePart,
  moveRow,
  updatePart,
  updateRow,
} from "@/server/patterns/instructions";
import {
  addMaterialSlot,
  deleteMaterialSlot,
  moveMaterialSlot,
  updateMaterialSlot,
} from "@/server/patterns/materials";
import {
  archivePattern,
  createPattern,
  deletePattern,
  restorePattern,
  updatePattern,
} from "@/server/patterns/patterns";
import type { FieldErrors, Result } from "@/server/result";
import {
  requireStorageContext,
  requireUser,
  requireWorkspaceContext,
} from "@/server/session";

import type { PatternError } from "./errors";

// The patterns' server actions: each checks the session, calls the patterns
// module and reports its refusal, if any, as error codes the form shows
// (messages in `Patterns.errors`): one for the whole form, and, from the
// pattern, material, part and row forms, one for each refused input, keyed
// by the name it is sent under (a link's address by its row,
// `linkUrl.<row>`). Every action is reachable by a direct POST, so nothing
// here trusts the form beyond what the module checks.

export type FormState = Refusable & {
  error: PatternError | null;
  /** Why each refused input was refused, by the name it is sent under. */
  fieldErrors?: FieldErrors<PatternError>;
};

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/**
 * The pattern form as the patterns module takes it. Links are sent as
 * parallel `linkUrl` and `linkLabel` lists in display order; rows left
 * blank are dropped, as the form starts with one. `rows` holds the form's
 * row of each link kept.
 */
async function patternInput(form: FormData) {
  const { locale } = await requireUser();
  const labels = form.getAll("linkLabel").map(String);
  const kept = form
    .getAll("linkUrl")
    .map((url, row) => ({
      row,
      link: { url: String(url), label: labels[row] ?? "" },
    }))
    .filter(({ link }) => link.url.trim() || link.label.trim());
  return {
    input: {
      name: text(form, "name"),
      difficulty: text(form, "difficulty"),
      estimatedHours: text(form, "estimatedHours"),
      overview: text(form, "overview"),
      links: kept.map(({ link }) => link),
      typedIn: locale,
    },
    rows: kept.map(({ row }) => row),
  };
}

/**
 * The pattern form's state once refused: a link's address keyed by the
 * form's row, as the form lists them.
 */
function patternRefusal(
  result: { error?: PatternError; fieldErrors?: FieldErrors<PatternError> },
  rows: number[],
  form: FormData,
): FormState {
  return inputsRefusal(
    { ...result, fieldErrors: byFormRow(result.fieldErrors, "linkUrl", rows) },
    form,
  );
}

export async function createPatternAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const { input, rows } = await patternInput(form);
  const result = await createPattern(ctx, input);
  if (!result.ok) return patternRefusal(result, rows, form);
  redirect(`/patterns/${result.value.id}`);
}

export async function updatePatternAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const { input, rows } = await patternInput(form);
  const result = await updatePattern(ctx, { id, ...input });
  if (!result.ok) return patternRefusal(result, rows, form);
  redirect(`/patterns/${id}`);
}

// ── Instructions ──────────────────────────────────────────────────────────────

/**
 * The form's state once the module's `result` is in: refreshing on
 * success, or with what `form`, if any, sent when it was refused.
 */
function settled(
  result: Result<unknown, PatternError, PatternError>,
  form?: FormData,
): FormState {
  if (!result.ok) {
    return form
      ? inputsRefusal(result, form)
      : { error: result.error ?? null, fieldErrors: result.fieldErrors };
  }
  refresh();
  return { error: null };
}

const partInput = (form: FormData) => ({
  name: text(form, "name"),
  repeatCount: text(form, "repeatCount"),
});

const rowInput = (form: FormData) => ({
  instruction: text(form, "instruction"),
  stitchCount: text(form, "stitchCount"),
  note: text(form, "note"),
});

export async function addPartAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const patternId = text(form, "patternId");
  return settled(await addPart(ctx, { patternId, ...partInput(form) }), form);
}

export async function updatePartAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  return settled(await updatePart(ctx, { id, ...partInput(form) }), form);
}

export async function addRowAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const partId = text(form, "partId");
  return settled(await addRow(ctx, { partId, ...rowInput(form) }), form);
}

export async function updateRowAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  return settled(await updateRow(ctx, { id, ...rowInput(form) }), form);
}

/**
 * Moves (to place `to`, counted from 1), duplicates or deletes (`intent`)
 * the part or row (`of`) `id`.
 */
export async function arrangeInstructionsAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const ofPart = text(form, "of") === "part";
  switch (text(form, "intent")) {
    case "move": {
      const move = { id, to: Number(text(form, "to")) || 1 };
      return settled(
        await (ofPart ? movePart(ctx, move) : moveRow(ctx, move)),
        form,
      );
    }
    case "duplicate":
      return settled(
        await (ofPart ? duplicatePart(ctx, id) : duplicateRow(ctx, id)),
        form,
      );
    case "delete":
      return settled(
        await (ofPart ? deletePart(ctx, id) : deleteRow(ctx, id)),
        form,
      );
    default:
      return { error: null };
  }
}

// ── Materials ─────────────────────────────────────────────────────────────────

async function materialSlotInput(form: FormData) {
  const { locale } = await requireUser();
  return {
    label: text(form, "label"),
    categoryId: text(form, "categoryId"),
    description: text(form, "description"),
    quantity: text(form, "quantity"),
    unit: text(form, "unit"),
    suggestedItemId: text(form, "suggestedItemId"),
    suggestedVariantId: text(form, "suggestedVariantId"),
    typedIn: locale,
  };
}

export async function addMaterialSlotAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const patternId = text(form, "patternId");
  return settled(
    await addMaterialSlot(ctx, {
      patternId,
      ...(await materialSlotInput(form)),
    }),
    form,
  );
}

export async function updateMaterialSlotAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  return settled(
    await updateMaterialSlot(ctx, { id, ...(await materialSlotInput(form)) }),
    form,
  );
}

/** Moves (to place `to`, counted from 1) or deletes (`intent`) the slot `id`. */
export async function arrangeMaterialSlotsAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  switch (text(form, "intent")) {
    case "move":
      return settled(
        await moveMaterialSlot(ctx, { id, to: Number(text(form, "to")) || 1 }),
        form,
      );
    case "delete":
      return settled(await deleteMaterialSlot(ctx, id), form);
    default:
      return { error: null };
  }
}

// ── Attachments ───────────────────────────────────────────────────────────────

/**
 * Where the browser uploads `file` to attach to the pattern `patternId`,
 * or why it can't. Once uploaded, `attachUploadAction` attaches it.
 */
export async function prepareAttachmentUploadAction(
  patternId: string,
  file: UploadRequest,
): Promise<Result<PreparedUpload, PatternError>> {
  const ctx = await requireStorageContext();
  return prepareAttachmentUpload(ctx, String(patternId), {
    name: String(file?.name ?? ""),
    contentType: String(file?.contentType ?? ""),
    size: Number(file?.size),
  });
}

/** Attaches the file uploaded to `upload.key` to the pattern `patternId`. */
export async function attachUploadAction(
  patternId: string,
  upload: Upload,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  return settled(
    await attachUpload(ctx, String(patternId), {
      key: String(upload?.key ?? ""),
      name: String(upload?.name ?? ""),
    }),
  );
}

/** Makes the attachment `id` its pattern's cover, or removes it (`intent`). */
export async function attachmentAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  const id = text(form, "id");
  switch (text(form, "intent")) {
    case "cover":
      return settled(await setCover(ctx, id), form);
    case "remove":
      return settled(await removeAttachment(ctx, id), form);
    default:
      return { error: null };
  }
}

/** Archive, restore or delete (`intent`) the pattern `id`. */
export async function patternLifecycleAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const intent = text(form, "intent");
  if (intent === "delete") {
    const result = await deletePattern(await requireStorageContext(), id);
    if (!result.ok) return refusal(result.error, form);
    redirect("/patterns");
  }
  const result =
    intent === "restore"
      ? await restorePattern(ctx, id)
      : await archivePattern(ctx, id);
  if (!result.ok) return refusal(result.error, form);
  redirect(`/patterns/${id}`);
}
