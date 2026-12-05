import type { Metadata } from "next";
import { useFormatter, useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import {
  listNotifications,
  type Notification,
} from "@/server/notifications/notifications";
import { requireWorkspaceContext } from "@/server/session";

import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
  openNotificationAction,
} from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Notifications");
  return { title: t("title") };
}

export default function NotificationsPage() {
  const t = useTranslations("Notifications");
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <Suspense>
        <Notifications />
      </Suspense>
    </main>
  );
}

async function Notifications() {
  const [t, ctx] = await Promise.all([
    getTranslations("Notifications"),
    requireWorkspaceContext(),
  ]);
  const notifications = await listNotifications(ctx);
  if (!notifications.length) {
    return <p className="text-muted-foreground">{t("empty")}</p>;
  }

  return (
    <>
      {notifications.some((notification) => !notification.read) && (
        <form action={markAllNotificationsReadAction}>
          <Button type="submit" variant="outline">
            {t("markAllRead")}
          </Button>
        </form>
      )}
      <ul className="flex flex-col divide-y rounded-lg border">
        {notifications.map((notification) => (
          <NotificationEntry
            key={notification.id}
            notification={notification}
          />
        ))}
      </ul>
    </>
  );
}

/**
 * A low-stock notification: opening it marks it read and goes to the
 * variant running low.
 */
function NotificationEntry({ notification }: { notification: Notification }) {
  const t = useTranslations();
  const format = useFormatter();
  const { variant } = notification;
  const quantity = (count: number) =>
    t(`Inventory.units.${variant.unit}`, { count });
  const name = variant.name
    ? `${variant.itemName} · ${variant.name}`
    : variant.itemName;

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-4">
      <div className="flex flex-col gap-1">
        <form action={openNotificationAction}>
          <input type="hidden" name="id" value={notification.id} />
          <button
            type="submit"
            className={`text-left underline-offset-4 hover:underline ${notification.read ? "" : "font-semibold"}`}
          >
            {t("Notifications.lowStock", { name })}
          </button>
        </form>
        <span className="text-sm">
          {variant.threshold === null
            ? t("Inventory.available", {
                quantity: quantity(variant.available),
              })
            : t("Notifications.left", {
                quantity: quantity(variant.available),
                threshold: quantity(variant.threshold),
              })}
        </span>
        <span className="text-xs text-muted-foreground">
          {!notification.read && (
            <span className="font-medium text-destructive">
              {t("Notifications.new")} ·{" "}
            </span>
          )}
          {format.dateTime(notification.createdAt, {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </span>
      </div>
      {!notification.read && (
        <form action={markNotificationReadAction}>
          <input type="hidden" name="id" value={notification.id} />
          <Button type="submit" variant="ghost" size="sm">
            {t("Notifications.markRead")}
          </Button>
        </form>
      )}
    </li>
  );
}
