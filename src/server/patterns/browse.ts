import {
  and,
  asc,
  eq,
  exists,
  ilike,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  files,
  patternAttachments,
  patternLinks,
  patternParts,
  patternRows,
  patterns,
} from "@/db/schema";
import { fileKinds } from "@/lib/files";
import {
  isPatternContentType,
  patternContentTypes,
  type PatternContentType,
} from "@/lib/patterns";
import type { WorkspaceContext } from "@/server/context";
import { containing } from "@/server/search";
import { fromDecimal } from "@/server/typed-numbers";

import type { Pattern } from "./patterns";

export type BrowseFilter = {
  /** Part of a pattern's name or overview. */
  search?: string;
  /** Only patterns holding this kind of content. Ignored unless known. */
  contentType?: string;
  /** Show only archived patterns instead of only those that aren't. */
  archived?: boolean;
};

export type BrowsedPattern = Pick<
  Pattern,
  "id" | "name" | "difficulty" | "estimatedHours" | "archived"
> & {
  /** The kinds of content it holds, in `patternContentTypes` order. */
  contents: PatternContentType[];
  /** The file id of its cover image, if it has one. */
  coverId: string | null;
};

/** Whether a pattern holds each kind of content. */
const holdsContent: Record<PatternContentType, SQL> = {
  rows: exists(
    sql`(select 1 from ${patternRows} join ${patternParts} on ${patternParts.id} = ${patternRows.partId} where ${patternParts.patternId} = ${patterns.id})`,
  ),
  pdf: exists(
    sql`(select 1 from ${patternAttachments} join ${files} on ${files.id} = ${patternAttachments.fileId} where ${patternAttachments.patternId} = ${patterns.id} and ${files.contentType} in ${fileKinds.pdf.types})`,
  ),
  link: exists(
    sql`(select 1 from ${patternLinks} where ${patternLinks.patternId} = ${patterns.id})`,
  ),
};

/** The workspace's patterns matching `filter`, by name. */
export async function browsePatterns(
  ctx: WorkspaceContext,
  filter: BrowseFilter = {},
): Promise<BrowsedPattern[]> {
  const conditions: SQL[] = [
    eq(patterns.workspaceId, ctx.workspaceId),
    filter.archived
      ? isNotNull(patterns.archivedAt)
      : isNull(patterns.archivedAt),
  ];
  const search = filter.search?.trim();
  if (search) {
    const likePattern = containing(search);
    conditions.push(
      or(
        ilike(patterns.name, likePattern),
        ilike(patterns.overview, likePattern),
      )!,
    );
  }
  if (isPatternContentType(filter.contentType)) {
    conditions.push(holdsContent[filter.contentType]);
  }

  const rows = await ctx.db
    .select({
      id: patterns.id,
      name: patterns.name,
      difficulty: patterns.difficulty,
      estimatedHours: patterns.estimatedHours,
      archivedAt: patterns.archivedAt,
      holds: sql<boolean[]>`array[${sql.join(
        patternContentTypes.map((type) => holdsContent[type]),
        sql`, `,
      )}]`,
      coverId: sql<
        string | null
      >`(select ${patternAttachments.fileId} from ${patternAttachments} where ${patternAttachments.patternId} = ${patterns.id} and ${patternAttachments.cover})`,
    })
    .from(patterns)
    .where(and(...conditions))
    .orderBy(asc(sql`lower(${patterns.name})`), asc(patterns.id));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    difficulty: row.difficulty,
    estimatedHours: fromDecimal(row.estimatedHours),
    archived: row.archivedAt !== null,
    contents: patternContentTypes.filter((_, index) => row.holds[index]),
    coverId: row.coverId,
  }));
}
