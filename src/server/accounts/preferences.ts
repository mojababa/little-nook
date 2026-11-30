import { eq } from "drizzle-orm";

import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { isLocale, type Locale } from "@/i18n/config";
import { err, ok, type Result } from "@/server/result";

/** The interface language saved on the user's account. */
export async function getUserLocale(db: Db, userId: string): Promise<Locale> {
  const [user] = await db
    .select({ locale: users.locale })
    .from(users)
    .where(eq(users.id, userId));
  return user.locale;
}

/** Saves the user's interface language, for every device they log in on. */
export async function setUserLocale(
  db: Db,
  input: { userId: string; locale: string },
): Promise<Result<undefined, "unsupported-locale">> {
  const { userId, locale } = input;
  if (!isLocale(locale)) return err("unsupported-locale");
  await db
    .update(users)
    .set({ locale, updatedAt: new Date() })
    .where(eq(users.id, userId));
  return ok();
}
