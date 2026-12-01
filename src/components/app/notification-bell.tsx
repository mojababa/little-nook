import { Bell } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { getDb } from "@/db";
import { workspaceContextForUser } from "@/server/accounts/workspace-context";
import { unreadNotificationCount } from "@/server/notifications/notifications";
import { currentUser } from "@/server/session";

/**
 * The bell linking to the notifications, with how many are unread. The
 * count needs the session, so the bell prerenders without it.
 */
export function NotificationBell() {
  const t = useTranslations("Notifications");
  return (
    <Suspense fallback={<BellLink unread={0} label={t("open")} />}>
      <CountedBell />
    </Suspense>
  );
}

async function CountedBell() {
  const t = await getTranslations("Notifications");
  // The session gate redirects when there's no one to count for.
  const user = await currentUser();
  const ctx = user && (await workspaceContextForUser(getDb(), user.id));
  const unread = ctx ? await unreadNotificationCount(ctx) : 0;
  return (
    <BellLink
      unread={unread}
      label={unread ? t("unread", { count: unread }) : t("open")}
    />
  );
}

function BellLink({ unread, label }: { unread: number; label: string }) {
  return (
    <Link
      href="/notifications"
      className="relative inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <Bell className="size-5" aria-hidden />
      <span className="sr-only">{label}</span>
      {unread > 0 && (
        <span
          aria-hidden
          className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.65rem] leading-none font-semibold text-white"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
