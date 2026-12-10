import { describe, expect } from "vitest";

import { fileDownloadUrl } from "@/server/files/files";
import {
  addMember,
  createWorkspace,
  test as base,
} from "@tests/integration/fixtures";
import { createTestFileStore } from "@tests/integration/file-store";

import {
  getProfile,
  prepareAvatarUpload,
  removeAvatar,
  renameUser,
  setAvatar,
  type ProfileContext,
} from "./profile";

const { store, put, get } = createTestFileStore();

/** A user with a workspace of their own, as settings acts for them. */
async function newUser() {
  return { ...(await addMember(await createWorkspace())), files: store };
}

const test = base.extend<{ user: Awaited<ReturnType<typeof newUser>> }>({
  user: async ({}, provide) => {
    await provide(await newUser());
  },
});

const png = "PNG a portrait";

/** Picks `body` as the avatar, the way the settings page uploads it. */
async function uploadAvatar(
  ctx: ProfileContext,
  body = png,
  contentType = "image/png",
) {
  const prepared = await prepareAvatarUpload(ctx, {
    name: "me.png",
    contentType,
    size: body.length,
  });
  if (!prepared.ok) throw new Error(prepared.error);
  await put(prepared.value, body);
  return setAvatar(ctx, { key: prepared.value.key, name: "me.png" });
}

/** What the avatar's download URL serves, as the settings page shows it. */
async function avatarShown(ctx: Awaited<ReturnType<typeof newUser>>) {
  const { avatarId } = await getProfile(ctx);
  if (!avatarId) return null;
  const url = await fileDownloadUrl(ctx, avatarId, { download: false });
  return url ? (await get(url)).text() : null;
}

describe("renameUser", () => {
  test("changes the name, without surrounding spaces", async ({ user }) => {
    expect(await renameUser(user, { name: "  Ana Petrović " })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await getProfile(user)).toMatchObject({ name: "Ana Petrović" });
  });

  test("refuses a blank name and keeps the current one", async ({ user }) => {
    await renameUser(user, { name: "Ana" });

    expect(await renameUser(user, { name: "  " })).toEqual({
      ok: false,
      fieldErrors: { name: "name-required" },
    });
    expect(await getProfile(user)).toMatchObject({ name: "Ana" });
  });
});

describe("the avatar", () => {
  test("is none to begin with", async ({ user }) => {
    expect(await getProfile(user)).toMatchObject({ avatarId: null });
  });

  test("can be uploaded, and is shown back", async ({ user }) => {
    const result = await uploadAvatar(user);

    expect(result).toEqual({ ok: true, value: { id: expect.any(String) } });
    expect(await avatarShown(user)).toBe(png);
  });

  test("is kept under the user's own storage keys", async ({ user }) => {
    const prepared = await prepareAvatarUpload(user, {
      name: "me.png",
      contentType: "image/png",
      size: 10,
    });

    expect(prepared.ok && prepared.value.key).toMatch(
      new RegExp(`^users/${user.userId}/[0-9a-f-]{36}$`),
    );
  });

  test("replaces the one before, deleting its stored file", async ({
    user,
  }) => {
    await uploadAvatar(user, "first");
    const { avatarId: first } = await getProfile(user);
    const firstUrl = await fileDownloadUrl(user, first!, { download: false });

    await uploadAvatar(user, "second");

    expect(await avatarShown(user)).toBe("second");
    expect(
      await fileDownloadUrl(user, first!, { download: false }),
    ).toBeUndefined();
    expect((await get(firstUrl!)).status).toBe(404);
  });

  test("must be an image", async ({ user }) => {
    expect(
      await prepareAvatarUpload(user, {
        name: "me.pdf",
        contentType: "application/pdf",
        size: 10,
      }),
    ).toEqual({ ok: false, error: "unsupported-file-type" });
  });

  test("can be removed, deleting its stored file", async ({ user }) => {
    await uploadAvatar(user);
    const { avatarId } = await getProfile(user);
    const url = await fileDownloadUrl(user, avatarId!, { download: false });

    expect(await removeAvatar(user)).toEqual({ ok: true, value: undefined });

    expect(await getProfile(user)).toMatchObject({ avatarId: null });
    expect((await get(url!)).status).toBe(404);
  });
});

describe("another user", () => {
  test("cannot get a download URL for someone's avatar", async ({ user }) => {
    await uploadAvatar(user);
    const { avatarId } = await getProfile(user);
    const stranger = await newUser();

    expect(
      await fileDownloadUrl(stranger, avatarId!, { download: false }),
    ).toBeUndefined();
  });

  test("cannot take someone's upload as their avatar", async ({ user }) => {
    const prepared = await prepareAvatarUpload(user, {
      name: "me.png",
      contentType: "image/png",
      size: png.length,
    });
    if (!prepared.ok) throw new Error(prepared.error);
    await put(prepared.value, png);
    const stranger = await newUser();

    expect(
      await setAvatar(stranger, { key: prepared.value.key, name: "me.png" }),
    ).toEqual({ ok: false, error: "upload-missing" });
    expect(await getProfile(stranger)).toMatchObject({ avatarId: null });
  });
});
