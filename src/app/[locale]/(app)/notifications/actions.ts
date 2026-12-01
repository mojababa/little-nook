"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  markAllNotificationsRead,
  markNotificationRead,
} from "@/server/notifications/notifications";
import { requireWorkspaceContext } from "@/server/session";

// The notification list's server actions. Each checks the session; the
// notifications module keeps them to the user's workspace.

/**
 * Opens notification `id`: marks it read and goes to what it is about, the
 * variant running low.
 */
export async function openNotificationAction(form: FormData): Promise<void> {
  const ctx = await requireWorkspaceContext();
  const result = await markNotificationRead(ctx, String(form.get("id") ?? ""));
  // Refreshed too, so the bell's unread count follows.
  refresh();
  if (result.ok) redirect(`/inventory/variants/${result.value.variantId}`);
}

export async function markNotificationReadAction(
  form: FormData,
): Promise<void> {
  const ctx = await requireWorkspaceContext();
  await markNotificationRead(ctx, String(form.get("id") ?? ""));
  refresh();
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const ctx = await requireWorkspaceContext();
  await markAllNotificationsRead(ctx);
  refresh();
}
