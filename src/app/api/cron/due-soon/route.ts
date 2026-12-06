import type { NextRequest } from "next/server";

import { getDb } from "@/db";
import { isCronRequest } from "@/server/cron";
import { refreshDueSoonNotifications } from "@/server/notifications/due-soon";

/**
 * The daily job raising due-soon notifications as client orders' due dates
 * come near (and resolving those that no longer are), in every workspace.
 * Run by Vercel cron (vercel.json), which sends CRON_SECRET.
 */
export async function GET(request: NextRequest) {
  if (
    !isCronRequest(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return new Response("Unauthorized", { status: 401 });
  }
  await refreshDueSoonNotifications(getDb(), new Date());
  return Response.json({ ok: true });
}
