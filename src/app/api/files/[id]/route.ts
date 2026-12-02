import type { NextRequest } from "next/server";

import { getFileStore } from "@/server/files";
import { fileDownloadUrl } from "@/server/files/files";
import { requireWorkspaceContext } from "@/server/session";

/**
 * One of the workspace's files: redirects to a short-lived storage URL for
 * it, shown in the browser, or saved with `?download=1`. Pages link here
 * rather than to storage, so links in them don't expire. Not found for
 * other workspaces' files.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/api/files/[id]">,
) {
  const [ctx, { id }] = await Promise.all([requireWorkspaceContext(), params]);
  const url = await fileDownloadUrl({ ...ctx, files: getFileStore() }, id, {
    download: request.nextUrl.searchParams.get("download") === "1",
  });
  if (!url) return new Response("Not found", { status: 404 });
  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      // Storage URLs stay the same within the hour (see FileStore), so
      // browsers can reuse what they fetched.
      "Cache-Control": "private, max-age=300",
    },
  });
}
