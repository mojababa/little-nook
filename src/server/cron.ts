import { createHash, timingSafeEqual } from "node:crypto";

// Scheduled jobs (see `crons` in vercel.json) run as GET requests to
// /api/cron/*. Vercel sends them with `Authorization: Bearer $CRON_SECRET`;
// anyone else can request those paths too, so each checks it.

/**
 * Whether a request with this `Authorization` header comes from the
 * scheduler, which knows `secret` (CRON_SECRET). While no secret is set,
 * none does.
 */
export function isCronRequest(
  authorization: string | null,
  secret: string | undefined,
): boolean {
  if (!secret || authorization === null) return false;
  // Compared as digests, which are the same length, in constant time.
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}
