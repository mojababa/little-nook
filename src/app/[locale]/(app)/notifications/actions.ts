"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  markAllNotificationsRead,
  markNotificationRead,
} from "@/server/notifications/notifications";
import { requireWorkspaceContext } from "@/server/session";

// The notification list's server actions: each checks the session and calls
// the notifications module, which keeps them to the user's workspace. The
// page is refreshed too, so the bell's unread count follows.

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

/**
 * Opens notification `id`: marks it read and goes to what it is about, the
 * variant running low.
 */
export async function openNotificationAction(form: FormData): Promise<void> {
  const ctx = await requireWorkspaceContext();
  const result = await markNotificationRead(ctx, text(form, "id"));
  refresh();
  if (result.ok) redirect(`/inventory/variants/${result.value.variantId}`);
}

/** Marks notification `id` read, staying on the list. */
export async function markNotificationReadAction(
  form: FormData,
): Promise<void> {
  const ctx = await requireWorkspaceContext();
  await markNotificationRead(ctx, text(form, "id"));
  refresh();
}

/** Marks every notification read. */
export async function markAllNotificationsReadAction(): Promise<void> {
  const ctx = await requireWorkspaceContext();
  await markAllNotificationsRead(ctx);
  refresh();
}
