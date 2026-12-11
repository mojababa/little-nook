"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import type { Currency } from "@/lib/currencies";
import { inputsRefusal, refusal, type Refusable } from "@/lib/sent-values";
import { getWorkspace } from "@/server/accounts/workspaces";
import { offerChoices, type OfferChoice } from "@/server/offers/offers";
import type {
  PreparedUpload,
  Upload,
  UploadRequest,
} from "@/server/files/files";
import {
  addPhoto,
  deletePhoto,
  preparePhotoUpload,
  setCoverPhoto,
} from "@/server/projects/photos";
import {
  addExtraMaterial,
  getProjectMaterials,
  removeMaterial,
  setMaterialVariant,
  type Shortfall,
} from "@/server/projects/materials";
import { countRow, setBookmark, setRowDone } from "@/server/projects/progress";
import {
  createProject,
  deleteProject,
  duplicateProject,
  moveProject,
  updateProjectDetails,
  type MoveConfirmation,
} from "@/server/projects/projects";
import {
  addWorkSession,
  deleteWorkSession,
  startTimer,
  stopTimer,
  updateWorkSession,
} from "@/server/projects/work-sessions";
import type { FieldErrors, Result } from "@/server/result";
import {
  requireStorageContext,
  requireUser,
  requireWorkspaceContext,
} from "@/server/session";

import type { ProjectError } from "./errors";

// The projects' server actions: each checks the session, calls the projects
// module and reports its refusal, if any, as error codes the form shows
// (messages in `Projects.errors`): one for the whole form, and, from forms
// with inputs the module checks one by one, one for each refused input,
// keyed by the name it is sent under. Every action is reachable by a direct
// POST, so nothing here trusts the form beyond what the module checks.

export type FormState = Refusable & {
  error: ProjectError | null;
  /** Why each refused input was refused, by the name it is sent under. */
  fieldErrors?: FieldErrors<ProjectError>;
  /**
   * What the change left the project short of, as a warning: it went
   * through all the same. Only from changes that reserve materials.
   */
  shortfalls?: Shortfall[];
};

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/**
 * The form's state once `result` is in: refreshed when it went through,
 * or with what `form`, if any, sent when it was refused.
 */
function settled(
  result: Result<unknown, ProjectError>,
  form?: FormData,
): FormState {
  if (!result.ok) {
    return form ? refusal(result.error, form) : { error: result.error };
  }
  refresh();
  return { error: null };
}

/** The project form's details as the projects module takes them. */
async function detailsInput(form: FormData) {
  const { locale } = await requireUser();
  return {
    name: text(form, "name"),
    clientName: text(form, "clientName"),
    dueDate: text(form, "dueDate"),
    agreedPrice: text(form, "agreedPrice"),
    notes: text(form, "notes"),
    typedIn: locale,
  };
}

/**
 * Starts a project, freeform or from the pattern `patternId`, and a piece
 * of the offer `offerId` if one is given. Setting it up goes on at its
 * materials while any of its pattern's slots still need a supply chosen.
 */
export async function createProjectAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  const result = await createProject(ctx, {
    patternId: text(form, "patternId"),
    offerId: text(form, "offerId"),
    ...(await detailsInput(form)),
  });
  if (!result.ok) return inputsRefusal(result, form);
  const { id } = result.value;
  const unmapped = (await getProjectMaterials(ctx, id)).some(
    (material) => !material.variant,
  );
  redirect(`/projects/${id}${unmapped ? "#materials" : ""}`);
}

export async function updateProjectAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const id = text(form, "id");
  const result = await updateProjectDetails(ctx, {
    id,
    ...(await detailsInput(form)),
  });
  if (!result.ok) return inputsRefusal(result, form);
  redirect(`/projects/${id}`);
}

export type MoveState = FormState & {
  /** A move asked for that the user has to confirm first: what to ask. */
  confirm?: {
    id: string;
    to: string;
    confirmation: MoveConfirmation;
    currency: Currency;
    /** For finishing: the offers it can be a piece of. */
    offers: OfferChoice[];
  };
};

/**
 * Moves the project `id` to the board column `to`. A move that changes
 * transactions comes back to be confirmed first: then `confirmed` is sent;
 * for finishing, `finishing` with `used.<material id>` for each of its
 * materials, the `date` and the `offerId` it is a piece of (blank for
 * none); for selling, `selling` with the `price`, `date` and `buyer`. A
 * confirmation refused stays to be confirmed.
 */
export async function moveProjectAction(
  previous: MoveState,
  form: FormData,
): Promise<MoveState> {
  const ctx = await requireWorkspaceContext();
  const { locale } = await requireUser();
  const id = text(form, "id");
  const to = text(form, "to");
  const finishing = form.has("finishing");
  const selling = form.has("selling");
  const confirming = finishing || selling || form.get("confirmed") === "1";
  const used = finishing
    ? [...form.entries()].flatMap(([name, quantity]) =>
        name.startsWith("used.")
          ? [
              {
                materialId: name.slice("used.".length),
                quantity: String(quantity),
              },
            ]
          : [],
      )
    : undefined;
  const result = await moveProject(ctx, {
    id,
    to,
    confirmed: confirming,
    used,
    date: text(form, "date"),
    // Not asked when there are no offers: then its link stays as it is.
    offerId:
      finishing && form.has("offerId") ? text(form, "offerId") : undefined,
    sale: selling
      ? { price: text(form, "price"), buyer: text(form, "buyer") }
      : undefined,
    typedIn: locale,
  });
  if (!result.ok) {
    return {
      ...inputsRefusal(result, form),
      confirm: confirming ? previous.confirm : undefined,
    };
  }
  if (!result.value.moved) {
    const { confirm } = result.value;
    const [{ currency }, offers] = await Promise.all([
      getWorkspace(ctx),
      confirm.kind === "finish" ? offerChoices(ctx, confirm.offerId) : [],
    ]);
    return {
      error: null,
      confirm: { id, to, confirmation: confirm, currency, offers },
    };
  }
  refresh();
  return { error: null, shortfalls: result.value.shortfalls };
}

/** Duplicates or deletes (`intent`) the project `id`. */
export async function projectAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  const id = text(form, "id");
  switch (text(form, "intent")) {
    case "duplicate": {
      const result = await duplicateProject(ctx, id);
      if (!result.ok) return refusal(result.error, form);
      redirect(`/projects/${result.value.id}`);
    }
    case "delete": {
      const result = await deleteProject(ctx, id);
      if (!result.ok) return refusal(result.error, form);
      redirect("/projects");
    }
    default:
      return { error: null };
  }
}

// ── Materials ─────────────────────────────────────────────────────────────────

/** The form's state once a change to materials is in, with its shortfalls. */
function withShortfalls(
  result: Result<{ shortfalls: Shortfall[] }, ProjectError, ProjectError>,
  form: FormData,
): FormState {
  if (!result.ok) return inputsRefusal(result, form);
  refresh();
  return { error: null, shortfalls: result.value.shortfalls };
}

/**
 * Sets the variant and planned quantity of the material `id`, or adds an
 * extra one to the project `projectId` when there is no `id`.
 */
export async function saveMaterialAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const { locale } = await requireUser();
  const input = {
    variantId: text(form, "variantId"),
    quantity: text(form, "quantity"),
    typedIn: locale,
  };
  const id = text(form, "id");
  return withShortfalls(
    id
      ? await setMaterialVariant(ctx, { id, ...input })
      : await addExtraMaterial(ctx, {
          projectId: text(form, "projectId"),
          ...input,
        }),
    form,
  );
}

/** Removes the extra material `id` from its project. */
export async function removeMaterialAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  return settled(await removeMaterial(ctx, text(form, "id")), form);
}

// ── Photos ────────────────────────────────────────────────────────────────────

/**
 * Where the browser uploads `file` to add to the project `projectId`'s
 * photos, or why it can't. Once uploaded, `addPhotoAction` adds it.
 */
export async function preparePhotoUploadAction(
  projectId: string,
  file: UploadRequest,
): Promise<Result<PreparedUpload, ProjectError>> {
  const ctx = await requireStorageContext();
  return preparePhotoUpload(ctx, String(projectId), {
    name: String(file?.name ?? ""),
    contentType: String(file?.contentType ?? ""),
    size: Number(file?.size),
  });
}

/** Adds the photo uploaded to `upload.key` to the project `projectId`. */
export async function addPhotoAction(
  projectId: string,
  upload: Upload,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  return settled(
    await addPhoto(ctx, String(projectId), {
      key: String(upload?.key ?? ""),
      name: String(upload?.name ?? ""),
    }),
  );
}

/** Makes the photo `id` its project's cover, or deletes it (`intent`). */
export async function photoAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireStorageContext();
  const id = text(form, "id");
  switch (text(form, "intent")) {
    case "cover":
      return settled(await setCoverPhoto(ctx, id), form);
    case "delete":
      return settled(await deletePhoto(ctx, id), form);
    default:
      return { error: null };
  }
}

// Progress, which the project page sends as the user taps, without a form:
// each returns its refusal, if any, after the page has shown the change.
// Called by direct POST with anything, so each input is taken apart here.
// Each refreshes even when refused: the page then shows what was saved,
// which may not be what it showed before.

/** Bookmarks the stitch `stitch` of the row `row` of the part `partId`. */
export async function setBookmarkAction(input: {
  partId: string;
  row: number;
  stitch: number;
}): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await setBookmark(ctx, {
    partId: String(input.partId),
    row: Number(input.row),
    stitch: Number(input.stitch),
  });
  refresh();
  return { error: result.ok ? null : result.error };
}

/** Ticks (`done`) or unticks the row `row` of the part `partId`. */
export async function setRowDoneAction(input: {
  partId: string;
  row: number;
  done: boolean;
}): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await setRowDone(ctx, {
    partId: String(input.partId),
    row: Number(input.row),
    done: input.done === true,
  });
  refresh();
  return { error: result.ok ? null : result.error };
}

/** Counts a row worked (`by` 1) or takes one back (`by` -1). */
export async function countRowAction(input: {
  projectId: string;
  by: number;
}): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await countRow(ctx, {
    projectId: String(input.projectId),
    by: Number(input.by),
  });
  refresh();
  return { error: result.ok ? null : result.error };
}

// The work timer and its sessions. Starting and stopping refresh the page
// and the app shell, which shows the running timer.

/** Starts the member's work timer on the project `projectId`. */
export async function startTimerAction(input: {
  projectId: string;
}): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await startTimer(ctx, String(input.projectId));
  refresh();
  return { error: result.ok ? null : result.error };
}

/** Stops the member's running work timer. */
export async function stopTimerAction(): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await stopTimer(ctx);
  refresh();
  return { error: result.ok ? null : result.error };
}

/**
 * Adds a work session to the project `projectId`, from `startedAt` to
 * `endedAt` (ISO 8601 instants: the form converts the times typed).
 */
export async function addWorkSessionAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await addWorkSession(ctx, {
    projectId: text(form, "projectId"),
    startedAt: text(form, "startedAt"),
    endedAt: text(form, "endedAt"),
  });
  if (!result.ok) return inputsRefusal(result, form);
  refresh();
  return { error: null };
}

/** Changes the work session `id`'s times, as `addWorkSessionAction` takes them. */
export async function updateWorkSessionAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await updateWorkSession(ctx, {
    id: text(form, "id"),
    startedAt: text(form, "startedAt"),
    endedAt: text(form, "endedAt"),
  });
  if (!result.ok) return inputsRefusal(result, form);
  refresh();
  return { error: null };
}

/** Deletes the work session `id`. */
export async function deleteWorkSessionAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await requireWorkspaceContext();
  const result = await deleteWorkSession(ctx, text(form, "id"));
  if (!result.ok) return refusal(result.error, form);
  refresh();
  return { error: null };
}
