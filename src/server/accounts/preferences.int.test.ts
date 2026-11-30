import { describe, expect } from "vitest";

import { getUserLocale, setUserLocale } from "@/server/accounts/preferences";
import {
  createTestAuth,
  signUp,
  test,
  testDb,
  uniqueEmail,
} from "@tests/integration/fixtures";

async function newUser(name = "Ana") {
  const { auth } = createTestAuth();
  const { user } = await signUp(auth, {
    name,
    email: uniqueEmail(),
    password: "correct horse battery",
    currency: "EUR",
  });
  return user;
}

describe("the user's language", () => {
  test("is English for a new account by default", async () => {
    const user = await newUser();

    expect(await getUserLocale(testDb(), user.id)).toBe("en");
  });

  test("can be changed to Serbian and back, for that user only", async () => {
    const ana = await newUser("Ana");
    const mila = await newUser("Mila");

    expect(
      await setUserLocale(testDb(), { userId: ana.id, locale: "sr-Latn" }),
    ).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await getUserLocale(testDb(), ana.id)).toBe("sr-Latn");
    expect(await getUserLocale(testDb(), mila.id)).toBe("en");

    await setUserLocale(testDb(), { userId: ana.id, locale: "en" });
    expect(await getUserLocale(testDb(), ana.id)).toBe("en");
  });

  test("refuses a language the interface isn't available in", async () => {
    const user = await newUser();

    expect(
      await setUserLocale(testDb(), { userId: user.id, locale: "de" }),
    ).toEqual({
      ok: false,
      error: "unsupported-locale",
    });
    expect(await getUserLocale(testDb(), user.id)).toBe("en");
  });
});
