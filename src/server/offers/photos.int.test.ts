import { describe, expect } from "vitest";

import { createTestFileStore } from "@tests/integration/file-store";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";

import type { MemberContext } from "@/server/accounts/workspace-context";

import { fileDownloadUrl, type StorageContext } from "@/server/files/files";

import { browseOffers } from "./browse";
import { createOffer, deleteOffer, getOffer } from "./offers";
import {
  addOfferPhoto,
  deleteOfferPhoto,
  prepareOfferPhotoUpload,
  setOfferCoverPhoto,
} from "./photos";

const { store, put } = createTestFileStore();

const test = base.extend<{ ctx: StorageContext & MemberContext }>({
  ctx: async ({}, provide) => {
    await provide({
      ...(await addMember(await createWorkspace())),
      files: store,
    });
  },
});

async function newOffer(ctx: StorageContext, name = "Sleepy bunny") {
  const created = await createOffer(ctx, {
    name,
    description: "",
    patternId: "",
    listedPrice: "",
    hourlyRate: "",
    estimatedHours: "",
  });
  if (!created.ok) throw new Error(created.error);
  return created.value.id;
}

/** Adds a photo named `name` to the offer as the browser does. */
async function addPhotoNamed(
  ctx: StorageContext,
  offerId: string,
  name: string,
) {
  const body = `jpeg bytes of ${name}`;
  const prepared = await prepareOfferPhotoUpload(ctx, offerId, {
    name,
    contentType: "image/jpeg",
    size: body.length,
  });
  if (!prepared.ok) throw new Error(prepared.error);
  await put(prepared.value, body);
  const added = await addOfferPhoto(ctx, offerId, {
    key: prepared.value.key,
    name,
  });
  if (!added.ok) throw new Error(added.error);
  return { id: added.value.id, key: prepared.value.key };
}

/** The offer's photos: each one's name, marked when it is the cover. */
const gallery = async (ctx: StorageContext, offerId: string) =>
  (await getOffer(ctx, offerId))!.photos.map(
    ({ name, cover }) => `${name}${cover ? " cover" : ""}`,
  );

describe("offer photos", () => {
  test("an offer holds several photos, in the order they were added, the first its cover", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    await addPhotoNamed(ctx, offerId, "Front.jpg");
    await addPhotoNamed(ctx, offerId, "Back.jpg");

    expect(await gallery(ctx, offerId)).toEqual([
      "Front.jpg cover",
      "Back.jpg",
    ]);
  });

  test("the catalogue shows the cover the maker picked", async ({ ctx }) => {
    const bunny = await newOffer(ctx, "Bunny");
    await addPhotoNamed(ctx, bunny, "Front.jpg");
    const back = await addPhotoNamed(ctx, bunny, "Back.jpg");
    await newOffer(ctx, "Bear");

    expect(await setOfferCoverPhoto(ctx, back.id)).toEqual({ ok: true });

    expect(await gallery(ctx, bunny)).toEqual(["Front.jpg", "Back.jpg cover"]);
    expect(
      (await browseOffers(ctx)).map(({ name, coverId }) => [name, coverId]),
    ).toEqual([
      ["Bear", null],
      ["Bunny", back.id],
    ]);
  });

  test("deleting the cover removes its stored file and makes the next photo the cover", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    const front = await addPhotoNamed(ctx, offerId, "Front.jpg");
    await addPhotoNamed(ctx, offerId, "Back.jpg");

    expect(await deleteOfferPhoto(ctx, front.id)).toEqual({ ok: true });

    expect(await gallery(ctx, offerId)).toEqual(["Back.jpg cover"]);
    expect(await store.stat(front.key)).toBeUndefined();
    expect(await deleteOfferPhoto(ctx, front.id)).toEqual({
      ok: false,
      error: "not-found",
    });
  });

  test("deleting the offer deletes its photos' stored files", async ({
    ctx,
  }) => {
    const offerId = await newOffer(ctx);
    const photo = await addPhotoNamed(ctx, offerId, "Front.jpg");

    expect(await deleteOffer(ctx, offerId)).toEqual({ ok: true });
    expect(await store.stat(photo.key)).toBeUndefined();
    expect(
      await fileDownloadUrl(ctx, photo.id, { download: false }),
    ).toBeUndefined();
  });

  test("are images only", async ({ ctx }) => {
    const offerId = await newOffer(ctx);

    expect(
      await prepareOfferPhotoUpload(ctx, offerId, {
        name: "Price list.pdf",
        contentType: "application/pdf",
        size: 100,
      }),
    ).toEqual({ ok: false, error: "unsupported-file-type" });
  });

  test("another workspace's offer takes none, and its photos can't be changed", async ({
    ctx,
  }) => {
    const other = { ...(await createWorkspace()), files: store };
    const theirs = await newOffer(other);
    const photo = await addPhotoNamed(other, theirs, "Front.jpg");

    expect(
      await prepareOfferPhotoUpload(ctx, theirs, {
        name: "Mine.jpg",
        contentType: "image/jpeg",
        size: 10,
      }),
    ).toEqual({ ok: false, error: "not-found" });
    expect(await deleteOfferPhoto(ctx, photo.id)).toEqual({
      ok: false,
      error: "not-found",
    });
    expect(await gallery(other, theirs)).toEqual(["Front.jpg cover"]);
  });
});
