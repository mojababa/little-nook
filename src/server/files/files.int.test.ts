import { describe, expect } from "vitest";

import { createWorkspace, test } from "@tests/integration/fixtures";
import { createTestFileStore } from "@tests/integration/file-store";

import {
  fileDownloadUrl,
  prepareUpload,
  recordUpload,
  type StorageContext,
} from "./files";

const { store, put, get } = createTestFileStore();

async function workspace(): Promise<StorageContext> {
  return { ...(await createWorkspace()), files: store };
}

const pdf = "%PDF-1.4 a pattern";

/** Uploads `body` as `name` the way the browser does, and records it. */
async function upload(
  ctx: StorageContext,
  name: string,
  contentType: string,
  body: string,
) {
  const prepared = await prepareUpload(
    ctx,
    { name, contentType, size: body.length },
    ["pdf", "image"],
  );
  if (!prepared.ok) throw new Error(prepared.error);
  await put(prepared.value, body);
  const recorded = await recordUpload(
    ctx,
    ctx.db,
    { key: prepared.value.key, name },
    ["pdf", "image"],
  );
  if (!recorded.ok) throw new Error(recorded.error);
  return recorded.value;
}

describe("uploads", () => {
  test("stores an upload in the workspace and serves it back", async () => {
    const ctx = await workspace();
    const file = await upload(ctx, "Bunny.pdf", "application/pdf", pdf);
    expect(file).toMatchObject({
      name: "Bunny.pdf",
      kind: "pdf",
      size: pdf.length,
    });

    const url = await fileDownloadUrl(ctx, file.id, { download: false });
    expect(url).toBeDefined();
    const response = await get(url!);
    expect(await response.text()).toBe(pdf);
    expect(response.headers.get("content-disposition")).toContain(
      'filename="Bunny.pdf"',
    );
  });

  test("keeps each workspace's files under its own storage keys", async () => {
    const ctx = await workspace();
    const prepared = await prepareUpload(
      ctx,
      { name: "a.png", contentType: "image/png", size: 10 },
      ["image"],
    );
    expect(prepared.ok && prepared.value.key).toMatch(
      new RegExp(`^workspaces/${ctx.workspaceId}/[0-9a-f-]{36}$`),
    );
  });

  test("refuses files of another kind, or too big, before uploading", async () => {
    const ctx = await workspace();
    const ask = (contentType: string, size: number) =>
      prepareUpload(ctx, { name: "x", contentType, size }, ["image"]);

    expect(await ask("application/pdf", 10)).toEqual({
      ok: false,
      error: "unsupported-file-type",
    });
    expect(await ask("image/svg+xml", 10)).toEqual({
      ok: false,
      error: "unsupported-file-type",
    });
    expect(await ask("image/jpeg", 15 * 1024 * 1024 + 1)).toEqual({
      ok: false,
      error: "file-too-large",
    });
    expect(await ask("image/jpeg", 0)).toEqual({
      ok: false,
      error: "unsupported-file-type",
    });
  });

  test("records only uploads that arrived, once", async () => {
    const ctx = await workspace();
    const prepared = await prepareUpload(
      ctx,
      { name: "a.pdf", contentType: "application/pdf", size: pdf.length },
      ["pdf"],
    );
    if (!prepared.ok) throw new Error(prepared.error);
    const record = () =>
      recordUpload(ctx, ctx.db, { key: prepared.value.key, name: "a.pdf" }, [
        "pdf",
      ]);

    expect(await record()).toEqual({ ok: false, error: "upload-missing" });
    await put(prepared.value, pdf);
    expect((await record()).ok).toBe(true);
    expect(await record()).toEqual({ ok: false, error: "upload-missing" });
  });

  test("keeps the name's letters but not its folders", async () => {
    const ctx = await workspace();
    const file = await upload(
      ctx,
      "C:\\Shemes\\Šešir za zeku.pdf",
      "application/pdf",
      pdf,
    );
    expect(file.name).toBe("Šešir za zeku.pdf");
  });
});

describe("another workspace", () => {
  test("cannot get a download URL for a file", async () => {
    const owner = await workspace();
    const file = await upload(owner, "Bunny.pdf", "application/pdf", pdf);
    const stranger = await workspace();

    expect(
      await fileDownloadUrl(stranger, file.id, { download: false }),
    ).toBeUndefined();
    expect(
      await fileDownloadUrl(stranger, file.id, { download: true }),
    ).toBeUndefined();
  });

  test("cannot record an upload into its own workspace", async () => {
    const owner = await workspace();
    const prepared = await prepareUpload(
      owner,
      { name: "a.pdf", contentType: "application/pdf", size: pdf.length },
      ["pdf"],
    );
    if (!prepared.ok) throw new Error(prepared.error);
    await put(prepared.value, pdf);
    const stranger = await workspace();

    expect(
      await recordUpload(
        stranger,
        stranger.db,
        { key: prepared.value.key, name: "a.pdf" },
        ["pdf"],
      ),
    ).toEqual({ ok: false, error: "upload-missing" });
  });
});
