import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  notInArray,
  or,
} from "drizzle-orm";

import {
  categories,
  items,
  notificationReads,
  notifications,
  projects,
  variants,
} from "@/db/schema";
import { fromDecimal } from "@/lib/typed-numbers";
import type { ItemUnit } from "@/lib/units";
import type { MemberContext } from "@/server/accounts/workspace-context";
import type { WorkspaceContext } from "@/server/context";
import { lowStockOf } from "@/server/inventory/low-stock";
import { isId } from "@/server/inventory/values";
import { stockOf } from "@/server/ledger/stock";
import { err, ok, type Result } from "@/server/result";

// In-app notifications. A low-stock notification is open while its variant
// runs low (see ../inventory/low-stock.ts): there is at most one open per
// variant, and it resolves itself once the variant no longer runs low. A
// due-soon notification is open while a client order is coming due (see
// ./due-soon.ts). Only open ones are listed, and low-stock ones only while
// their variant isn't archived. Each member reads them on their own: what
// one has read stays unread for others.

export type Notification = LowStockNotification | DueSoonNotification;

type NotificationBase = {
  id: string;
  /** Whether the member it was listed for has read it. */
  read: boolean;
  createdAt: Date;
};

export type DueSoonNotification = NotificationBase & {
  kind: "due-soon";
  /** The project coming due. */
  project: {
    id: string;
    name: string;
    clientName: string;
    /** YYYY-MM-DD. */
    dueDate: string;
  };
};

export type LowStockNotification = NotificationBase & {
  kind: "low-stock";
  /** The variant running low, as it stands now. */
  variant: {
    id: string;
    /** Empty for the default variant of an item without variations. */
    name: string;
    itemId: string;
    itemName: string;
    unit: ItemUnit;
    available: number;
    /** The threshold that applies to it; null once it has none. */
    threshold: number | null;
  };
};

/**
 * Raises a low-stock notification for each of `variantIds` that runs low
 * and has none open, and resolves the open ones of those that don't. Run
 * after anything that changes their stock or threshold, once that change
 * is saved.
 *
 * Never throws: the change it follows went through, so failing it would
 * only invite the change again. A failure is logged, and the alerts catch
 * up on the variants' next change.
 */
export async function refreshLowStock(
  ctx: WorkspaceContext,
  variantIds: string[],
): Promise<void> {
  await bestEffort("low-stock", () => updateLowStock(ctx, variantIds));
}

async function updateLowStock(ctx: WorkspaceContext, variantIds: string[]) {
  if (!variantIds.length) return;
  await ctx.db.transaction(async (tx) => {
    const scope = { db: tx, workspaceId: ctx.workspaceId };
    // Refreshes of the same variants take turns, and wait for stock changes
    // in progress, so the last one to run sees the latest stock.
    const rows = await tx
      .select({
        id: variants.id,
        own: variants.lowStockThreshold,
        categoryDefault: categories.defaultLowStockThreshold,
      })
      .from(variants)
      .innerJoin(items, eq(items.id, variants.itemId))
      .innerJoin(categories, eq(categories.id, items.categoryId))
      .where(
        and(
          eq(variants.workspaceId, ctx.workspaceId),
          inArray(variants.id, variantIds),
        ),
      )
      .orderBy(variants.id)
      .for("no key update", { of: variants });
    const stock = await stockOf(
      scope,
      rows.map((row) => row.id),
    );
    const low = rows
      .filter(
        (row) =>
          lowStockOf(stock(row.id).available, {
            own: fromDecimal(row.own),
            categoryDefault: fromDecimal(row.categoryDefault),
          }).lowStock,
      )
      .map((row) => row.id);

    if (low.length) {
      await tx
        .insert(notifications)
        .values(
          low.map((variantId) => ({
            workspaceId: ctx.workspaceId,
            kind: "low_stock" as const,
            variantId,
          })),
        )
        .onConflictDoNothing();
    }
    await tx
      .update(notifications)
      .set({ resolvedAt: new Date() })
      .where(
        and(
          openLowStock(ctx),
          inArray(
            notifications.variantId,
            rows.map((row) => row.id),
          ),
          low.length ? notInArray(notifications.variantId, low) : undefined,
        ),
      );
  });
}

/**
 * Refreshes the low-stock notifications of a category's variants, e.g.
 * after its default threshold changed. Never throws, like refreshLowStock.
 */
export async function refreshCategoryLowStock(
  ctx: WorkspaceContext,
  categoryId: string,
): Promise<void> {
  await bestEffort("low-stock", async () => {
    const rows = await ctx.db
      .select({ id: variants.id })
      .from(variants)
      .innerJoin(items, eq(items.id, variants.itemId))
      .where(
        and(
          eq(items.workspaceId, ctx.workspaceId),
          eq(items.categoryId, categoryId),
        ),
      );
    await updateLowStock(
      ctx,
      rows.map((row) => row.id),
    );
  });
}

/**
 * Runs `update` of the `kind` notifications, logging instead of throwing
 * when it fails.
 */
export async function bestEffort(
  kind: string,
  update: () => Promise<void>,
): Promise<void> {
  try {
    await update();
  } catch (error) {
    console.error(`Updating ${kind} notifications failed`, error);
  }
}

/** The workspace's open notifications, newest first, as the member sees them. */
export async function listNotifications(
  ctx: MemberContext,
): Promise<Notification[]> {
  const rows = await ctx.db
    .select({
      id: notifications.id,
      readAt: notificationReads.readAt,
      createdAt: notifications.createdAt,
      dueDate: notifications.dueDate,
      variant: {
        id: variants.id,
        name: variants.name,
        own: variants.lowStockThreshold,
      },
      item: { id: items.id, name: items.name, unit: items.unit },
      categoryDefault: categories.defaultLowStockThreshold,
      project: {
        id: projects.id,
        name: projects.name,
        clientName: projects.clientName,
      },
    })
    .from(notifications)
    .leftJoin(variants, eq(variants.id, notifications.variantId))
    .leftJoin(items, eq(items.id, variants.itemId))
    .leftJoin(categories, eq(categories.id, items.categoryId))
    .leftJoin(projects, eq(projects.id, notifications.projectId))
    .leftJoin(notificationReads, readBy(ctx))
    .where(listed(ctx))
    .orderBy(desc(notifications.createdAt), desc(notifications.id));
  const stock = await stockOf(
    ctx,
    rows.flatMap((row) => (row.variant ? [row.variant.id] : [])),
  );
  return rows.flatMap((row): Notification[] => {
    const base = {
      id: row.id,
      read: row.readAt !== null,
      createdAt: row.createdAt,
    };
    if (row.project && row.dueDate) {
      return [
        {
          ...base,
          kind: "due-soon",
          project: { ...row.project, dueDate: row.dueDate },
        },
      ];
    }
    if (!row.variant || !row.item) return [];
    const { available } = stock(row.variant.id);
    return [
      {
        ...base,
        kind: "low-stock",
        variant: {
          id: row.variant.id,
          name: row.variant.name,
          itemId: row.item.id,
          itemName: row.item.name,
          unit: row.item.unit,
          available,
          threshold: lowStockOf(available, {
            own: fromDecimal(row.variant.own),
            categoryDefault: fromDecimal(row.categoryDefault),
          }).effectiveThreshold,
        },
      },
    ];
  });
}

/** How many of the workspace's listed notifications the member hasn't read. */
export async function unreadNotificationCount(
  ctx: MemberContext,
): Promise<number> {
  const [{ value }] = await ctx.db
    .select({ value: count() })
    .from(notifications)
    .leftJoin(variants, eq(variants.id, notifications.variantId))
    .leftJoin(items, eq(items.id, variants.itemId))
    .leftJoin(categories, eq(categories.id, items.categoryId))
    .leftJoin(notificationReads, readBy(ctx))
    .where(and(listed(ctx), isNull(notificationReads.readAt)));
  return value;
}

/** What a notification is about, to go to when it's opened. */
export type NotificationSubject = { variantId: string } | { projectId: string };

/**
 * Marks one of the workspace's notifications read by the member. Returns
 * what it is about, to go to: the variant running low, or the project
 * coming due.
 */
export async function markNotificationRead(
  ctx: MemberContext,
  id: string,
): Promise<Result<NotificationSubject, "not-found">> {
  if (!isId(id)) return err("not-found");
  const [notification] = await ctx.db
    .select({
      variantId: notifications.variantId,
      projectId: notifications.projectId,
    })
    .from(notifications)
    .where(
      and(
        eq(notifications.id, id),
        eq(notifications.workspaceId, ctx.workspaceId),
      ),
    );
  const subject: NotificationSubject | undefined = notification?.variantId
    ? { variantId: notification.variantId }
    : notification?.projectId
      ? { projectId: notification.projectId }
      : undefined;
  if (!subject) return err("not-found");
  await ctx.db
    .insert(notificationReads)
    .values({ notificationId: id, userId: ctx.userId })
    .onConflictDoNothing();
  return ok(subject);
}

/** Marks all of the workspace's listed notifications read by the member. */
export async function markAllNotificationsRead(
  ctx: MemberContext,
): Promise<void> {
  const unread = await ctx.db
    .select({ id: notifications.id })
    .from(notifications)
    .leftJoin(variants, eq(variants.id, notifications.variantId))
    .leftJoin(items, eq(items.id, variants.itemId))
    .leftJoin(categories, eq(categories.id, items.categoryId))
    .leftJoin(notificationReads, readBy(ctx))
    .where(and(listed(ctx), isNull(notificationReads.readAt)));
  if (!unread.length) return;
  await ctx.db
    .insert(notificationReads)
    .values(
      unread.map(({ id }) => ({ notificationId: id, userId: ctx.userId })),
    )
    .onConflictDoNothing();
}

/** The condition joining a notification to the member's read of it. */
function readBy(ctx: MemberContext) {
  return and(
    eq(notificationReads.notificationId, notifications.id),
    eq(notificationReads.userId, ctx.userId),
  );
}

/** The condition picking the workspace's open low-stock notifications. */
function openLowStock(ctx: WorkspaceContext) {
  return and(
    eq(notifications.workspaceId, ctx.workspaceId),
    eq(notifications.kind, "low_stock"),
    isNull(notifications.resolvedAt),
  );
}

/**
 * The condition picking the notifications the workspace is shown: open
 * ones, low-stock ones only about variants that aren't archived (nor their
 * item or category). Needs the variant, item and category left joined.
 */
function listed(ctx: WorkspaceContext) {
  return and(
    eq(notifications.workspaceId, ctx.workspaceId),
    isNull(notifications.resolvedAt),
    or(
      ne(notifications.kind, "low_stock"),
      and(
        isNull(variants.archivedAt),
        isNull(items.archivedAt),
        isNull(categories.archivedAt),
      ),
    ),
  );
}
