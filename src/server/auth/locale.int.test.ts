import { afterEach, beforeEach, describe, expect } from "vitest";

import { localeCookie } from "@/i18n/config";
import { getWorkspace } from "@/server/accounts/workspaces";
import { workspaceContextForUser } from "@/server/accounts/workspace-context";
import { getUserLocale, setUserLocale } from "@/server/accounts/preferences";
import { listCategories } from "@/server/inventory/categories";
import {
  createTestAuth,
  signUpVerified,
  test,
  testDb,
  uniqueEmail,
} from "@tests/integration/fixtures";
import {
  createBrowser,
  fakeGoogleTokenEndpoint,
  googleProfile,
} from "@tests/integration/google";

const password = "correct horse battery";

describe("signing up", () => {
  test("saves the language the visitor was browsing in, and speaks it in the email, workspace name and starter categories", async () => {
    const { auth, outbox } = createTestAuth();
    const browser = createBrowser(auth);
    browser.setCookie(localeCookie.name, "sr-Latn");
    const email = uniqueEmail();

    const response = await browser.post("/api/auth/sign-up/email", {
      name: "Ana",
      email,
      password,
      currency: "RSD",
    });
    expect(response.ok).toBe(true);

    const { user } = await response.json();
    expect(await getUserLocale(testDb(), user.id)).toBe("sr-Latn");
    const ctx = await workspaceContextForUser(testDb(), user.id);
    expect(await getWorkspace(ctx!)).toMatchObject({ name: "Kutak · Ana" });
    expect((await listCategories(ctx!)).map(({ name }) => name)).toEqual([
      "Dugmad",
      "Heklice",
      "Pređa",
      "Pribor",
      "Punjenje",
      "Sigurnosne oči",
    ]);
    expect(outbox.find((sent) => sent.to === email)?.subject).toBe(
      "Potvrdi svoj imejl za Little Nook",
    );
  });

  test("without a language cookie, takes the browser's preferred language", async () => {
    const { auth } = createTestAuth();

    const { user } = await auth.api.signUpEmail({
      body: { name: "Ana", email: uniqueEmail(), password, currency: "EUR" },
      headers: new Headers({ "accept-language": "sr-RS,sr;q=0.9,en;q=0.5" }),
    } as Parameters<typeof auth.api.signUpEmail>[0]);

    expect(await getUserLocale(testDb(), user.id)).toBe("sr-Latn");
  });

  test("with Google also saves the language the visitor was browsing in", async () => {
    const restoreFetch = fakeGoogleTokenEndpoint();
    try {
      const { auth } = createTestAuth();
      const browser = createBrowser(auth);
      browser.setCookie(localeCookie.name, "sr-Latn");

      await browser.continueWithGoogle(googleProfile());

      const user = await browser.currentUser();
      expect(await getUserLocale(testDb(), user!.id)).toBe("sr-Latn");
    } finally {
      restoreFetch();
    }
  });
});

describe("logging in", () => {
  let restoreFetch: () => void;
  beforeEach(() => {
    restoreFetch = fakeGoogleTokenEndpoint();
  });
  afterEach(() => restoreFetch());

  test("switches the device to the language saved on the account", async () => {
    const testAuth = createTestAuth();
    const email = uniqueEmail();
    const user = await signUpVerified(testAuth, {
      name: "Ana",
      email,
      password,
    });
    await setUserLocale(testDb(), { userId: user.id, locale: "sr-Latn" });

    // A device that has been showing English.
    const browser = createBrowser(testAuth.auth);
    browser.setCookie(localeCookie.name, "en");
    await browser.logIn(email, password);

    expect(browser.cookie(localeCookie.name)).toBe("sr-Latn");
    // Logging in doesn't overwrite the account's language with the device's.
    expect(await getUserLocale(testDb(), user.id)).toBe("sr-Latn");
  });

  test("with Google also switches the device to the account's language", async () => {
    const { auth } = createTestAuth();
    const profile = googleProfile();
    const first = createBrowser(auth);
    await first.continueWithGoogle(profile);
    const user = await first.currentUser();
    await setUserLocale(testDb(), { userId: user!.id, locale: "sr-Latn" });

    const second = createBrowser(auth);
    await second.continueWithGoogle(profile);

    expect(second.cookie(localeCookie.name)).toBe("sr-Latn");
  });
});

test("password reset emails are in the account's language", async () => {
  const testAuth = createTestAuth();
  const email = uniqueEmail();
  const user = await signUpVerified(testAuth, { name: "Ana", email, password });
  await setUserLocale(testDb(), { userId: user.id, locale: "sr-Latn" });

  await testAuth.auth.api.requestPasswordReset({
    body: { email, redirectTo: "/reset-password" },
  });

  const reset = testAuth.outbox.findLast((sent) => sent.to === email);
  expect(reset?.subject).toBe("Promena lozinke za Little Nook");
  expect(reset?.text).toMatch(/^Zdravo, Ana,/);
});
