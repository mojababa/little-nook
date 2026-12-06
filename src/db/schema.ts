import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { Locale } from "@/i18n/config";
import type { Currency } from "@/lib/currencies";
import type { Terminology } from "@/lib/notation/terminology";
import { patternDifficulties } from "@/lib/patterns";
import { projectStatuses } from "@/lib/projects";
import { transactionTypes } from "@/lib/transaction-types";
import { itemUnits } from "@/lib/units";

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ── Auth (Better Auth's core tables; see src/server/auth) ─────────────────────

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  /** The interface language, applied on every device the user logs in on. */
  locale: text().$type<Locale>().notNull().default("en"),
  /** The stitch names their patterns' rows are read and written in. */
  stitchTerminology: text().$type<Terminology>().notNull().default("us"),
  ...timestamps,
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    ...timestamps,
  },
  (table) => [index().on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    ...timestamps,
  },
  (table) => [index().on(table.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid().primaryKey().defaultRandom(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [index().on(table.identifier)],
);

// ── Tenancy ───────────────────────────────────────────────────────────────────

export const workspacePlan = pgEnum("workspace_plan", ["free"]);

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    /** ISO 4217 code. All money in the workspace is in this currency. */
    currency: text().$type<Currency>().notNull(),
    plan: workspacePlan().notNull().default("free"),
    /**
     * What an hour of the maker's work is worth, in minor units of the
     * currency: offers price their hours at it. Null until they set it.
     */
    hourlyRate: bigint({ mode: "number" }),
    /**
     * The percentage added to what materials cost in an offer's suggested
     * price, e.g. 25 for 25%.
     */
    materialsMarkup: numeric({ precision: 6, scale: 2 }).notNull().default("0"),
    ...timestamps,
  },
  (table) => [
    check("workspaces_hourly_rate_check", sql`${table.hourlyRate} >= 0`),
    check(
      "workspaces_materials_markup_check",
      sql`${table.materialsMarkup} >= 0`,
    ),
  ],
);

export const workspaceRole = pgEnum("workspace_role", ["owner"]);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: workspaceRole().notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index().on(table.userId),
  ],
);

// ── Inventory ─────────────────────────────────────────────────────────────────
//
// Category → Item → Variant. Records that history refers to (transactions,
// patterns, projects and their materials) can only be archived, never
// deleted: the tables holding that history reference them with the default
// `no action` foreign keys, so the database refuses the delete and the
// inventory module reports it (see docs/adr/0001-archive-vs-delete-by-foreign-keys.md).

export const categoryFieldKind = pgEnum("category_field_kind", [
  "text",
  "number",
]);

export const itemUnit = pgEnum("item_unit", itemUnits);

export const categories = pgTable(
  "inventory_categories",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /**
     * The low-stock threshold of the category's variants that set none of
     * their own, in each item's unit. Null for no alerts by default.
     */
    defaultLowStockThreshold: numeric({ precision: 14, scale: 3 }),
    /** Set while archived: hidden by default, kept for history. */
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [index().on(table.workspaceId)],
);

/** The details a category's items record per variant, e.g. Yarn: Color. */
export const categoryFields = pgTable(
  "inventory_category_fields",
  {
    id: uuid().primaryKey().defaultRandom(),
    categoryId: uuid()
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    name: text().notNull(),
    kind: categoryFieldKind().notNull(),
    /** Display order within the category, from 0. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [index().on(table.categoryId)],
);

export const items = pgTable(
  "inventory_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    categoryId: uuid()
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** What the item's stock is counted in. */
    unit: itemUnit().notNull(),
    /** Only for items counted in skeins. */
    gramsPerSkein: numeric({ precision: 10, scale: 2 }),
    /** Only for items counted in skeins. */
    metersPerSkein: numeric({ precision: 10, scale: 2 }),
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [index().on(table.workspaceId), index().on(table.categoryId)],
);

export const variants = pgTable(
  "inventory_variants",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    itemId: uuid()
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    /** Empty for the default variant of an item without variations. */
    name: text().notNull().default(""),
    /** The category's field values, by field id. Blank values are left out. */
    fieldValues: jsonb().$type<Record<string, string>>().notNull().default({}),
    /**
     * Alert when Available drops to or below this, in the item's unit. Null
     * to use the category's default.
     */
    lowStockThreshold: numeric({ precision: 14, scale: 3 }),
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [index().on(table.workspaceId), index().on(table.itemId)],
);

// ── Ledger ────────────────────────────────────────────────────────────────────
//
// Every change to a variant's stock is a transaction. On hand and the
// weighted-average unit cost are derived from the transactions whenever they
// are read, so editing or deleting one recalculates both.

/** See `src/lib/transaction-types.ts` for what each type records. */
export const transactionType = pgEnum(
  "ledger_transaction_type",
  transactionTypes,
);

export const transactions = pgTable(
  "ledger_transactions",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: transactionType().notNull(),
    /**
     * The variant whose stock changed. `no action`, so a variant with
     * transactions can only be archived (docs/adr/0001).
     */
    variantId: uuid().references(() => variants.id),
    /** The change to On hand, in the item's unit: negative for less stock. */
    quantity: numeric({ precision: 14, scale: 3 }),
    /** Money paid or received, in minor units of the workspace currency. */
    amount: bigint({ mode: "number" }),
    /** When it happened, as the user dates it. */
    date: date({ mode: "string" }).notNull(),
    note: text(),
    /**
     * For a consumption: the project that used the material; for a sale,
     * the project sold. `set null`: a deleted project's materials were
     * still used, so they stay off On hand, and its sale still earned.
     */
    projectId: uuid().references(() => projects.id, { onDelete: "set null" }),
    /**
     * For a sale: the offer the project sold was a piece of, if any. `no
     * action`, so an offer with sales can only be archived (docs/adr/0001).
     */
    offerId: uuid().references(() => offers.id),
    /** For a sale: who bought it; null when not given. */
    buyer: text(),
    /**
     * For a consumption: the variant's average unit cost when the project
     * was finished, in minor units (may have a fraction), frozen so later
     * purchases don't change what the project cost. `amount` is the total.
     */
    unitCost: numeric({ precision: 20, scale: 6 }),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.variantId),
    index().on(table.projectId),
    index().on(table.offerId),
    check(
      "ledger_transactions_purchase_check",
      sql`${table.type} <> 'purchase' or (${table.variantId} is not null and ${table.quantity} > 0 and ${table.amount} >= 0)`,
    ),
    check(
      "ledger_transactions_adjustment_check",
      sql`${table.type} <> 'adjustment' or (${table.variantId} is not null and ${table.quantity} <> 0 and ${table.amount} is null)`,
    ),
    // Compared as text: migrations run in one database transaction, and
    // Postgres refuses an enum value in the transaction that added it.
    check(
      "ledger_transactions_other_check",
      sql`${table.type}::text not in ('other_expense', 'other_income') or (${table.variantId} is null and ${table.quantity} is null and ${table.amount} > 0)`,
    ),
    check(
      "ledger_transactions_consumption_check",
      sql`${table.type}::text <> 'consumption' or (${table.variantId} is not null and ${table.quantity} < 0 and ${table.amount} >= 0 and ${table.unitCost} >= 0)`,
    ),
    // Only a consumption has a unit cost; a project or none.
    check(
      "ledger_transactions_unit_cost_check",
      sql`${table.type}::text = 'consumption' or ${table.unitCost} is null`,
    ),
    check(
      "ledger_transactions_sale_check",
      sql`${table.type}::text <> 'sale' or (${table.variantId} is null and ${table.quantity} is null and ${table.amount} is not null and ${table.amount} >= 0)`,
    ),
    // Only a sale has an offer and a buyer.
    check(
      "ledger_transactions_sale_fields_check",
      sql`${table.type}::text = 'sale' or (${table.offerId} is null and ${table.buyer} is null)`,
    ),
  ],
);

// ── Files ─────────────────────────────────────────────────────────────────────
//
// Uploaded files: a workspace's (pattern PDFs and images, later photos) or
// one user's own (their avatar). The bytes live in object storage
// (src/server/files); a row records a finished upload and who it belongs
// to, which is who may download it.

export const files = pgTable(
  "files",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Set for a workspace's file. */
    workspaceId: uuid().references(() => workspaces.id, {
      onDelete: "cascade",
    }),
    /** Set for a user's own file. */
    userId: uuid().references(() => users.id, { onDelete: "cascade" }),
    /**
     * Where the bytes are stored: `workspaces/<workspace id>/<uuid>`, or
     * `users/<user id>/<uuid>` for a user's own.
     */
    key: text().notNull().unique(),
    /** The file's name on the uploader's device, shown and downloaded as. */
    name: text().notNull(),
    /** As stored, e.g. application/pdf or image/jpeg. */
    contentType: text().notNull(),
    /** In bytes. */
    size: integer().notNull(),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.userId),
    check(
      "files_one_owner_check",
      sql`num_nonnulls(${table.workspaceId}, ${table.userId}) = 1`,
    ),
  ],
);

/**
 * The picture shown for a user: one of their own files. Picking another,
 * or removing it, deletes the stored file too.
 */
export const userAvatars = pgTable("user_avatars", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  fileId: uuid()
    .notNull()
    .unique("user_avatars_file_id_unique")
    .references(() => files.id, { onDelete: "cascade" }),
  ...timestamps,
});

// ── Patterns ──────────────────────────────────────────────────────────────────
//
// Blueprints for a piece. Projects and offers refer to patterns with
// `no action` foreign keys, so a pattern they use can only be archived
// (docs/adr/0001-archive-vs-delete-by-foreign-keys.md).

export const patternDifficulty = pgEnum(
  "pattern_difficulty",
  patternDifficulties,
);

export const patterns = pgTable(
  "patterns",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Null when not given. */
    difficulty: patternDifficulty(),
    /** How long one piece takes to make. Null when not given. */
    estimatedHours: numeric({ precision: 8, scale: 2 }),
    /** Free text: what it should look like, notes, gauge. */
    overview: text().notNull().default(""),
    /** Set while archived: hidden by default, kept for history. */
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [index().on(table.workspaceId)],
);

/**
 * Pages to open alongside a pattern, e.g. a video tutorial. Part of the
 * pattern, not history: they go with it, and are replaced as a whole when
 * it is saved.
 */
export const patternLinks = pgTable(
  "pattern_links",
  {
    id: uuid().primaryKey().defaultRandom(),
    patternId: uuid()
      .notNull()
      .references(() => patterns.id, { onDelete: "cascade" }),
    /** An http or https URL. */
    url: text().notNull(),
    /** Empty to show the URL's site instead. */
    label: text().notNull().default(""),
    /** Display order within the pattern, from 0. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [index().on(table.patternId)],
);

/**
 * PDFs and images attached to a pattern. Part of the pattern, not history:
 * removing one, or the pattern, deletes the stored file too. A pattern with
 * images has exactly one of them as its cover.
 */
export const patternAttachments = pgTable(
  "pattern_attachments",
  {
    fileId: uuid()
      .primaryKey()
      .references(() => files.id, { onDelete: "cascade" }),
    patternId: uuid()
      .notNull()
      .references(() => patterns.id, { onDelete: "cascade" }),
    /** Whether this image is the pattern's cover, shown in the list. */
    cover: boolean().notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index().on(table.patternId),
    uniqueIndex("pattern_attachments_one_cover_index")
      .on(table.patternId)
      .where(sql`${table.cover}`),
  ],
);

/**
 * The sections a pattern's written instructions are organised into, e.g.
 * Head, Body, Arm ×2. Part of the pattern, not history: projects will copy
 * them when they start.
 */
export const patternParts = pgTable(
  "pattern_parts",
  {
    id: uuid().primaryKey().defaultRandom(),
    patternId: uuid()
      .notNull()
      .references(() => patterns.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** How many of the part to make, e.g. 2 for a pair of arms. */
    repeatCount: integer().notNull().default(1),
    /** Display order within the pattern, from 0, without gaps. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [
    index().on(table.patternId),
    check("pattern_parts_repeat_count_check", sql`${table.repeatCount} >= 1`),
  ],
);

/** The rows or rounds of a part, numbered from 1 in `position` order. */
export const patternRows = pgTable(
  "pattern_rows",
  {
    id: uuid().primaryKey().defaultRandom(),
    partId: uuid()
      .notNull()
      .references(() => patternParts.id, { onDelete: "cascade" }),
    /** In standard notation, e.g. "6 sc in MR". */
    instruction: text().notNull(),
    /** The stitches the row should end with. Null when not given. */
    stitchCount: integer(),
    note: text().notNull().default(""),
    /** Display order within the part, from 0, without gaps: number - 1. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [
    index().on(table.partId),
    check("pattern_rows_stitch_count_check", sql`${table.stitchCount} >= 1`),
  ],
);

/**
 * What a pattern needs to be made, e.g. Color A – main, DK cotton, 100 g.
 * A slot names a kind of supply, not a colour: projects map each to the
 * variant they use. Part of the pattern, but history to the inventory: it
 * refers to its category and suggested item or variant with `no action`
 * foreign keys, so those can only be archived (docs/adr/0001).
 */
export const patternMaterialSlots = pgTable(
  "pattern_material_slots",
  {
    id: uuid().primaryKey().defaultRandom(),
    /**
     * Its pattern's. Deleting the workspace removes its slots directly, not
     * only through their patterns, so they are gone by the time the database
     * checks that nothing refers to its categories (docs/adr/0001).
     */
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    patternId: uuid()
      .notNull()
      .references(() => patterns.id, { onDelete: "cascade" }),
    /** e.g. Color A – main, or Safety eyes. */
    label: text().notNull(),
    /** The kind of supply it takes, e.g. Yarn. */
    categoryId: uuid()
      .notNull()
      .references(() => categories.id),
    /** e.g. DK cotton, or 10 mm. */
    description: text().notNull().default(""),
    /** How much one piece takes, in `unit`. */
    quantity: numeric({ precision: 14, scale: 3 }).notNull(),
    unit: itemUnit().notNull(),
    /** An item of the category that fits, if any. */
    suggestedItemId: uuid().references(() => items.id),
    /** A variant of the suggested item that fits, if any. */
    suggestedVariantId: uuid().references(() => variants.id),
    /** Display order within the pattern, from 0, without gaps. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.patternId),
    index().on(table.categoryId),
    index().on(table.suggestedItemId),
    index().on(table.suggestedVariantId),
    check("pattern_material_slots_quantity_check", sql`${table.quantity} > 0`),
    check(
      "pattern_material_slots_suggested_variant_check",
      sql`${table.suggestedVariantId} is null or ${table.suggestedItemId} is not null`,
    ),
  ],
);

// ── Projects ──────────────────────────────────────────────────────────────────
//
// The pieces being made, one piece each, tracked on the board. A project
// started from a pattern holds a snapshot of it (overview, parts, rows,
// links, attachments): copies the project owns, which later edits to the
// pattern never touch.

export const projectStatus = pgEnum("project_status", projectStatuses);

export const projects = pgTable(
  "projects",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Its board column. Only moves `canMove` allows change it. */
    status: projectStatus().notNull().default("wishlist"),
    /** When it last moved to another column; latest first in a column. */
    movedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /**
     * The pattern it was started from; null for freeform work. `no action`,
     * so a pattern a project was started from can only be archived
     * (docs/adr/0001).
     */
    patternId: uuid().references(() => patterns.id),
    /**
     * The offer it is a piece of, if any: once Done, it counts as that
     * offer's finished stock. `no action`, so an offer a project is linked
     * to can only be archived (docs/adr/0001).
     */
    offerId: uuid().references(() => offers.id),
    /** The pattern's overview, as it was when the project started. */
    overview: text().notNull().default(""),
    /** The maker's own: changes they made, and the like. */
    notes: text().notNull().default(""),
    /** Who it is made for, for a commission. Empty when not given. */
    clientName: text().notNull().default(""),
    dueDate: date({ mode: "string" }),
    /** Agreed with the client, in minor units of the workspace currency. */
    agreedPrice: bigint({ mode: "number" }),
    /**
     * Rows worked so far, counted by hand: the progress of a project
     * without written rows (one followed from a PDF or a video).
     */
    rowCounter: integer().notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.patternId),
    index().on(table.offerId),
    check("projects_agreed_price_check", sql`${table.agreedPrice} >= 0`),
    check("projects_row_counter_check", sql`${table.rowCounter} >= 0`),
  ],
);

/** The pattern's links, as they were when the project started. */
export const projectLinks = pgTable(
  "project_links",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    url: text().notNull(),
    label: text().notNull().default(""),
    /** Display order within the project, from 0. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [index().on(table.projectId)],
);

/**
 * Copies of the pattern's attachments, stored apart from them: removing
 * one from the pattern leaves the project's. Deleting the project deletes
 * these files too.
 */
export const projectAttachments = pgTable(
  "project_attachments",
  {
    fileId: uuid()
      .primaryKey()
      .references(() => files.id, { onDelete: "cascade" }),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Whether this image was the pattern's cover. */
    cover: boolean().notNull().default(false),
    /** Display order within the project, from 0: the pattern's. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [index().on(table.projectId)],
);

/**
 * The maker's own photos of the piece: progress shots and the finished
 * piece. One of them is the cover the board shows. Unlike its attachments,
 * a duplicated project doesn't copy them. Deleting the project deletes
 * these files too.
 */
export const projectPhotos = pgTable(
  "project_photos",
  {
    fileId: uuid()
      .primaryKey()
      .references(() => files.id, { onDelete: "cascade" }),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Whether this photo is the project's cover, shown on its card. */
    cover: boolean().notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index().on(table.projectId),
    uniqueIndex("project_photos_one_cover_index")
      .on(table.projectId)
      .where(sql`${table.cover}`),
  ],
);

/**
 * Part instances: one per piece of each pattern part to make, so a part
 * made twice (Arm ×2) becomes Arm #1 and Arm #2, each tracked on its own.
 */
export const projectParts = pgTable(
  "project_parts",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Which of the part's pieces it is, from 1; null for a part made once. */
    instance: integer(),
    /** Display order within the project, from 0, without gaps. */
    position: integer().notNull(),
    /** Whether every row is done. A done part has no bookmark. */
    done: boolean().notNull().default(false),
    /**
     * Where work stopped (see `src/lib/progress.ts`): the row's position,
     * and the stitch token's index in it, or null at the end of the row.
     * Both null when there is no bookmark.
     */
    bookmarkRow: integer(),
    bookmarkStitch: integer(),
    ...timestamps,
  },
  (table) => [
    index().on(table.projectId),
    check("project_parts_instance_check", sql`${table.instance} >= 1`),
    check("project_parts_bookmark_row_check", sql`${table.bookmarkRow} >= 0`),
    check(
      "project_parts_bookmark_stitch_check",
      sql`${table.bookmarkStitch} is null or (${table.bookmarkStitch} >= 0 and ${table.bookmarkRow} is not null)`,
    ),
    check(
      "project_parts_done_check",
      sql`not ${table.done} or ${table.bookmarkRow} is null`,
    ),
  ],
);

/** A part instance's rows, copied from the pattern's part. */
export const projectRows = pgTable(
  "project_rows",
  {
    id: uuid().primaryKey().defaultRandom(),
    partId: uuid()
      .notNull()
      .references(() => projectParts.id, { onDelete: "cascade" }),
    instruction: text().notNull(),
    stitchCount: integer(),
    note: text().notNull().default(""),
    /** Display order within the part, from 0, without gaps: number - 1. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [index().on(table.partId)],
);

/**
 * What a project is made of: each of its pattern's material slots, copied
 * when it starts (Color A – main, 100 grams), mapped to the variant used
 * this time (Green) with the quantity planned; and extras the pattern
 * doesn't list, which have a variant from the start.
 *
 * A material with a variant reserves that quantity of it while its project
 * is in a reserving status (`reservingStatuses`): Reserved and Available
 * are derived from these rows and the projects' statuses, so moving or
 * deleting a project reserves and releases with nothing else to keep in
 * step (docs/adr/0002). History to the inventory: it refers to its category
 * and variant with `no action` foreign keys (docs/adr/0001), and belongs
 * to the workspace directly so deleting the workspace removes it first.
 */
export const projectMaterials = pgTable(
  "project_materials",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** The slot's label, e.g. Color A – main; empty for an extra. */
    label: text().notNull().default(""),
    /** The kind of supply the slot takes; null for an extra. */
    categoryId: uuid().references(() => categories.id),
    /** The slot's, e.g. DK cotton. */
    description: text().notNull().default(""),
    /** What the pattern asks for one piece, in `slotUnit`; null for an extra. */
    slotQuantity: numeric({ precision: 14, scale: 3 }),
    slotUnit: itemUnit(),
    /** The variant used; null for a slot not mapped yet. */
    variantId: uuid().references(() => variants.id),
    /** Planned, in the variant's item's unit: set exactly with a variant. */
    quantity: numeric({ precision: 14, scale: 3 }),
    /** Display order within the project, from 0: slots first, then extras. */
    position: integer().notNull(),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.projectId),
    index().on(table.categoryId),
    index().on(table.variantId),
    check(
      "project_materials_quantity_check",
      sql`(${table.variantId} is null) = (${table.quantity} is null) and ${table.quantity} > 0`,
    ),
    check(
      "project_materials_slot_check",
      sql`(${table.categoryId} is null) = (${table.slotQuantity} is null)
        and (${table.categoryId} is null) = (${table.slotUnit} is null)
        and (${table.categoryId} is not null or ${table.variantId} is not null)`,
    ),
  ],
);

/**
 * Time a member worked on a project: one start and stop of the work timer,
 * or added by hand. A member's sessions never overlap, and only one of
 * them, the running timer, is open (no end yet).
 */
export const workSessions = pgTable(
  "work_sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    projectId: uuid()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Who worked. */
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    /** Null while the timer runs. */
    endedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.projectId),
    index().on(table.userId, table.startedAt),
    // One running timer per member.
    uniqueIndex("work_sessions_open_index")
      .on(table.userId)
      .where(sql`${table.endedAt} is null`),
    check(
      "work_sessions_duration_check",
      sql`${table.endedAt} is null or ${table.endedAt} >= ${table.startedAt}`,
    ),
  ],
);

// ── Offers ────────────────────────────────────────────────────────────────────
//
// The catalogue of what the maker sells. An offer's finished stock is never
// stored: it is the number of its linked projects in Done.

export const offers = pgTable(
  "offers",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text().notNull(),
    description: text().notNull().default(""),
    /**
     * The pattern its pieces are made from, if any. `no action`, so a
     * pattern an offer uses can only be archived (docs/adr/0001).
     */
    patternId: uuid().references(() => patterns.id),
    /**
     * What the maker asks for one piece, in minor units of the workspace
     * currency. Null until they set one.
     */
    listedPrice: bigint({ mode: "number" }),
    /**
     * The hourly rate its pieces are priced at instead of the workspace's,
     * in minor units. Null to use the workspace's.
     */
    hourlyRate: bigint({ mode: "number" }),
    /**
     * How long one piece takes, instead of the estimate from its pattern
     * and finished projects. Null to use the estimate.
     */
    estimatedHours: numeric({ precision: 8, scale: 2 }),
    /** Set while archived: hidden by default, kept for history. */
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.patternId),
    check("offers_listed_price_check", sql`${table.listedPrice} >= 0`),
    check("offers_hourly_rate_check", sql`${table.hourlyRate} >= 0`),
    check("offers_estimated_hours_check", sql`${table.estimatedHours} > 0`),
  ],
);

/**
 * Photos of the product, shown in the catalogue. One of them is the cover.
 * Deleting the offer deletes these files too.
 */
export const offerPhotos = pgTable(
  "offer_photos",
  {
    fileId: uuid()
      .primaryKey()
      .references(() => files.id, { onDelete: "cascade" }),
    offerId: uuid()
      .notNull()
      .references(() => offers.id, { onDelete: "cascade" }),
    /** Whether this photo is the offer's cover, shown in the catalogue. */
    cover: boolean().notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index().on(table.offerId),
    uniqueIndex("offer_photos_one_cover_index")
      .on(table.offerId)
      .where(sql`${table.cover}`),
  ],
);

// ── Notifications ─────────────────────────────────────────────────────────────
//
// In-app only. A notification stays open while what it reports holds, and is
// resolved (kept, but no longer listed) once it doesn't.

export const notificationKind = pgEnum("notification_kind", [
  "low_stock",
  "due_soon",
]);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: notificationKind().notNull(),
    /** For low stock: the variant running low. Not history: goes with it. */
    variantId: uuid().references(() => variants.id, { onDelete: "cascade" }),
    /** For due soon: the client order coming due. Goes with it. */
    projectId: uuid().references(() => projects.id, { onDelete: "cascade" }),
    /**
     * For due soon: the project's due date it was raised for. Once that
     * changes it is resolved, and raised anew should the new date be near.
     */
    dueDate: date({ mode: "string" }),
    /** Set once what it reports no longer holds, e.g. after a restock. */
    resolvedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index().on(table.workspaceId),
    index().on(table.projectId),
    // One open low-stock notification per variant.
    uniqueIndex("notifications_open_low_stock_index")
      .on(table.variantId)
      .where(sql`${table.kind} = 'low_stock' and ${table.resolvedAt} is null`),
    // One open due-soon notification per project. It names no kind but
    // low_stock: Postgres won't use an enum value in the transaction that
    // adds it, and migrations run in one.
    uniqueIndex("notifications_open_due_soon_index")
      .on(table.projectId)
      .where(
        sql`${table.projectId} is not null and ${table.resolvedAt} is null`,
      ),
    check(
      "notifications_low_stock_check",
      sql`${table.kind} <> 'low_stock' or ${table.variantId} is not null`,
    ),
    check(
      "notifications_due_soon_check",
      sql`${table.kind} = 'low_stock' or (${table.projectId} is not null and ${table.dueDate} is not null)`,
    ),
  ],
);

/** Who has read which notification: read state is each member's own. */
export const notificationReads = pgTable(
  "notification_reads",
  {
    notificationId: uuid()
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.notificationId, table.userId] }),
    index().on(table.userId),
  ],
);
