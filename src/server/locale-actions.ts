"use server";

import { cookies } from "next/headers";

import { getDb } from "@/db";
import { isLocale, localeCookie, type Locale } from "@/i18n/config";
import { setUserLocale } from "@/server/accounts/preferences";
import { currentUser, requireUser } from "@/server/session";

async function setLocaleCookie(locale: Locale) {
  (await cookies()).set(localeCookie.name, locale, localeCookie.options);
}

/**
 * The language picker: switches this device to `locale` and, when someone is
 * logged in, saves it on their account so their other devices follow. The
 * caller reloads the page to render it in the new language.
 */
export async function changeLocale(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  const user = await currentUser();
  if (user) await setUserLocale(getDb(), { userId: user.id, locale });
  await setLocaleCookie(locale);
}

/**
 * Switches this device to the language saved on the logged-in user's account,
 * when it was changed on another device since they logged in here.
 */
export async function applyAccountLocale(): Promise<void> {
  const user = await requireUser();
  await setLocaleCookie(user.locale);
}
