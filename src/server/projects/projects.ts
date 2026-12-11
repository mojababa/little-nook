import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import {
  files,
  offers,
  patterns,
  projectAttachments,
  projectLinks,
  projectParts,
  projectPhotos,
  projectRows,
  projects,
} from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { minorUnitDigits } from "@/lib/currencies";
import { isCalendarDate, today } from "@/lib/dates";
import { fileKindOf, type FileKind } from "@/lib/files";
import {
  projectProgress,
  type PartProgress,
  type ProjectProgress,
} from "@/lib/progress";
import {
  canMove,
  isProjectStatus,
  projectStatuses,
  reserves,
  type ProjectStatus,
} from "@/lib/projects";
import { parseMoney } from "@/lib/typed-numbers";
import { getWorkspace } from "@/server/accounts/workspaces";
import type { WorkspaceContext } from "@/server/context";
import {
  deleteFiles,
  workspaceFiles,
  type StorageContext,
} from "@/server/files/files";
import { isId } from "@/server/inventory/values";
import { linkableOffer } from "@/server/offers/offers";
import { refreshProjectsDueSoon } from "@/server/notifications/due-soon";
import { refreshLowStock } from "@/server/notifications/notifications";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

import {
  projectMaterialCopies,
  projectShortfalls,
  usedVariants,
  type Shortfall,
} from "./materials";
import {
  deleteConsumption,
  finishMaterials,
  getProjectConsumption,
  parseUsed,
  recordConsumption,
  type ConsumptionError,
  type ConsumptionInputError,
  type FinishMaterial,
  type UsedInput,
  type UsedQuantities,
} from "./consumption";
import { partProgress } from "./progress";
import {
  deleteSale,
  getProjectSale,
  recordSale,
  saleTerms,
  validateSale,
  type SaleInput,
  type SaleInputError,
  type SaleTerms,
  type ValidSale,
} from "./sales";

import {
  patternSnapshot,
  projectSnapshot,
  rowsByPart,
  writeSnapshot,
  type TxStorage,
} from "./snapshot";

// Projects: the pieces being made, one piece each, on the board's fixed
// columns. A project is freeform work, or started from a pattern, whose
// content it then holds a snapshot of.

/** A project's details as typed in its form. */
export type ProjectDetailsInput = {
  /** Blank, for a project started from a pattern, to take its name. */
  name: string;
  clientName: string;
  /** YYYY-MM-DD, or blank for none. */
  dueDate: string;
  /** In the workspace currency; blank for none. */
  agreedPrice: string;
  notes: string;
  /** The language the price was typed in. */
  typedIn?: Locale;
};

/**
 * Refusals of the inputs a project's details are typed into, keyed by
 * input: `name`, `dueDate` and `agreedPrice`.
 */
export type ProjectInputError =
  "name-required" | "invalid-due-date" | "invalid-price";

type ValidDetails = {
  name: string;
  clientName: string;
  dueDate: string | null;
  agreedPrice: number | null;
  notes: string;
};

/** A project as its page shows it. */
export type Project = {
  id: string;
  name: string;
  status: ProjectStatus;
  /** What it was started from; null for freeform work. */
  pattern: { id: string; name: string; archived: boolean } | null;
  /** The offer it is a piece of, if any. */
  offer: { id: string; name: string; archived: boolean } | null;
  clientName: string;
  dueDate: string | null;
  /** In minor units of the workspace currency. */
  agreedPrice: number | null;
  notes: string;
  /** The pattern's overview, as it was when the project started. */
  overview: string;
  /** Part instances, in display order, each with its rows. */
  parts: ProjectPart[];
  /** Its parts and rows done, over all its part instances. */
  progress: ProjectProgress;
  /** Rows counted by hand, for a project without written rows. */
  rowCounter: number;
  links: { id: string; url: string; label: string }[];
  attachments: ProjectAttachment[];
  /** The maker's photos of the piece, in the order they were added. */
  photos: ProjectPhoto[];
};

export type ProjectPart = {
  id: string;
  name: string;
  /** Which of its part's pieces it is, from 1; null for a part made once. */
  instance: number | null;
  rows: {
    id: string;
    instruction: string;
    stitchCount: number | null;
    note: string;
  }[];
  progress: PartProgress;
};

export type ProjectAttachment = {
  /** The stored file's id. */
  id: string;
  name: string;
  kind: FileKind;
  /** In bytes. */
  size: number;
  /** Whether it was the pattern's cover image. */
  cover: boolean;
};

export type ProjectPhoto = {
  /** The stored file's id. */
  id: string;
  name: string;
  /** Whether it is the project's cover, shown on its card. */
  cover: boolean;
};

/** A project as its card on the board shows it. */
export type ProjectCard = Pick<
  Project,
  "id" | "name" | "status" | "clientName" | "dueDate"
> & {
  /**
   * The stored file id of its cover photo, or else of its copy of the
   * pattern's cover; null when it has neither.
   */
  coverId: string | null;
};

/**
 * `input` checked: every wrong input is refused at once. Its name may be
 * blank only unless `nameRequired`.
 */
async function validateDetails(
  ctx: WorkspaceContext,
  input: ProjectDetailsInput,
  nameRequired = true,
): Promise<Result<ValidDetails, never, ProjectInputError>> {
  const fieldErrors: FieldErrors<ProjectInputError> = {};
  const name = input.name.trim();
  if (!name && nameRequired) fieldErrors.name = "name-required";
  const dueDate = input.dueDate.trim() || null;
  if (dueDate !== null && !isCalendarDate(dueDate)) {
    fieldErrors.dueDate = "invalid-due-date";
  }
  let agreedPrice: number | null = null;
  if (input.agreedPrice.trim()) {
    const { currency } = await getWorkspace(ctx);
    const price = parseMoney(
      input.agreedPrice,
      minorUnitDigits(currency),
      input.typedIn,
    );
    if (price === undefined) fieldErrors.agreedPrice = "invalid-price";
    else agreedPrice = price;
  }
  const refused = refuseFields(fieldErrors);
  if (refused) return refused;
  return ok({
    name,
    clientName: input.clientName.trim(),
    dueDate,
    agreedPrice,
    notes: input.notes.replace(/^\s*\n|\s+$/g, ""),
  });
}

/**
 * Runs `work` in a transaction that may copy stored files (through
 * `writeSnapshot`, which hands `discardOnRollback` how to delete each
 * batch of copies): should the transaction not commit, the copies' bytes
 * are deleted again.
 */
async function copyingFiles<T>(
  ctx: StorageContext,
  work: (
    tx: TxStorage,
    discardOnRollback: (discard: () => Promise<void>) => void,
  ) => Promise<T>,
): Promise<T> {
  const discards: (() => Promise<void>)[] = [];
  try {
    return await ctx.db.transaction((tx) =>
      work({ ...ctx, db: tx }, (discard) => discards.push(discard)),
    );
  } catch (error) {
    for (const discard of discards) await discard();
    throw error;
  }
}

/**
 * Starts a project in Wishlist: freeform work, or, given `patternId`, a
 * piece of that pattern with a snapshot of its content; given `offerId`, a
 * piece of that offer. Named after the offer, else the pattern, unless
 * named otherwise.
 */
export async function createProject(
  ctx: StorageContext,
  input: ProjectDetailsInput & {
    /** Blank for freeform work. */
    patternId: string;
    /** Blank, or left out, for none. */
    offerId?: string;
  },
): Promise<
  Result<
    { id: string },
    "pattern-not-found" | "offer-not-found",
    ProjectInputError
  >
> {
  const patternId = input.patternId.trim() || null;
  const offerId = input.offerId?.trim() || null;
  const valid = await validateDetails(
    ctx,
    input,
    patternId === null && offerId === null,
  );
  if (!valid.ok) return valid;
  if (patternId !== null && !isId(patternId)) return err("pattern-not-found");

  return copyingFiles(ctx, async (tx, discardOnRollback) => {
    const offer = offerId ? await linkableOffer(tx, offerId) : null;
    if (offerId && !offer) return err("offer-not-found");
    const snapshot = patternId ? await patternSnapshot(tx, patternId) : null;
    if (patternId && !snapshot) return err("pattern-not-found");
    const [project] = await tx.db
      .insert(projects)
      .values({
        workspaceId: ctx.workspaceId,
        ...valid.value,
        name: valid.value.name || offer?.name || snapshot!.name,
        patternId,
        offerId,
        overview: snapshot?.overview ?? "",
      })
      .returning({ id: projects.id });
    if (snapshot) {
      await writeSnapshot(tx, project.id, snapshot, discardOnRollback);
    }
    return ok({ id: project.id });
  });
}

/** The workspace's project `id`, scoped for a query. */
const projectWith = (ctx: { workspaceId: string }, id: string) =>
  and(eq(projects.id, id), eq(projects.workspaceId, ctx.workspaceId))!;

/** A move to make, as the board or the project's page asks for it. */
export type MoveInput = {
  id: string;
  /** The board column to move to. */
  to: string;
  /**
   * For reopening a finished project, or taking back a sale: that the user
   * confirmed it. Finishing is confirmed by `used` instead, and selling by
   * `sale`.
   */
  confirmed?: boolean;
  /** For finishing: how much of each of its materials was used. */
  used?: UsedInput[];
  /**
   * For finishing or selling: the day it was finished or sold,
   * `YYYY-MM-DD`; today if blank.
   */
  date?: string;
  /** For selling: its price and buyer. */
  sale?: SaleInput;
  /**
   * For finishing: the offer it is a piece of, blank for none. Left out,
   * it stays linked as it is.
   */
  offerId?: string;
  /** The language the quantities and price were typed in. */
  typedIn?: Locale;
};

/** What the user is asked before a move that changes transactions. */
export type MoveConfirmation =
  | {
      /** How much of each material was used: they're prefilled as planned. */
      kind: "finish";
      materials: FinishMaterial[];
      /** The offer it is linked to, to keep or change; null for none. */
      offerId: string | null;
    }
  | {
      /**
       * That reopening deletes what the project used: its material cost
       * (in minor units) goes, and its materials reserve again.
       */
      kind: "reopen";
      materialCost: number;
    }
  | ({
      /** Its price, date and buyer, prefilled from its terms. */
      kind: "sell";
    } & SaleTerms)
  | {
      /**
       * That moving it back to Done deletes its sale: its price (in minor
       * units) is no longer earned, and it is back in its offer's stock.
       */
      kind: "unsell";
      price: number;
    };

/**
 * Either the move was made, with what it left the project short of, or
 * nothing changed yet and the user has to confirm it first.
 */
export type MoveOutcome =
  | { moved: true; shortfalls: Shortfall[] }
  | { moved: false; confirm: MoveConfirmation };

export type MoveError =
  | "not-found"
  | "invalid-status"
  | "move-not-allowed"
  | "offer-not-found"
  | ConsumptionError;

/**
 * Refusals of what was typed to confirm a move, keyed by input: the
 * `date`, the sale's `price` and each `used.<material id>`.
 */
export type MoveInputError =
  "invalid-date" | SaleInputError | ConsumptionInputError;

/**
 * Moves the project to the board column `to`, as the project state
 * machine (`canMove`) allows. Moving to its own column changes nothing.
 * Starting work reserves its materials and moving back to Wishlist or
 * Planned releases them (`reserves`); a move that starts reserving warns
 * of what the project is short of.
 *
 * Finishing it (to Done) records what it used of each material as
 * Consumption transactions (`recordConsumption`), releasing its
 * reservations; reopening it (Done to In progress or Paused) deletes those
 * transactions and reserves its materials again. Either is only made once
 * confirmed: until then the outcome says what to ask. Finishing may also
 * link it to the offer it is a piece of, or unlink it: a Done piece counts
 * as its offer's finished stock.
 *
 * Selling it (Done to Sold) records a Sale transaction for the price
 * confirmed, linked to it and its offer, so it leaves the offer's finished
 * stock; moving it back to Done deletes the sale. Both are confirmed too.
 */
export async function moveProject(
  ctx: WorkspaceContext,
  input: MoveInput,
): Promise<Result<MoveOutcome, MoveError, MoveInputError>> {
  const { id, to } = input;
  if (!isProjectStatus(to)) return err("invalid-status");
  if (!isId(id)) return err("not-found");
  // Every input typed to confirm it is checked at once.
  const fieldErrors: FieldErrors<MoveInputError> = {};
  const date = input.date?.trim() || today();
  if ((to === "done" || to === "sold") && !isCalendarDate(date)) {
    fieldErrors.date = "invalid-date";
  }
  let sale: ValidSale | undefined;
  if (to === "sold" && input.sale) {
    const valid = await validateSale(ctx, input.sale, input.typedIn);
    if (valid.ok) sale = valid.value;
    else Object.assign(fieldErrors, valid.fieldErrors);
  }
  let used: UsedQuantities | undefined;
  let usedError: ConsumptionError | undefined;
  if (to === "done" && input.used) {
    const parsed = parseUsed(input.used, input.typedIn);
    if (parsed.ok) used = parsed.value;
    else {
      Object.assign(fieldErrors, parsed.fieldErrors);
      usedError = parsed.error;
    }
  }
  const refused = refuseFields(fieldErrors, usedError);
  if (refused) return refused;
  const result = await ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    const [project] = await tx
      .select({ status: projects.status, offerId: projects.offerId })
      .from(projects)
      .where(projectWith(ctx, id))
      .for("update");
    if (!project) return err("not-found");
    const from = project.status;
    if (from === to) {
      return ok({
        moved: true as const,
        changed: [] as string[],
        shortfalls: [],
      });
    }
    if (!canMove(from, to)) return err("move-not-allowed");

    let changed: string[] = [];
    if (to === "sold") {
      if (!sale) {
        return ok({
          moved: false as const,
          confirm: {
            kind: "sell" as const,
            ...(await saleTerms(scope, id)),
          },
        });
      }
      await recordSale(scope, {
        projectId: id,
        offerId: project.offerId,
        sale,
        date,
      });
    } else if (from === "sold") {
      if (!input.confirmed) {
        const recorded = await getProjectSale(scope, id);
        return ok({
          moved: false as const,
          confirm: { kind: "unsell" as const, price: recorded?.amount ?? 0 },
        });
      }
      await deleteSale(scope, id);
    } else if (to === "done") {
      const materials = await finishMaterials(scope, id);
      if (!used) {
        return ok({
          moved: false as const,
          confirm: {
            kind: "finish" as const,
            materials,
            offerId: project.offerId,
          },
        });
      }
      if (input.offerId !== undefined) {
        const offerId = input.offerId.trim() || null;
        if (
          offerId &&
          !(await linkableOffer(scope, offerId, project.offerId))
        ) {
          return err("offer-not-found");
        }
        await tx.update(projects).set({ offerId }).where(eq(projects.id, id));
      }
      const consumed = await recordConsumption(scope, {
        projectId: id,
        materials,
        quantities: used,
        date,
      });
      if (!consumed.ok) return consumed;
      changed = consumed.value;
    } else if (from === "done") {
      if (!input.confirmed) {
        const { total } = await getProjectConsumption(scope, id);
        return ok({
          moved: false as const,
          confirm: { kind: "reopen" as const, materialCost: total },
        });
      }
      changed = await deleteConsumption(scope, id);
    }

    await tx
      .update(projects)
      .set({ status: to, movedAt: new Date() })
      .where(eq(projects.id, id));
    if (reserves(from) !== reserves(to)) {
      changed = [...changed, ...(await usedVariants(scope, id))];
    }
    return ok({
      moved: true as const,
      changed,
      // Only a move that reserves anew can leave the project short.
      shortfalls:
        !reserves(from) && reserves(to)
          ? await projectShortfalls(scope, id)
          : [],
    });
  });
  if (!result.ok || !result.value.moved) return result;
  const { changed, shortfalls } = result.value;
  // A variant once, though it was both consumed and reserved.
  await refreshLowStock(ctx, [...new Set(changed)]);
  await refreshProjectsDueSoon(ctx, [id]);
  return ok({ moved: true, shortfalls });
}

/** Changes a project's name, client details and notes. */
export async function updateProjectDetails(
  ctx: WorkspaceContext,
  input: ProjectDetailsInput & { id: string },
): Promise<Result<undefined, "not-found", ProjectInputError>> {
  const valid = await validateDetails(ctx, input);
  if (!valid.ok) return valid;
  if (!isId(input.id)) return err("not-found");
  const [updated] = await ctx.db
    .update(projects)
    .set(valid.value)
    .where(projectWith(ctx, input.id))
    .returning({ id: projects.id });
  if (!updated) return err("not-found");
  await refreshProjectsDueSoon(ctx, [updated.id]);
  return ok();
}

/**
 * Starts another piece like the project: a new project with its details,
 * notes and a copy of its snapshot, but none of its work. It starts in
 * Wishlist when the original is there, else in Planned.
 */
export async function duplicateProject(
  ctx: StorageContext,
  id: string,
): Promise<Result<{ id: string }, "not-found">> {
  if (!isId(id)) return err("not-found");
  const copied = await copyingFiles(ctx, async (tx, discardOnRollback) => {
    const [original] = await tx.db
      .select()
      .from(projects)
      .where(projectWith(ctx, id))
      .for("share");
    if (!original) return err("not-found");
    const snapshot = projectSnapshot(
      (await getProject(tx, id))!,
      await projectMaterialCopies(tx, id),
    );
    const [project] = await tx.db
      .insert(projects)
      .values({
        workspaceId: ctx.workspaceId,
        name: original.name,
        status: original.status === "wishlist" ? "wishlist" : "planned",
        patternId: original.patternId,
        offerId: original.offerId,
        overview: original.overview,
        notes: original.notes,
        clientName: original.clientName,
        dueDate: original.dueDate,
        agreedPrice: original.agreedPrice,
      })
      .returning({ id: projects.id });
    await writeSnapshot(tx, project.id, snapshot, discardOnRollback);
    return ok({ id: project.id });
  });
  if (copied.ok) await refreshProjectsDueSoon(ctx, [copied.value.id]);
  return copied;
}

/**
 * Deletes the project with its snapshot and the files it holds, releasing
 * what it reserved.
 */
export async function deleteProject(
  ctx: StorageContext,
  id: string,
): Promise<Result<undefined, "not-found">> {
  if (!isId(id)) return err("not-found");
  let released: string[] = [];
  const deleteStored = await ctx.db.transaction(async (tx) => {
    const [project] = await tx
      .select({ status: projects.status })
      .from(projects)
      .where(projectWith(ctx, id))
      .for("update");
    if (!project) return undefined;
    if (reserves(project.status)) {
      released = await usedVariants({ ...ctx, db: tx }, id);
    }
    const attached = await tx
      .select({ fileId: projectAttachments.fileId })
      .from(projectAttachments)
      .where(eq(projectAttachments.projectId, id));
    const photos = await tx
      .select({ fileId: projectPhotos.fileId })
      .from(projectPhotos)
      .where(eq(projectPhotos.projectId, id));
    await tx.delete(projects).where(eq(projects.id, id));
    return deleteFiles(
      { ...ctx, db: tx },
      workspaceFiles(ctx),
      [...attached, ...photos].map(({ fileId }) => fileId),
    );
  });
  if (!deleteStored) return err("not-found");
  // What it reserved is released as the database lets it go.
  await refreshLowStock(ctx, released);
  // Its files only once the database has let the project go.
  await deleteStored();
  return ok();
}

/**
 * One of the workspace's projects. Its queries may run in a transaction in
 * progress.
 */
export async function getProject(
  ctx: Pick<TxStorage, "db" | "workspaceId">,
  id: string,
): Promise<Project | undefined> {
  if (!isId(id)) return undefined;
  const [found] = await ctx.db
    .select({
      project: projects,
      pattern: {
        id: patterns.id,
        name: patterns.name,
        archivedAt: patterns.archivedAt,
      },
      offer: {
        id: offers.id,
        name: offers.name,
        archivedAt: offers.archivedAt,
      },
    })
    .from(projects)
    .leftJoin(patterns, eq(patterns.id, projects.patternId))
    .leftJoin(offers, eq(offers.id, projects.offerId))
    .where(projectWith(ctx, id));
  if (!found) return undefined;
  const { project: row, pattern, offer } = found;

  const parts = await ctx.db
    .select({
      id: projectParts.id,
      name: projectParts.name,
      instance: projectParts.instance,
      done: projectParts.done,
      bookmarkRow: projectParts.bookmarkRow,
      bookmarkStitch: projectParts.bookmarkStitch,
    })
    .from(projectParts)
    .where(eq(projectParts.projectId, row.id))
    .orderBy(asc(projectParts.position));
  const rows = await rowsByPart(
    ctx.db
      .select({
        id: projectRows.id,
        partId: projectRows.partId,
        instruction: projectRows.instruction,
        stitchCount: projectRows.stitchCount,
        note: projectRows.note,
      })
      .from(projectRows)
      .where(
        inArray(
          projectRows.partId,
          parts.map((part) => part.id),
        ),
      )
      .orderBy(asc(projectRows.position)),
  );
  const links = await ctx.db
    .select({
      id: projectLinks.id,
      url: projectLinks.url,
      label: projectLinks.label,
    })
    .from(projectLinks)
    .where(eq(projectLinks.projectId, row.id))
    .orderBy(asc(projectLinks.position));
  const attachments = await ctx.db
    .select({
      id: files.id,
      name: files.name,
      contentType: files.contentType,
      size: files.size,
      cover: projectAttachments.cover,
    })
    .from(projectAttachments)
    .innerJoin(files, eq(files.id, projectAttachments.fileId))
    .where(eq(projectAttachments.projectId, row.id))
    .orderBy(asc(projectAttachments.position));
  const photos = await ctx.db
    .select({
      id: files.id,
      name: files.name,
      cover: projectPhotos.cover,
    })
    .from(projectPhotos)
    .innerJoin(files, eq(files.id, projectPhotos.fileId))
    .where(eq(projectPhotos.projectId, row.id))
    .orderBy(asc(files.createdAt), asc(files.id));

  const instances = parts.map(
    ({ done, bookmarkRow, bookmarkStitch, ...part }) => ({
      ...part,
      rows: rows.get(part.id) ?? [],
      progress: partProgress({ done, bookmarkRow, bookmarkStitch }),
    }),
  );

  return {
    id: row.id,
    name: row.name,
    status: row.status,
    pattern: pattern && {
      id: pattern.id,
      name: pattern.name,
      archived: pattern.archivedAt !== null,
    },
    offer: offer && {
      id: offer.id,
      name: offer.name,
      archived: offer.archivedAt !== null,
    },
    clientName: row.clientName,
    dueDate: row.dueDate,
    agreedPrice: row.agreedPrice,
    notes: row.notes,
    overview: row.overview,
    parts: instances,
    progress: projectProgress(
      instances.map((part) => ({
        progress: part.progress,
        rowCount: part.rows.length,
      })),
    ),
    rowCounter: row.rowCounter,
    links,
    attachments: attachments.map(({ contentType, ...attachment }) => ({
      ...attachment,
      kind: fileKindOf(contentType) ?? "pdf",
    })),
    photos,
  };
}

/** The workspace's projects by column, the latest moved first. */
export async function getBoard(
  ctx: WorkspaceContext,
): Promise<Record<ProjectStatus, ProjectCard[]>> {
  const cards = await ctx.db
    .select({
      id: projects.id,
      name: projects.name,
      status: projects.status,
      clientName: projects.clientName,
      dueDate: projects.dueDate,
      coverId: sql<string | null>`coalesce(${projectPhotos.fileId}, (
        select ${projectAttachments.fileId} from ${projectAttachments}
        where ${projectAttachments.projectId} = ${projects.id}
          and ${projectAttachments.cover}
        order by ${projectAttachments.position}
        limit 1
      ))`,
    })
    .from(projects)
    .leftJoin(
      projectPhotos,
      and(
        eq(projectPhotos.projectId, projects.id),
        eq(projectPhotos.cover, true),
      ),
    )
    .where(eq(projects.workspaceId, ctx.workspaceId))
    .orderBy(desc(projects.movedAt), asc(projects.id));
  const board = Object.fromEntries(
    projectStatuses.map((status) => [status, [] as ProjectCard[]]),
  ) as Record<ProjectStatus, ProjectCard[]>;
  for (const card of cards) board[card.status].push(card);
  return board;
}
