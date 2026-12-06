import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { MemberContext } from "@/server/accounts/workspace-context";
import type { StorageContext } from "@/server/files/files";
import { fileDownloadUrl } from "@/server/files/files";
import { createOffer } from "@/server/offers/offers";

import {
  attachUpload,
  getAttachments,
  prepareAttachmentUpload,
  removeAttachment,
  setCover,
} from "./attachments";
import { browsePatterns } from "./browse";
import { createPattern, deletePattern } from "./patterns";

const { store, put } = createTestFileStore();

type Ctx = StorageContext & MemberContext;

const test = base.extend<{ ctx: Ctx }>({
  ctx: async ({}, provide) => {
    await provide({
      ...(await addMember(await createWorkspace())),
      files: store,
    });
  },
});

async function newPattern(ctx: Ctx, name = "Sleepy bunny") {
  const created = await createPattern(ctx, {
    name,
    difficulty: "",
    estimatedHours: "",
    overview: "",
    links: [],
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

const types = { pdf: "application/pdf", png: "image/png" } as const;

/** Attaches a file named `name` to the pattern as the browser does. */
async function attach(
  ctx: Ctx,
  patternId: string,
  name: string,
  type: keyof typeof types,
) {
  const body = `${type} bytes of ${name}`;
  const prepared = await prepareAttachmentUpload(ctx, patternId, {
    name,
    contentType: types[type],
    size: body.length,
  });
  if (!prepared.ok) throw new Error(prepared.error);
  await put(prepared.value, body);
  const attached = await attachUpload(ctx, patternId, {
    key: prepared.value.key,
    name,
  });
  if (!attached.ok) throw new Error(attached.error);
  return { id: attached.value.id, key: prepared.value.key };
}

const listed = async (ctx: Ctx, patternId: string) =>
  (await getAttachments(ctx, patternId)).map(
    ({ name, kind, cover }) => `${name} ${kind}${cover ? " cover" : ""}`,
  );

describe("attachments", () => {
  test("a pattern holds several PDFs and images, in the order they were attached", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    await attach(ctx, patternId, "Chart.pdf", "pdf");
    await attach(ctx, patternId, "Front.png", "png");
    await attach(ctx, patternId, "Notes.pdf", "pdf");
    await attach(ctx, patternId, "Back.png", "png");

    expect(await listed(ctx, patternId)).toEqual([
      "Chart.pdf pdf",
      "Front.png image cover",
      "Notes.pdf pdf",
      "Back.png image",
    ]);
  });

  test("any of its images can be the cover, but not a PDF", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const chart = await attach(ctx, patternId, "Chart.pdf", "pdf");
    await attach(ctx, patternId, "Front.png", "png");
    const back = await attach(ctx, patternId, "Back.png", "png");

    expect(await setCover(ctx, back.id)).toEqual({ ok: true });
    expect(await listed(ctx, patternId)).toEqual([
      "Chart.pdf pdf",
      "Front.png image",
      "Back.png image cover",
    ]);
    expect(await setCover(ctx, chart.id)).toEqual({
      ok: false,
      error: "not-an-image",
    });
  });

  test("images attached, or picked as cover, at the same time leave one cover", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const names = ["A.png", "B.png", "C.png", "D.png", "E.png"];
    const images = await Promise.all(
      names.map((name) => attach(ctx, patternId, name, "png")),
    );
    const covers = async () =>
      (await getAttachments(ctx, patternId)).filter(({ cover }) => cover);
    expect(await covers()).toHaveLength(1);

    const picked = await Promise.all(images.map(({ id }) => setCover(ctx, id)));
    expect(picked.every(({ ok }) => ok)).toBe(true);
    expect(await covers()).toHaveLength(1);
  });

  test("removing one deletes the stored file", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const chart = await attach(ctx, patternId, "Chart.pdf", "pdf");
    await attach(ctx, patternId, "Notes.pdf", "pdf");

    expect(await removeAttachment(ctx, chart.id)).toEqual({ ok: true });
    expect(await listed(ctx, patternId)).toEqual(["Notes.pdf pdf"]);
    expect(await store.stat(chart.key)).toBeUndefined();
    expect(
      await fileDownloadUrl(ctx, chart.id, { download: false }),
    ).toBeUndefined();
    expect(await removeAttachment(ctx, chart.id)).toEqual({
      ok: false,
      error: "not-found",
    });
  });

  test("removing the cover makes the next image the cover", async ({ ctx }) => {
    const patternId = await newPattern(ctx);
    const front = await attach(ctx, patternId, "Front.png", "png");
    await attach(ctx, patternId, "Chart.pdf", "pdf");
    await attach(ctx, patternId, "Back.png", "png");

    await removeAttachment(ctx, front.id);
    expect(await listed(ctx, patternId)).toEqual([
      "Chart.pdf pdf",
      "Back.png image cover",
    ]);
  });

  test("the pattern list shows each pattern's cover and finds those with PDFs", async ({
    ctx,
  }) => {
    const bunny = await newPattern(ctx, "Bunny");
    const front = await attach(ctx, bunny, "Front.png", "png");
    const bear = await newPattern(ctx, "Bear");
    await attach(ctx, bear, "Bear.pdf", "pdf");

    const all = await browsePatterns(ctx);
    expect(all.map(({ name, coverId }) => [name, coverId])).toEqual([
      ["Bear", null],
      ["Bunny", front.id],
    ]);
    const withPdfs = await browsePatterns(ctx, { contentType: "pdf" });
    expect(withPdfs.map(({ name, contents }) => [name, contents])).toEqual([
      ["Bear", ["pdf"]],
    ]);
  });

  test("deleting the pattern deletes its stored files, unless the delete is refused", async ({
    ctx,
  }) => {
    const kept = await newPattern(ctx, "Kept");
    const keptFile = await attach(ctx, kept, "Kept.pdf", "pdf");
    await createOffer(ctx, {
      name: "Kept",
      description: "",
      patternId: kept,
      listedPrice: "",
      hourlyRate: "",
      estimatedHours: "",
    });
    expect(await deletePattern(ctx, kept)).toEqual({
      ok: false,
      error: "in-history",
    });
    expect(await store.stat(keptFile.key)).toBeDefined();

    const gone = await newPattern(ctx, "Gone");
    const goneFile = await attach(ctx, gone, "Gone.pdf", "pdf");
    expect(await deletePattern(ctx, gone)).toEqual({ ok: true });
    expect(await store.stat(goneFile.key)).toBeUndefined();
    expect(
      await fileDownloadUrl(ctx, goneFile.id, { download: false }),
    ).toBeUndefined();
  });
});

describe("another workspace", () => {
  test("cannot attach to, change or remove a pattern's files", async ({
    ctx,
  }) => {
    const patternId = await newPattern(ctx);
    const front = await attach(ctx, patternId, "Front.png", "png");
    await attach(ctx, patternId, "Back.png", "png");
    const stranger = {
      ...(await addMember(await createWorkspace())),
      files: store,
    };

    expect(
      await prepareAttachmentUpload(stranger, patternId, {
        name: "x.png",
        contentType: "image/png",
        size: 3,
      }),
    ).toEqual({ ok: false, error: "not-found" });
    expect(await getAttachments(stranger, patternId)).toEqual([]);
    expect(await removeAttachment(stranger, front.id)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await setCover(stranger, front.id)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await listed(ctx, patternId)).toEqual([
      "Front.png image cover",
      "Back.png image",
    ]);
  });
});
