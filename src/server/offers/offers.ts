import { and, asc, eq, isNull, or, sql } from "drizzle-orm";

import { files, offerPhotos, offers, patterns, projects } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { minorUnitDigits } from "@/lib/currencies";
import { fromDecimal, parseHours, parseMoney } from "@/lib/typed-numbers";
import { getWorkspace } from "@/server/accounts/workspaces";
import type { WorkspaceContext, WorkspaceScope } from "@/server/context";
import {
  deleteFiles,
  workspaceFiles,
  type StorageContext,
} from "@/server/files/files";
import { deleteUnlessInHistory } from "@/server/history";
import { isId } from "@/server/inventory/values";
import {
  err,
  ok,
  refuseFields,
  type FieldErrors,
  type Result,
} from "@/server/result";

// Offers: the catalogue of what the maker sells. A project linked to an
// offer is a piece of it; its Done pieces are its finished stock.

/** An offer's details as typed in its form. */
export type OfferInput = {
  name: string;
  description: string;
  /** Blank for none. */
  patternId: string;
  /** In the workspace currency; blank for none yet. */
  listedPrice: string;
  /**
   * What an hour of work on it is worth, in the workspace currency; blank
   * for the workspace's hourly rate.
   */
  hourlyRate: string;
  /** How long one piece takes; blank for the estimate. */
  estimatedHours: string;
  /** The language the numbers were typed in. */
  typedIn?: Locale;
};

/** Refusals of the inputs an offer's details are typed into, keyed by input. */
export type OfferInputError =
  "name-required" | "invalid-price" | "invalid-hourly-rate" | "invalid-hours";

export type OfferPhoto = {
  /** The stored file's id. */
  id: string;
  name: string;
  /** Whether it is the offer's cover, shown in the catalogue. */
  cover: boolean;
};

/** An offer a project can be linked to, as a form lists it. */
export type OfferChoice = {
  id: string;
  name: string;
  /** The pattern its pieces are made from, if any. */
  patternId: string | null;
};

/** An offer as its page shows it. */
export type Offer = {
  id: string;
  name: string;
  description: string;
  /** What its pieces are made from, if anything. */
  pattern: { id: string; name: string; archived: boolean } | null;
  /** In minor units of the workspace currency; null until set. */
  listedPrice: number | null;
  /** Its own hourly rate, in minor units; null for the workspace's. */
  hourlyRate: number | null;
  /** Its own hours to make a piece; null for the estimate. */
  estimatedHours: number | null;
  archived: boolean;
  /** How many of its pieces are Done and not sold: 0 is made to order. */
  finishedStock: number;
  /** Those pieces: its linked projects in Done, the longest finished first. */
  finishedPieces: { id: string; name: string }[];
  /** In the order they were added. */
  photos: OfferPhoto[];
};

type ValidOffer = {
  name: string;
  description: string;
  patternId: string | null;
  listedPrice: number | null;
  hourlyRate: number | null;
  estimatedHours: string | null;
};

/**
 * `input` checked: every wrong input is refused at once. Its pattern has to
 * be one of the workspace's, and not archived unless it is already
 * `current`'s.
 */
async function validateOffer(
  ctx: WorkspaceContext,
  input: OfferInput,
  current?: { patternId: string | null },
): Promise<Result<ValidOffer, "pattern-not-found", OfferInputError>> {
  const fieldErrors: FieldErrors<OfferInputError> = {};
  const name = input.name.trim();
  if (!name) fieldErrors.name = "name-required";
  const estimatedHours = input.estimatedHours.trim()
    ? parseHours(input.estimatedHours, input.typedIn)
    : null;
  if (estimatedHours === undefined) {
    fieldErrors.estimatedHours = "invalid-hours";
  }
  const { currency } = await getWorkspace(ctx);
  /** The amount typed in `typed`: null when blank, undefined when invalid. */
  const money = (typed: string) =>
    typed.trim()
      ? parseMoney(typed, minorUnitDigits(currency), input.typedIn)
      : null;
  const hourlyRate = money(input.hourlyRate);
  if (hourlyRate === undefined) fieldErrors.hourlyRate = "invalid-hourly-rate";
  const listedPrice = money(input.listedPrice);
  if (listedPrice === undefined) fieldErrors.listedPrice = "invalid-price";
  const patternId = input.patternId.trim() || null;
  const refused = refuseFields(
    fieldErrors,
    patternId !== null && patternId !== current?.patternId
      ? await unchoosablePattern(ctx, patternId)
      : undefined,
  );
  if (refused) return refused;
  return ok({
    name,
    // Kept as typed but for blank lines around it.
    description: input.description.replace(/^\s*\n|\s+$/g, ""),
    patternId,
    listedPrice: listedPrice!,
    hourlyRate: hourlyRate!,
    estimatedHours: estimatedHours!,
  });
}

/**
 * Why the pattern `patternId` can't be newly chosen for an offer, if it
 * can't: it isn't one of the workspace's, or it is archived.
 */
async function unchoosablePattern(
  ctx: WorkspaceContext,
  patternId: string,
): Promise<"pattern-not-found" | undefined> {
  if (!isId(patternId)) return "pattern-not-found";
  const [pattern] = await ctx.db
    .select({ archivedAt: patterns.archivedAt })
    .from(patterns)
    .where(
      and(
        eq(patterns.id, patternId),
        eq(patterns.workspaceId, ctx.workspaceId),
      ),
    );
  return !pattern || pattern.archivedAt ? "pattern-not-found" : undefined;
}

/** Adds an offer to the workspace's catalogue. */
export async function createOffer(
  ctx: WorkspaceContext,
  input: OfferInput,
): Promise<Result<{ id: string }, "pattern-not-found", OfferInputError>> {
  const valid = await validateOffer(ctx, input);
  if (!valid.ok) return valid;
  const [offer] = await ctx.db
    .insert(offers)
    .values({ workspaceId: ctx.workspaceId, ...valid.value })
    .returning({ id: offers.id });
  return ok({ id: offer.id });
}

/** The workspace's offer `id`, scoped for a query. */
const offerWith = (ctx: { workspaceId: string }, id: string) =>
  and(eq(offers.id, id), eq(offers.workspaceId, ctx.workspaceId))!;

/**
 * The workspace's offer `offerId`, if a project may be linked to it: one
 * that isn't archived, unless it is `current`, the one it is linked to.
 * Its queries may run in a transaction in progress.
 */
export async function linkableOffer(
  ctx: WorkspaceScope,
  offerId: string,
  current: string | null = null,
): Promise<{ id: string; name: string } | undefined> {
  if (!isId(offerId)) return undefined;
  const [offer] = await ctx.db
    .select({ id: offers.id, name: offers.name, archivedAt: offers.archivedAt })
    .from(offers)
    .where(offerWith(ctx, offerId));
  if (!offer || (offer.archivedAt && offer.id !== current)) return undefined;
  return { id: offer.id, name: offer.name };
}

/**
 * The offers a project may be linked to, by name, with the pattern each is
 * made from: those not archived, and `current`, the one it is linked to,
 * if any (as `linkableOffer` allows).
 */
export async function offerChoices(
  ctx: WorkspaceContext,
  current: string | null = null,
): Promise<OfferChoice[]> {
  const linkable = isNull(offers.archivedAt);
  return ctx.db
    .select({ id: offers.id, name: offers.name, patternId: offers.patternId })
    .from(offers)
    .where(
      and(
        eq(offers.workspaceId, ctx.workspaceId),
        current && isId(current)
          ? or(linkable, eq(offers.id, current))
          : linkable,
      ),
    )
    .orderBy(asc(sql`lower(${offers.name})`), asc(offers.id));
}

/** One of the workspace's offers. */
export async function getOffer(
  ctx: WorkspaceContext,
  id: string,
): Promise<Offer | undefined> {
  if (!isId(id)) return undefined;
  const [found] = await ctx.db
    .select({
      offer: offers,
      pattern: {
        id: patterns.id,
        name: patterns.name,
        archivedAt: patterns.archivedAt,
      },
    })
    .from(offers)
    .leftJoin(patterns, eq(patterns.id, offers.patternId))
    .where(offerWith(ctx, id));
  if (!found) return undefined;
  const { offer, pattern } = found;
  const finishedPieces = await ctx.db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.offerId, id), eq(projects.status, "done")))
    .orderBy(asc(projects.movedAt), asc(projects.id));
  const photos = await ctx.db
    .select({ id: files.id, name: files.name, cover: offerPhotos.cover })
    .from(offerPhotos)
    .innerJoin(files, eq(files.id, offerPhotos.fileId))
    .where(eq(offerPhotos.offerId, id))
    .orderBy(asc(files.createdAt), asc(files.id));
  return {
    id: offer.id,
    name: offer.name,
    description: offer.description,
    pattern: pattern && {
      id: pattern.id,
      name: pattern.name,
      archived: pattern.archivedAt !== null,
    },
    listedPrice: offer.listedPrice,
    hourlyRate: offer.hourlyRate,
    estimatedHours: fromDecimal(offer.estimatedHours),
    archived: offer.archivedAt !== null,
    finishedStock: finishedPieces.length,
    finishedPieces,
    photos,
  };
}

/** Changes an offer's details. */
export async function updateOffer(
  ctx: WorkspaceContext,
  input: OfferInput & { id: string },
): Promise<
  Result<undefined, "pattern-not-found" | "not-found", OfferInputError>
> {
  if (!isId(input.id)) return err("not-found");
  const [current] = await ctx.db
    .select({ patternId: offers.patternId })
    .from(offers)
    .where(offerWith(ctx, input.id));
  if (!current) return err("not-found");
  const valid = await validateOffer(ctx, input, current);
  if (!valid.ok) return valid;
  const [updated] = await ctx.db
    .update(offers)
    .set(valid.value)
    .where(offerWith(ctx, input.id))
    .returning({ id: offers.id });
  return updated ? ok() : err("not-found");
}

/**
 * Hides the offer from the catalogue, keeping it for the projects (and
 * sales) linked to it. It takes no new pieces while archived.
 */
export function archiveOffer(ctx: WorkspaceContext, id: string) {
  return setOfferArchived(ctx, id, new Date());
}

/** Brings an archived offer back. */
export function restoreOffer(ctx: WorkspaceContext, id: string) {
  return setOfferArchived(ctx, id, null);
}

async function setOfferArchived(
  ctx: WorkspaceContext,
  id: string,
  archivedAt: Date | null,
): Promise<Result<undefined, "not-found">> {
  if (!isId(id)) return err("not-found");
  const [updated] = await ctx.db
    .update(offers)
    .set({ archivedAt })
    .where(offerWith(ctx, id))
    .returning({ id: offers.id });
  return updated ? ok() : err("not-found");
}

/**
 * Deletes the offer with its photos. Refused when history (a project
 * linked to it, or a sale of one of its pieces) refers to it: archive it
 * instead.
 */
export function deleteOffer(ctx: StorageContext, id: string) {
  return deleteUnlessInHistory(
    async (): Promise<Result<undefined, "not-found">> => {
      if (!isId(id)) return err("not-found");
      const deleteStored = await ctx.db.transaction(async (tx) => {
        const [offer] = await tx
          .select({ id: offers.id })
          .from(offers)
          .where(offerWith(ctx, id))
          .for("update");
        if (!offer) return undefined;
        const photos = await tx
          .select({ fileId: offerPhotos.fileId })
          .from(offerPhotos)
          .where(eq(offerPhotos.offerId, id));
        await tx.delete(offers).where(eq(offers.id, id));
        return deleteFiles(
          { ...ctx, db: tx },
          workspaceFiles(ctx),
          photos.map(({ fileId }) => fileId),
        );
      });
      if (!deleteStored) return err("not-found");
      // Only once the database has let the offer go.
      await deleteStored();
      return ok();
    },
  );
}
