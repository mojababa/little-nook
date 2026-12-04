import { describe, expect } from "vitest";

import type { MemberContext } from "@/server/accounts/workspace-context";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";
import { createTestFileStore } from "@tests/integration/file-store";

import {
  fileDownloadUrl,
  prepareUpload,
  recordUpload,
  workspaceFiles,
  type StorageContext,
} from "./files";

const { store, put, get } = createTestFileStore();

type Ctx = StorageContext & MemberContext;

async function workspace(): Promise<Ctx> {
  return { ...(await addMember(await createWorkspace())), files: store };
}

const test = base.extend<{ ctx: Ctx }>({
  ctx: async ({}, provide) => {
    await provide(await workspace());
  },
});

const pdf = "%PDF-1.4 a pattern";

/** Uploads `body` as `name` the way the browser does, and records it. */
async function upload(
  ctx: Ctx,
  name: string,
  contentType: string,
  body: string,
) {
  const prepared = await prepareUpload(
    ctx,
    workspaceFiles(ctx),
    { name, contentType, size: body.length },
    ["pdf", "image"],
  );
  if (!prepared.ok) throw new Error(prepared.error);
  await put(prepared.value, body);
  const recorded = await recordUpload(
    ctx,
    workspaceFiles(ctx),
    { key: prepared.value.key, name },
    ["pdf", "image"],
  );
  if (!recorded.ok) throw new Error(recorded.error);
  return recorded.value;
}

describe("uploads", () => {
  test("stores an upload in the workspace and serves it back", async ({
    ctx,
  }) => {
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

  test("keeps each workspace's files under its own storage keys", async ({
    ctx,
  }) => {
    const prepared = await prepareUpload(
      ctx,
      workspaceFiles(ctx),
      { name: "a.png", contentType: "image/png", size: 10 },
      ["image"],
    );
    expect(prepared.ok && prepared.value.key).toMatch(
      new RegExp(`^workspaces/${ctx.workspaceId}/[0-9a-f-]{36}$`),
    );
  });

  test("refuses files of another kind, or too big, before uploading", async ({
    ctx,
  }) => {
    const ask = (contentType: string, size: number) =>
      prepareUpload(
        ctx,
        workspaceFiles(ctx),
        { name: "x", contentType, size },
        ["image"],
      );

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

  test("records only uploads that arrived, once", async ({ ctx }) => {
    const prepared = await prepareUpload(
      ctx,
      workspaceFiles(ctx),
      { name: "a.pdf", contentType: "application/pdf", size: pdf.length },
      ["pdf"],
    );
    if (!prepared.ok) throw new Error(prepared.error);
    const record = () =>
      recordUpload(
        ctx,
        workspaceFiles(ctx),
        { key: prepared.value.key, name: "a.pdf" },
        ["pdf"],
      );

    expect(await record()).toEqual({ ok: false, error: "upload-missing" });
    await put(prepared.value, pdf);
    const recorded = await record();
    if (!recorded.ok) throw new Error(recorded.error);
    expect(await record()).toEqual({ ok: false, error: "upload-missing" });

    // Recording it again for something that takes only images leaves it be.
    expect(
      await recordUpload(
        ctx,
        workspaceFiles(ctx),
        { key: prepared.value.key, name: "a.pdf" },
        ["image"],
      ),
    ).toEqual({ ok: false, error: "upload-missing" });
    const url = await fileDownloadUrl(ctx, recorded.value.id, {
      download: false,
    });
    expect((await get(url!)).status).toBe(200);
  });

  test("keeps the name's letters but not its folders", async ({ ctx }) => {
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
  test("cannot get a download URL for a file", async ({ ctx }) => {
    const owner = ctx;
    const file = await upload(owner, "Bunny.pdf", "application/pdf", pdf);
    const stranger = await workspace();

    expect(
      await fileDownloadUrl(stranger, file.id, { download: false }),
    ).toBeUndefined();
    expect(
      await fileDownloadUrl(stranger, file.id, { download: true }),
    ).toBeUndefined();
  });

  test("cannot record an upload into its own workspace", async ({ ctx }) => {
    const owner = ctx;
    const prepared = await prepareUpload(
      owner,
      workspaceFiles(owner),
      { name: "a.pdf", contentType: "application/pdf", size: pdf.length },
      ["pdf"],
    );
    if (!prepared.ok) throw new Error(prepared.error);
    await put(prepared.value, pdf);
    const stranger = await workspace();

    expect(
      await recordUpload(
        stranger,
        workspaceFiles(stranger),
        { key: prepared.value.key, name: "a.pdf" },
        ["pdf"],
      ),
    ).toEqual({ ok: false, error: "upload-missing" });
  });
});
