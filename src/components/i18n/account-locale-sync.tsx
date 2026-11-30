import { getLocale } from "next-intl/server";

import { requireUser } from "@/server/session";

import { ApplyAccountLocale } from "./apply-account-locale";

/**
 * Renders the page again in the language saved on the logged-in user's
 * account when this device shows another one, e.g. after they changed it on
 * another device. Logging in already switches the device (src/server/auth),
 * so this only catches devices that stayed logged in. It reads the request,
 * so it must sit inside `<Suspense>`.
 */
export async function AccountLocaleSync() {
  const [user, locale] = await Promise.all([requireUser(), getLocale()]);
  if (user.locale === locale) return null;
  return <ApplyAccountLocale locale={user.locale} />;
}
