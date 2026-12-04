import { eq } from "drizzle-orm";

import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { isLocale, type Locale } from "@/i18n/config";
import { isTerminology, type Terminology } from "@/lib/notation/terminology";
import type { UserContext } from "@/server/accounts/profile";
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

/** The stitch names the user reads and writes their patterns' rows in. */
export async function getStitchTerminology(
  ctx: UserContext,
): Promise<Terminology> {
  const [user] = await ctx.db
    .select({ terminology: users.stitchTerminology })
    .from(users)
    .where(eq(users.id, ctx.userId));
  return user.terminology;
}

/** Saves the stitch names the user reads and writes rows in: US or UK. */
export async function setStitchTerminology(
  ctx: UserContext,
  input: { terminology: string },
): Promise<Result<undefined, "unsupported-terminology">> {
  const { terminology } = input;
  if (!isTerminology(terminology)) return err("unsupported-terminology");
  await ctx.db
    .update(users)
    .set({ stitchTerminology: terminology, updatedAt: new Date() })
    .where(eq(users.id, ctx.userId));
  return ok();
}
