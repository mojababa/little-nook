import { getLocalFileStore } from "@/server/files";

// The local stand-in for R2 (src/server/files/store.ts): uploads to and
// downloads from the signed URLs it hands out. Not found when files are
// kept in R2.

const notFound = () => new Response("Not found", { status: 404 });

export async function PUT(request: Request) {
  return (await getLocalFileStore()?.receive(request)) ?? notFound();
}

export async function GET(request: Request) {
  return (await getLocalFileStore()?.serve(request)) ?? notFound();
}
