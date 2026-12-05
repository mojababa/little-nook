import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { MemberContext } from "@/server/accounts/workspace-context";
import { fileDownloadUrl, type StorageContext } from "@/server/files/files";

import {
  addPhoto,
  deletePhoto,
  preparePhotoUpload,
  setCoverPhoto,
} from "./photos";
import {
  createProject,
  deleteProject,
  duplicateProject,
  getBoard,
  getProject,
} from "./projects";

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

async function newProject(ctx: Ctx, name = "Bunny for Mila") {
  const created = await createProject(ctx, {
    name,
    patternId: "",
    clientName: "",
    dueDate: "",
    agreedPrice: "",
    notes: "",
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

/** Adds a photo named `name` to the project as the browser does. */
async function addPhotoNamed(ctx: Ctx, projectId: string, name: string) {
  const body = `jpeg bytes of ${name}`;
  const prepared = await preparePhotoUpload(ctx, projectId, {
    name,
    contentType: "image/jpeg",
    size: body.length,
  });
  if (!prepared.ok) throw new Error(prepared.error);
  await put(prepared.value, body);
  const added = await addPhoto(ctx, projectId, {
    key: prepared.value.key,
    name,
  });
  if (!added.ok) throw new Error(added.error);
  return { id: added.value.id, key: prepared.value.key };
}

/** The project's gallery: each photo's name, marked when it is the cover. */
const gallery = async (ctx: Ctx, projectId: string) =>
  (await getProject(ctx, projectId))!.photos.map(
    ({ name, cover }) => `${name}${cover ? " cover" : ""}`,
  );

describe("project photos", () => {
  test("a project holds several photos, in the order they were added, the first its cover", async ({
    ctx,
  }) => {
    const projectId = await newProject(ctx);
    await addPhotoNamed(ctx, projectId, "Head done.jpg");
    await addPhotoNamed(ctx, projectId, "Arms on.jpg");
    await addPhotoNamed(ctx, projectId, "Finished.jpg");

    expect(await gallery(ctx, projectId)).toEqual([
      "Head done.jpg cover",
      "Arms on.jpg",
      "Finished.jpg",
    ]);
  });

  test("any of them can be the cover, one at a time", async ({ ctx }) => {
    const projectId = await newProject(ctx);
    await addPhotoNamed(ctx, projectId, "Head done.jpg");
    const finished = await addPhotoNamed(ctx, projectId, "Finished.jpg");

    expect(await setCoverPhoto(ctx, finished.id)).toEqual({ ok: true });
    expect(await gallery(ctx, projectId)).toEqual([
      "Head done.jpg",
      "Finished.jpg cover",
    ]);
  });

  test("deleting one removes the stored file", async ({ ctx }) => {
    const projectId = await newProject(ctx);
    await addPhotoNamed(ctx, projectId, "Head done.jpg");
    const blurry = await addPhotoNamed(ctx, projectId, "Blurry.jpg");

    expect(await deletePhoto(ctx, blurry.id)).toEqual({ ok: true });
    expect(await gallery(ctx, projectId)).toEqual(["Head done.jpg cover"]);
    expect(await store.stat(blurry.key)).toBeUndefined();
    expect(
      await fileDownloadUrl(ctx, blurry.id, { download: false }),
    ).toBeUndefined();
    expect(await deletePhoto(ctx, blurry.id)).toEqual({
      ok: false,
      error: "not-found",
    });
  });

  test("deleting the cover makes the next photo the cover", async ({ ctx }) => {
    const projectId = await newProject(ctx);
    const head = await addPhotoNamed(ctx, projectId, "Head done.jpg");
    await addPhotoNamed(ctx, projectId, "Arms on.jpg");
    await addPhotoNamed(ctx, projectId, "Finished.jpg");

    await deletePhoto(ctx, head.id);
    expect(await gallery(ctx, projectId)).toEqual([
      "Arms on.jpg cover",
      "Finished.jpg",
    ]);
  });

  test("the board shows each project's cover", async ({ ctx }) => {
    const bunny = await newProject(ctx, "Bunny");
    await addPhotoNamed(ctx, bunny, "Head done.jpg");
    const finished = await addPhotoNamed(ctx, bunny, "Finished.jpg");
    await setCoverPhoto(ctx, finished.id);
    await newProject(ctx, "Bear");

    const { wishlist } = await getBoard(ctx);
    expect(wishlist.map(({ name, coverId }) => [name, coverId])).toEqual([
      ["Bear", null],
      ["Bunny", finished.id],
    ]);
  });

  test("deleting the project deletes its photos' stored files", async ({
    ctx,
  }) => {
    const projectId = await newProject(ctx);
    const photo = await addPhotoNamed(ctx, projectId, "Finished.jpg");

    expect(await deleteProject(ctx, projectId)).toEqual({ ok: true });
    expect(await store.stat(photo.key)).toBeUndefined();
    expect(
      await fileDownloadUrl(ctx, photo.id, { download: false }),
    ).toBeUndefined();
  });

  test("a duplicated project starts without the original's photos", async ({
    ctx,
  }) => {
    const projectId = await newProject(ctx);
    await addPhotoNamed(ctx, projectId, "Finished.jpg");

    const copy = await duplicateProject(ctx, projectId);
    if (!copy.ok) throw new Error(copy.error);
    expect(await gallery(ctx, copy.value.id)).toEqual([]);
  });

  test("are images only", async ({ ctx }) => {
    const projectId = await newProject(ctx);
    expect(
      await preparePhotoUpload(ctx, projectId, {
        name: "Chart.pdf",
        contentType: "application/pdf",
        size: 100,
      }),
    ).toEqual({ ok: false, error: "unsupported-file-type" });
  });

  test("photos added, or picked as cover, at the same time leave one cover", async ({
    ctx,
  }) => {
    const projectId = await newProject(ctx);
    const names = ["A.jpg", "B.jpg", "C.jpg", "D.jpg", "E.jpg"];
    const photos = await Promise.all(
      names.map((name) => addPhotoNamed(ctx, projectId, name)),
    );
    const covers = async () =>
      (await getProject(ctx, projectId))!.photos.filter(({ cover }) => cover);
    expect(await covers()).toHaveLength(1);

    const picked = await Promise.all(
      photos.map(({ id }) => setCoverPhoto(ctx, id)),
    );
    expect(picked.every(({ ok }) => ok)).toBe(true);
    expect(await covers()).toHaveLength(1);
  });
});

describe("another workspace", () => {
  test("cannot see, add to, change or delete a project's photos", async ({
    ctx,
  }) => {
    const projectId = await newProject(ctx);
    const head = await addPhotoNamed(ctx, projectId, "Head done.jpg");
    await addPhotoNamed(ctx, projectId, "Finished.jpg");
    const stranger = {
      ...(await addMember(await createWorkspace())),
      files: store,
    };

    expect(await getProject(stranger, projectId)).toBeUndefined();
    expect(
      await fileDownloadUrl(stranger, head.id, { download: false }),
    ).toBeUndefined();
    expect(
      await preparePhotoUpload(stranger, projectId, {
        name: "x.jpg",
        contentType: "image/jpeg",
        size: 3,
      }),
    ).toEqual({ ok: false, error: "not-found" });

    // Nor add one it uploaded for a project of its own.
    const theirs = await preparePhotoUpload(
      stranger,
      await newProject(stranger),
      { name: "y.jpg", contentType: "image/jpeg", size: 3 },
    );
    if (!theirs.ok) throw new Error(theirs.error);
    await put(theirs.value, "yyy");
    expect(
      await addPhoto(stranger, projectId, { key: theirs.value.key, name: "y" }),
    ).toEqual({ ok: false, error: "not-found" });

    expect(await setCoverPhoto(stranger, head.id)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await deletePhoto(stranger, head.id)).toEqual({
      ok: false,
      error: "not-found",
    });
    // Its board has only its own project, with no cover.
    expect(
      (await getBoard(stranger)).wishlist.map(({ coverId }) => coverId),
    ).toEqual([null]);
    expect(await store.stat(head.key)).toBeDefined();
    expect(await gallery(ctx, projectId)).toEqual([
      "Head done.jpg cover",
      "Finished.jpg",
    ]);
  });
});
