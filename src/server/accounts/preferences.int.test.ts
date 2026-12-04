import { describe, expect } from "vitest";

import {
  getStitchTerminology,
  getUserLocale,
  setStitchTerminology,
  setUserLocale,
} from "@/server/accounts/preferences";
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

describe("the user's stitch terminology", () => {
  test("is US for a new account by default", async () => {
    const user = await newUser();

    expect(await getStitchTerminology({ db: testDb(), userId: user.id })).toBe(
      "us",
    );
  });

  test("can be changed to UK and back, for that user only", async () => {
    const ana = await newUser("Ana");
    const mila = await newUser("Mila");

    expect(
      await setStitchTerminology(
        { db: testDb(), userId: ana.id },
        { terminology: "uk" },
      ),
    ).toEqual({ ok: true, value: undefined });
    expect(await getStitchTerminology({ db: testDb(), userId: ana.id })).toBe(
      "uk",
    );
    expect(await getStitchTerminology({ db: testDb(), userId: mila.id })).toBe(
      "us",
    );

    await setStitchTerminology(
      { db: testDb(), userId: ana.id },
      { terminology: "us" },
    );
    expect(await getStitchTerminology({ db: testDb(), userId: ana.id })).toBe(
      "us",
    );
  });

  test("refuses a terminology there is none of", async () => {
    const user = await newUser();

    expect(
      await setStitchTerminology(
        { db: testDb(), userId: user.id },
        { terminology: "au" },
      ),
    ).toEqual({ ok: false, error: "unsupported-terminology" });
    expect(await getStitchTerminology({ db: testDb(), userId: user.id })).toBe(
      "us",
    );
  });
});
