import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";

import { createDb } from "@/db/client";

import { testDatabaseUrl } from "./test-database-url";

/**
 * Stands in for the table that will hold history besides ledger
 * transactions, pattern material slots, projects and project materials
 * (offers) until it exists, which can refer to a category, item or pattern
 * directly.
 * Like them, it belongs to a workspace and refers to the records it uses with
 * `no action` foreign keys, which is what makes referenced records
 * undeletable. See `recordHistory` in ./fixtures.ts.
 */
const historyStandIn = sql`
  create table test_history (
    id serial primary key,
    workspace_id uuid not null references workspaces (id) on delete cascade,
    category_id uuid references inventory_categories (id),
    item_id uuid references inventory_items (id),
    variant_id uuid references inventory_variants (id),
    pattern_id uuid references patterns (id)
  )
`;

/** Runs once per `vitest` run: rebuilds the test database from the committed migrations. */
export default async function setup() {
  const db = createDb(testDatabaseUrl());
  try {
    await db.execute(sql`set client_min_messages = warning`);
    await db.execute(sql`drop schema if exists public cascade`);
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`create schema public`);
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.execute(historyStandIn);
  } finally {
    await db.$client.end();
  }
}
