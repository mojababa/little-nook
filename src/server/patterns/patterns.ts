import { and, asc, eq } from "drizzle-orm";

import type { Tx } from "@/db/client";
import { patternLinks, patterns } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { linkUrl } from "@/lib/pattern-links";
import { isPatternDifficulty, type PatternDifficulty } from "@/lib/patterns";
import { fromDecimal, parseHours } from "@/lib/typed-numbers";
import type { WorkspaceContext } from "@/server/context";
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

import { attachedFileIds } from "./attachments";
import { lockPattern } from "./pattern-lock";

export type PatternLink = { id: string; url: string; label: string };

export type Pattern = {
  id: string;
  name: string;
  difficulty: PatternDifficulty | null;
  estimatedHours: number | null;
  /** Free text: what it should look like, notes, gauge. */
  overview: string;
  archived: boolean;
  /** In display order. */
  links: PatternLink[];
};

/** A pattern's details as typed in its form. */
type PatternInput = {
  name: string;
  /** Blank for none. */
  difficulty: string;
  /** Blank for none. */
  estimatedHours: string;
  overview: string;
  /** In display order. */
  links: readonly { url: string; label: string }[];
  /** The language the hours were typed in. */
  typedIn?: Locale;
};

/**
 * Refusals of the inputs a pattern's details are typed into: its name, its
 * hours, and its links' web addresses, keyed `linkUrl.<position>` (in
 * `links`).
 */
export type PatternInputError =
  "name-required" | "invalid-hours" | "invalid-link";

type ValidPattern = {
  name: string;
  difficulty: PatternDifficulty | null;
  estimatedHours: string | null;
  overview: string;
  links: { url: string; label: string }[];
};

/**
 * `input` checked: every wrong input is refused at once. A difficulty that
 * isn't one (only a hand-made form sends one) is refused for the whole form.
 */
function validatePattern(
  input: PatternInput,
): Result<ValidPattern, "invalid-difficulty", PatternInputError> {
  const fieldErrors: FieldErrors<PatternInputError> = {};
  const name = input.name.trim();
  if (!name) fieldErrors.name = "name-required";
  const difficulty = input.difficulty.trim() || null;
  const estimatedHours = input.estimatedHours.trim()
    ? parseHours(input.estimatedHours, input.typedIn)
    : null;
  if (estimatedHours === undefined) {
    fieldErrors.estimatedHours = "invalid-hours";
  }
  const links: ValidPattern["links"] = [];
  for (const [position, link] of input.links.entries()) {
    const url = linkUrl(link.url);
    if (url) links.push({ url, label: link.label.trim() });
    else fieldErrors[`linkUrl.${position}`] = "invalid-link";
  }
  const refused = refuseFields(
    fieldErrors,
    difficulty === null || isPatternDifficulty(difficulty)
      ? undefined
      : "invalid-difficulty",
  );
  if (refused) return refused;
  return ok({
    name,
    difficulty: difficulty as PatternDifficulty | null,
    estimatedHours: estimatedHours!,
    // Kept as typed but for blank lines around it.
    overview: input.overview.replace(/^\s*\n|\s+$/g, ""),
    links,
  });
}

/** Adds a pattern to the workspace's collection. */
export async function createPattern(
  ctx: WorkspaceContext,
  input: PatternInput,
): Promise<Result<{ id: string }, "invalid-difficulty", PatternInputError>> {
  const valid = validatePattern(input);
  if (!valid.ok) return valid;
  const { links, ...details } = valid.value;

  const id = await ctx.db.transaction(async (tx) => {
    const [pattern] = await tx
      .insert(patterns)
      .values({ workspaceId: ctx.workspaceId, ...details })
      .returning({ id: patterns.id });
    await insertLinks(tx, pattern.id, links);
    return pattern.id;
  });
  return ok({ id });
}

/** Changes a pattern's details and replaces its links with `input.links`. */
export async function updatePattern(
  ctx: WorkspaceContext,
  input: PatternInput & { id: string },
): Promise<
  Result<undefined, "invalid-difficulty" | "not-found", PatternInputError>
> {
  const valid = validatePattern(input);
  if (!valid.ok) return valid;
  if (!isId(input.id)) return err("not-found");
  const { links, ...details } = valid.value;

  const updated = await ctx.db.transaction(async (tx) => {
    const [pattern] = await tx
      .update(patterns)
      .set(details)
      .where(
        and(
          eq(patterns.id, input.id),
          eq(patterns.workspaceId, ctx.workspaceId),
        ),
      )
      .returning({ id: patterns.id });
    if (!pattern) return false;
    // Nothing refers to a link (projects will copy them), so they are
    // replaced rather than matched up.
    await tx.delete(patternLinks).where(eq(patternLinks.patternId, pattern.id));
    await insertLinks(tx, pattern.id, links);
    return true;
  });
  return updated ? ok() : err("not-found");
}

async function insertLinks(
  tx: Tx,
  patternId: string,
  links: ValidPattern["links"],
) {
  if (!links.length) return;
  await tx
    .insert(patternLinks)
    .values(links.map((link, position) => ({ patternId, ...link, position })));
}

/** One of the workspace's patterns, with its links. */
export async function getPattern(
  ctx: WorkspaceContext,
  id: string,
): Promise<Pattern | undefined> {
  if (!isId(id)) return undefined;
  const [row] = await ctx.db
    .select()
    .from(patterns)
    .where(and(eq(patterns.id, id), eq(patterns.workspaceId, ctx.workspaceId)));
  if (!row) return undefined;
  const links = await ctx.db
    .select({
      id: patternLinks.id,
      url: patternLinks.url,
      label: patternLinks.label,
    })
    .from(patternLinks)
    .where(eq(patternLinks.patternId, row.id))
    .orderBy(asc(patternLinks.position));
  return {
    id: row.id,
    name: row.name,
    difficulty: row.difficulty,
    estimatedHours: fromDecimal(row.estimatedHours),
    overview: row.overview,
    archived: row.archivedAt !== null,
    links,
  };
}

/** Hides the pattern, keeping it for the projects and offers that use it. */
export function archivePattern(ctx: WorkspaceContext, id: string) {
  return setPatternArchived(ctx, id, new Date());
}

/** Brings an archived pattern back. */
export function restorePattern(ctx: WorkspaceContext, id: string) {
  return setPatternArchived(ctx, id, null);
}

async function setPatternArchived(
  ctx: WorkspaceContext,
  id: string,
  archivedAt: Date | null,
): Promise<Result<undefined, "not-found">> {
  if (!isId(id)) return err("not-found");
  const [updated] = await ctx.db
    .update(patterns)
    .set({ archivedAt })
    .where(and(eq(patterns.id, id), eq(patterns.workspaceId, ctx.workspaceId)))
    .returning({ id: patterns.id });
  return updated ? ok() : err("not-found");
}

/**
 * Deletes the pattern with its links, material slots, instructions and
 * attached files. Refused when history (a project or offer) refers to it:
 * archive it instead.
 */
export function deletePattern(ctx: StorageContext, id: string) {
  return deleteUnlessInHistory(
    async (): Promise<Result<undefined, "not-found">> => {
      if (!isId(id)) return err("not-found");
      const deleteStored = await ctx.db.transaction(async (tx) => {
        const txCtx = { ...ctx, db: tx };
        if (!(await lockPattern(txCtx, id))) return undefined;
        const fileIds = await attachedFileIds(txCtx, id);
        const [deleted] = await tx
          .delete(patterns)
          .where(
            and(eq(patterns.id, id), eq(patterns.workspaceId, ctx.workspaceId)),
          )
          .returning({ id: patterns.id });
        if (!deleted) return undefined;
        return deleteFiles(txCtx, workspaceFiles(ctx), fileIds);
      });
      if (!deleteStored) return err("not-found");
      // Only once the database has let the pattern go.
      await deleteStored();
      return ok();
    },
  );
}
