import { describe, expect } from "vitest";

import { prepareAvatarUpload, setAvatar } from "@/server/accounts/profile";
import { getWorkspace } from "@/server/accounts/workspaces";
import { workspaceContextForUser } from "@/server/accounts/workspace-context";
import { listTransactions } from "@/server/finances/transactions";
import { recordOtherExpense } from "@/server/ledger/transactions";
import {
  attachUpload,
  prepareAttachmentUpload,
} from "@/server/patterns/attachments";
import { browsePatterns } from "@/server/patterns/browse";
import { createPattern } from "@/server/patterns/patterns";
import { createTestFileStore } from "@tests/integration/file-store";
import {
  createTestAuth,
  signUpVerified,
  test,
  testDb,
  uniqueEmail,
} from "@tests/integration/fixtures";
import { createBrowser } from "@tests/integration/google";

const password = "correct horse battery";

const { store, put } = createTestFileStore();

/** A verified account with a workspace, logged in on a browser. */
async function loggedIn(testAuth = createTestAuth({ files: store })) {
  const email = uniqueEmail();
  const user = await signUpVerified(testAuth, { name: "Ana", email, password });
  const browser = createBrowser(testAuth.auth);
  await browser.logIn(email, password);
  const ctx = await workspaceContextForUser(testDb(), user.id);
  return { ...testAuth, user, email, browser, ctx: { ...ctx!, files: store } };
}

function linkIn(text: string): string {
  const link = text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(`No link in email:\n${text}`);
  return link;
}

/** Whether `email` and `pass` log in. */
async function canLogIn(
  auth: ReturnType<typeof createTestAuth>["auth"],
  email: string,
  pass: string,
) {
  const response = await createBrowser(auth).post("/api/auth/sign-in/email", {
    email,
    password: pass,
  });
  return response.ok;
}

describe("changing the email address", () => {
  test("takes effect only once the new address is verified", async () => {
    const { auth, outbox, email, browser } = await loggedIn();
    const newEmail = uniqueEmail();

    const response = await browser.post("/api/auth/change-email", {
      newEmail,
      callbackURL: "/settings",
    });

    expect(response.status).toBe(200);
    const sent = outbox.findLast((each) => each.to === newEmail);
    expect(sent?.subject).toBe("Confirm your new email for Little Nook");
    expect(await browser.currentUser()).toMatchObject({ email });

    const landing = await browser.request(linkIn(sent!.text));

    expect(landing.headers.get("location")).toBe("/settings");
    expect(await browser.currentUser()).toMatchObject({ email: newEmail });
    expect(await canLogIn(auth, newEmail, password)).toBe(true);
    expect(await canLogIn(auth, email, password)).toBe(false);
  });
});

describe("changing the password", () => {
  test("requires the current password", async () => {
    const { auth, email, browser } = await loggedIn();

    const response = await browser.post("/api/auth/change-password", {
      currentPassword: "not my password",
      newPassword: "a brand new password",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await canLogIn(auth, email, password)).toBe(true);
  });

  test("logs in with the new password, and no longer the old", async () => {
    const { auth, email, browser } = await loggedIn();

    const response = await browser.post("/api/auth/change-password", {
      currentPassword: password,
      newPassword: "a brand new password",
    });

    expect(response.status).toBe(200);
    expect(await canLogIn(auth, email, "a brand new password")).toBe(true);
    expect(await canLogIn(auth, email, password)).toBe(false);
  });
});

describe("signing out of all devices", () => {
  test("ends every session, this one included", async () => {
    const { auth, email, browser } = await loggedIn();
    const phone = createBrowser(auth);
    await phone.logIn(email, password);

    const response = await browser.post("/api/auth/revoke-sessions", {});

    expect(response.status).toBe(200);
    expect(await browser.currentUser()).toBeNull();
    expect(await phone.currentUser()).toBeNull();
  });
});

describe("deleting the account", () => {
  /** A pattern with a PDF, a transaction and an avatar: data to delete. */
  async function fillWorkspace(
    ctx: Awaited<ReturnType<typeof loggedIn>>["ctx"],
  ) {
    const pattern = await createPattern(ctx, {
      name: "Sleepy bunny",
      difficulty: "",
      estimatedHours: "",
      overview: "",
      links: [],
    });
    if (!pattern.ok) throw new Error(pattern.error);
    const chart = await prepareAttachmentUpload(ctx, pattern.value.id, {
      name: "Chart.pdf",
      contentType: "application/pdf",
      size: 9,
    });
    if (!chart.ok) throw new Error(chart.error);
    await put(chart.value, "%PDF- 1.4");
    await attachUpload(ctx, pattern.value.id, {
      key: chart.value.key,
      name: "Chart.pdf",
    });
    await recordOtherExpense(ctx, {
      amount: "4.50",
      date: "2026-11-03",
      note: "",
    });
    const avatar = await prepareAvatarUpload(ctx, {
      name: "me.png",
      contentType: "image/png",
      size: 3,
    });
    if (!avatar.ok) throw new Error(avatar.error);
    await put(avatar.value, "png");
    await setAvatar(ctx, { key: avatar.value.key, name: "me.png" });
    return { storedKeys: [chart.value.key, avatar.value.key] };
  }

  test("removes the user, their workspace's data and every stored file", async () => {
    const { auth, email, browser, user, ctx } = await loggedIn();
    const { storedKeys } = await fillWorkspace(ctx);

    const response = await browser.post("/api/auth/delete-user", { password });

    expect(response.status).toBe(200);
    expect(await browser.currentUser()).toBeNull();
    expect(await canLogIn(auth, email, password)).toBe(false);
    expect(await workspaceContextForUser(testDb(), user.id)).toBeUndefined();
    expect(await getWorkspace(ctx)).toBeUndefined();
    expect(await browsePatterns(ctx)).toEqual([]);
    expect(await listTransactions(ctx)).toEqual([]);
    for (const key of storedKeys) {
      expect(await store.stat(key)).toBeUndefined();
    }
  });

  test("leaves other accounts and their files alone", async () => {
    const testAuth = createTestAuth({ files: store });
    const leaving = await loggedIn(testAuth);
    const staying = await loggedIn(testAuth);
    const { storedKeys } = await fillWorkspace(staying.ctx);

    await leaving.browser.post("/api/auth/delete-user", { password });

    expect(await staying.browser.currentUser()).toMatchObject({
      id: staying.user.id,
    });
    expect(await getWorkspace(staying.ctx)).toMatchObject({
      name: "Ana's nook",
    });
    expect(await browsePatterns(staying.ctx)).toHaveLength(1);
    expect(await listTransactions(staying.ctx)).toHaveLength(1);
    for (const key of storedKeys) {
      expect(await store.stat(key)).toBeDefined();
    }
  });

  test("requires the password, and deletes nothing without it", async () => {
    const { auth, email, browser, ctx } = await loggedIn();
    const { storedKeys } = await fillWorkspace(ctx);

    const response = await browser.post("/api/auth/delete-user", {
      password: "not my password",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await canLogIn(auth, email, password)).toBe(true);
    expect(await listTransactions(ctx)).toHaveLength(1);
    for (const key of storedKeys) {
      expect(await store.stat(key)).toBeDefined();
    }
  });
});
