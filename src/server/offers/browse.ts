import {
  and,
  asc,
  eq,
  ilike,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { offerPhotos, offers, projects } from "@/db/schema";
import type { WorkspaceContext } from "@/server/context";
import { containing } from "@/server/search";

import type { Offer } from "./offers";

// The catalogue: the workspace's offers as their list shows them.

/**
 * The offer's id, for a subquery: spelt out with its table, which a query
 * on offers alone leaves out, so that it isn't taken for the subquery's.
 */
const offerIdColumn = sql`${offers}.${sql.identifier(offers.id.name)}`;

/**
 * An offer's finished stock: its linked projects in Done. Sold ones are
 * no longer in stock, and those in the works aren't yet.
 */
const finishedStock =
  sql<number>`(select count(*) from ${projects} where ${projects.offerId} = ${offerIdColumn} and ${projects.status} = 'done')`.mapWith(
    Number,
  );

export type OfferFilter = {
  /** Part of an offer's name or description. */
  search?: string;
  /** Show only archived offers instead of only those that aren't. */
  archived?: boolean;
};

/** An offer as the catalogue lists it. */
export type BrowsedOffer = Pick<
  Offer,
  "id" | "name" | "listedPrice" | "archived" | "finishedStock"
> & {
  /** The file id of its cover photo, if it has one. */
  coverId: string | null;
};

/** The workspace's offers matching `filter`, by name. */
export async function browseOffers(
  ctx: WorkspaceContext,
  filter: OfferFilter = {},
): Promise<BrowsedOffer[]> {
  const conditions: SQL[] = [
    eq(offers.workspaceId, ctx.workspaceId),
    filter.archived ? isNotNull(offers.archivedAt) : isNull(offers.archivedAt),
  ];
  const search = filter.search?.trim();
  if (search) {
    const likePattern = containing(search);
    conditions.push(
      or(
        ilike(offers.name, likePattern),
        ilike(offers.description, likePattern),
      )!,
    );
  }
  const rows = await ctx.db
    .select({
      id: offers.id,
      name: offers.name,
      listedPrice: offers.listedPrice,
      archivedAt: offers.archivedAt,
      finishedStock,
      coverId: sql<
        string | null
      >`(select ${offerPhotos.fileId} from ${offerPhotos} where ${offerPhotos.offerId} = ${offerIdColumn} and ${offerPhotos.cover})`,
    })
    .from(offers)
    .where(and(...conditions))
    .orderBy(asc(sql`lower(${offers.name})`), asc(offers.id));
  return rows.map(({ archivedAt, ...row }) => ({
    ...row,
    archived: archivedAt !== null,
  }));
}
