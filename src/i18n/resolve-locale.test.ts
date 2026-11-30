import { describe, expect, test } from "vitest";

import { resolveLocale } from "./resolve-locale";

describe("resolveLocale", () => {
  test("uses the language saved in the locale cookie", () => {
    expect(
      resolveLocale({ cookie: "sr-Latn", acceptLanguage: "en-US,en;q=0.9" }),
    ).toBe("sr-Latn");
    expect(resolveLocale({ cookie: "en", acceptLanguage: "sr-RS" })).toBe("en");
  });

  test("ignores a cookie that names no supported language", () => {
    expect(resolveLocale({ cookie: "de", acceptLanguage: "sr" })).toBe(
      "sr-Latn",
    );
  });

  test("without a cookie, picks the browser's most preferred supported language", () => {
    expect(resolveLocale({ acceptLanguage: "sr-RS,sr;q=0.9,en;q=0.8" })).toBe(
      "sr-Latn",
    );
    expect(resolveLocale({ acceptLanguage: "sr-Cyrl-RS" })).toBe("sr-Latn");
    expect(resolveLocale({ acceptLanguage: "de-DE,en;q=0.5,sr;q=0.4" })).toBe(
      "en",
    );
    expect(resolveLocale({ acceptLanguage: "en;q=0.3,sr;q=0.8" })).toBe(
      "sr-Latn",
    );
  });

  test("falls back to English", () => {
    expect(resolveLocale({})).toBe("en");
    expect(resolveLocale({ acceptLanguage: "de-DE,fr;q=0.8" })).toBe("en");
    expect(resolveLocale({ acceptLanguage: "*" })).toBe("en");
  });
});
