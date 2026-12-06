import { TransactionRollbackError } from "drizzle-orm";
import { describe, expect, vi } from "vitest";

import { createDb } from "@/db/client";
import { notifications } from "@/db/schema";
import {
  addMember,
  createWorkspace,
  test as workspaceTest,
  testDb,
} from "@tests/integration/fixtures";
import { testDatabaseUrl } from "@tests/integration/test-database-url";
import type { MemberContext } from "@/server/accounts/workspace-context";
import type { WorkspaceContext } from "@/server/context";
import { createCategory, updateCategory } from "@/server/inventory/categories";
import { archiveItem, createItem, restoreItem } from "@/server/inventory/items";
import { addVariant, setLowStockThreshold } from "@/server/inventory/variants";
import {
  deleteTransaction,
  recordAdjustment,
  recordCount,
  recordPurchase,
  updateTransaction,
} from "@/server/ledger/transactions";

import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  unreadNotificationCount,
} from "./notifications";

// Read state is each member's own: tests act as a member of the workspace.
const test = workspaceTest.extend<{ maker: MemberContext }>({
  maker: async ({ ctx }, provide) => {
    await provide(await addMember(ctx));
  },
});

/** A yarn without variations, alerting at `threshold` skeins: its ids. */
async function yarn(ctx: WorkspaceContext, threshold: string) {
  const category = await createCategory(ctx, { name: "Yarn", fields: [] });
  if (!category.ok) throw new Error(category.error);
  const item = await createItem(ctx, {
    categoryId: category.value.id,
    name: "Cotton Gold",
    unit: "skein",
  });
  if (!item.ok) throw new Error(item.error);
  const set = await setLowStockThreshold(ctx, {
    id: item.value.variantId,
    threshold,
  });
  if (!set.ok) throw new Error(set.error);
  return {
    categoryId: category.value.id,
    itemId: item.value.id,
    variantId: item.value.variantId,
  };
}

async function restock(
  ctx: WorkspaceContext,
  variantId: string,
  quantity: string,
) {
  const result = await recordPurchase(ctx, {
    variantId,
    quantity,
    totalPrice: "10",
    date: "2026-11-02",
  });
  if (!result.ok) throw new Error(result.error);
  return result.value.id;
}

async function adjust(
  ctx: WorkspaceContext,
  variantId: string,
  quantity: string,
) {
  const result = await recordAdjustment(ctx, {
    variantId,
    quantity,
    date: "2026-11-03",
  });
  if (!result.ok) throw new Error(result.error);
  return result.value.id;
}

/** The variants the workspace is told run low, as the list shows them. */
async function lowStockAlerts(ctx: MemberContext) {
  const listed = await listNotifications(ctx);
  return listed.flatMap((notification) =>
    notification.kind === "low-stock" ? [notification.variant.id] : [],
  );
}

describe("low-stock notifications", () => {
  test("are raised when Available drops to the threshold", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "5");
    expect(await lowStockAlerts(ctx)).toEqual([]);

    await adjust(ctx, ids.variantId, "-3");

    const [notification] = await listNotifications(ctx);
    expect(notification).toMatchObject({
      kind: "low-stock",
      read: false,
      variant: {
        id: ids.variantId,
        name: "",
        itemName: "Cotton Gold",
        unit: "skein",
        available: 2,
        threshold: 2,
      },
    });
    expect(await unreadNotificationCount(ctx)).toBe(1);
  });

  test("are raised once per variant, however often it drops further", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "5");

    await adjust(ctx, ids.variantId, "-3");
    await adjust(ctx, ids.variantId, "-1");
    await recordCount(ctx, {
      variantId: ids.variantId,
      counted: "0",
      date: "2026-11-04",
    });

    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);
    expect(await unreadNotificationCount(ctx)).toBe(1);
  });

  test("resolve themselves once a restock lifts Available above the threshold", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "1");
    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);

    await restock(ctx, ids.variantId, "1");
    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);

    await restock(ctx, ids.variantId, "0.5");
    expect(await lowStockAlerts(ctx)).toEqual([]);
    expect(await unreadNotificationCount(ctx)).toBe(0);
  });

  test("are raised anew, unread, when the variant runs low again", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "1");
    const [first] = await listNotifications(ctx);
    await markNotificationRead(ctx, first.id);
    await restock(ctx, ids.variantId, "5");

    await adjust(ctx, ids.variantId, "-5");

    const [again] = await listNotifications(ctx);
    expect(again.id).not.toBe(first.id);
    expect(again.read).toBe(false);
  });

  test("follow a transaction being corrected or deleted", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "5");
    const used = await adjust(ctx, ids.variantId, "-1");

    await updateTransaction(ctx, {
      id: used,
      quantity: "-4",
      date: "2026-11-03",
    });
    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);

    await deleteTransaction(ctx, used);
    expect(await lowStockAlerts(ctx)).toEqual([]);
  });

  test("follow the variant's threshold being set or cleared", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "5");

    await setLowStockThreshold(ctx, { id: ids.variantId, threshold: "5" });
    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);

    await setLowStockThreshold(ctx, { id: ids.variantId, threshold: "" });
    expect(await lowStockAlerts(ctx)).toEqual([]);
  });

  test("follow the category's default threshold for variants that inherit it", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "");
    const red = await addVariant(ctx, { itemId: ids.itemId, name: "Red" });
    if (!red.ok) throw new Error(red.error);
    await setLowStockThreshold(ctx, { id: red.value.id, threshold: "1" });
    await restock(ctx, ids.variantId, "3");
    await restock(ctx, red.value.id, "3");

    await updateCategory(ctx, {
      id: ids.categoryId,
      name: "Yarn",
      fields: [],
      defaultLowStockThreshold: "4",
    });

    // Red keeps its own threshold of 1.
    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);
  });

  test("are raised for a new variant that starts at or below its category's default", async ({
    maker: ctx,
  }) => {
    const category = await createCategory(ctx, {
      name: "Safety eyes",
      fields: [],
      defaultLowStockThreshold: "0",
    });
    if (!category.ok) throw new Error(category.error);

    const item = await createItem(ctx, {
      categoryId: category.value.id,
      name: "Eyes 10 mm",
      unit: "piece",
    });
    if (!item.ok) throw new Error(item.error);
    const black = await addVariant(ctx, {
      itemId: item.value.id,
      name: "Black",
    });
    if (!black.ok) throw new Error(black.error);

    expect((await lowStockAlerts(ctx)).sort()).toEqual(
      [item.value.variantId, black.value.id].sort(),
    );
  });

  test("aren't raised for a variant without any threshold", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "");

    await restock(ctx, ids.variantId, "1");
    await adjust(ctx, ids.variantId, "-1");

    expect(await lowStockAlerts(ctx)).toEqual([]);
  });

  test("once read, stay listed but no longer count as unread", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "1");
    const [notification] = await listNotifications(ctx);

    const result = await markNotificationRead(ctx, notification.id);

    expect(result).toEqual({ ok: true, value: { variantId: ids.variantId } });
    expect(await listNotifications(ctx)).toMatchObject([{ read: true }]);
    expect(await unreadNotificationCount(ctx)).toBe(0);
  });

  test("can all be marked read at once", async ({ maker: ctx }) => {
    const ids = await yarn(ctx, "2");
    const red = await addVariant(ctx, { itemId: ids.itemId, name: "Red" });
    if (!red.ok) throw new Error(red.error);
    await restock(ctx, ids.variantId, "1");
    await restock(ctx, red.value.id, "0.5");
    await setLowStockThreshold(ctx, { id: red.value.id, threshold: "1" });
    expect(await unreadNotificationCount(ctx)).toBe(2);

    await markAllNotificationsRead(ctx);

    expect(await unreadNotificationCount(ctx)).toBe(0);
  });

  test("are hidden while the variant or its item is archived", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "1");

    await archiveItem(ctx, ids.itemId);
    expect(await lowStockAlerts(ctx)).toEqual([]);
    expect(await unreadNotificationCount(ctx)).toBe(0);

    await restoreItem(ctx, ids.itemId);
    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);
  });

  test("are read by each member on their own", async ({ maker: ctx }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "1");
    const [notification] = await listNotifications(ctx);
    const partner = await addMember(ctx);

    await markNotificationRead(ctx, notification.id);

    expect(await unreadNotificationCount(ctx)).toBe(0);
    expect(await unreadNotificationCount(partner)).toBe(1);
    expect(await listNotifications(partner)).toMatchObject([{ read: false }]);

    await markAllNotificationsRead(partner);
    await adjust(ctx, ids.variantId, "-1");
    expect(await unreadNotificationCount(partner)).toBe(0);
  });

  test("failing to update doesn't fail the stock change, and catch up on the next one", async ({
    maker: ctx,
  }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "5");
    // Another transaction holds an open alert for the variant, so raising
    // one waits on it, and gives up after lock_timeout.
    const url = new URL(testDatabaseUrl());
    url.searchParams.set("lock_timeout", "200");
    const impatient = { ...ctx, db: createDb(url.toString()) };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    let used: unknown;
    let errorsLogged = 0;
    try {
      await testDb()
        .transaction(async (tx) => {
          await tx.insert(notifications).values({
            workspaceId: ctx.workspaceId,
            kind: "low_stock",
            variantId: ids.variantId,
          });
          used = await recordAdjustment(impatient, {
            variantId: ids.variantId,
            quantity: "-4",
            date: "2026-11-03",
          }).catch((error: unknown) => error);
          tx.rollback();
        })
        .catch((error: unknown) => {
          if (!(error instanceof TransactionRollbackError)) throw error;
        });
    } finally {
      errorsLogged = logged.mock.calls.length;
      logged.mockRestore();
      await impatient.db.$client.end();
    }
    expect(used).toMatchObject({ ok: true });
    expect(errorsLogged).toBe(1);
    expect(await lowStockAlerts(ctx)).toEqual([]);

    await adjust(ctx, ids.variantId, "-1");
    expect(await lowStockAlerts(ctx)).toEqual([ids.variantId]);
  });

  test("belong to their workspace", async ({ maker: ctx }) => {
    const ids = await yarn(ctx, "2");
    await restock(ctx, ids.variantId, "1");
    const [notification] = await listNotifications(ctx);
    const other = await addMember(await createWorkspace());

    expect(await listNotifications(other)).toEqual([]);
    expect(await unreadNotificationCount(other)).toBe(0);
    expect(await markNotificationRead(other, notification.id)).toEqual({
      ok: false,
      error: "not-found",
    });
    await markAllNotificationsRead(other);
    expect(await unreadNotificationCount(ctx)).toBe(1);
  });
});
