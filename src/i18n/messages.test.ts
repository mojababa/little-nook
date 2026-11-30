import { describe, expect, test } from "vitest";

import { locales } from "./config";
import { catalogueKeyDifferences, messages } from "./messages";

describe("catalogueKeyDifferences", () => {
  test("lists the keys only one of two catalogues has, by their full path", () => {
    expect(
      catalogueKeyDifferences(
        { Nav: { home: "Home", logOut: "Log out" }, title: "Nook" },
        { Nav: { home: "Početna", settings: "Podešavanja" }, title: "Nook" },
      ),
    ).toEqual({
      missing: ["Nav.logOut"],
      extra: ["Nav.settings"],
    });
  });

  test("treats a message turned into a group as a difference", () => {
    expect(catalogueKeyDifferences({ a: "x" }, { a: { b: "y" } })).toEqual({
      missing: ["a"],
      extra: ["a.b"],
    });
  });
});

// The CI check: every catalogue has exactly the keys the English one has.
describe.each(locales.filter((locale) => locale !== "en"))(
  "the %s catalogue",
  (locale) => {
    test("has exactly the keys of the English catalogue", () => {
      expect(catalogueKeyDifferences(messages.en, messages[locale])).toEqual({
        missing: [],
        extra: [],
      });
    });
  },
);
