import { describe, expect, test } from "vitest";

import { insertNotation, type Insertion } from "./insert";

/**
 * Text with its cursor at `|`, or its selection between `[` and `]`, as
 * the value and selection of a text field.
 */
function field(marked: string) {
  const cursor = marked.indexOf("|");
  if (cursor >= 0) {
    return {
      value: marked.replace("|", ""),
      selectionStart: cursor,
      selectionEnd: cursor,
    };
  }
  const start = marked.indexOf("[");
  const end = marked.indexOf("]") - 1;
  return {
    value: marked.replace("[", "").replace("]", ""),
    selectionStart: start,
    selectionEnd: end,
  };
}

/** The field's value with its cursor at `|`. */
function marked(result: { value: string; cursor: number }) {
  return (
    result.value.slice(0, result.cursor) +
    "|" +
    result.value.slice(result.cursor)
  );
}

describe("inserting a stitch", () => {
  test.each<[string, string, string]>([
    ["|", "sc", "sc|"],
    ["6|", "sc", "6 sc|"],
    ["6 |", "sc", "6 sc|"],
    ["sc|", "inc", "sc, inc|"],
    ["sc 6|", "inc", "sc 6, inc|"],
    ["sc, |", "inc", "sc, inc|"],
    ["sc,|", "inc", "sc, inc|"],
    ["(|", "sc", "(sc|"],
    ["(sc, inc) x6|", "sc", "(sc, inc) x6, sc|"],
    ["BLO|", "sc", "BLO sc|"],
    ["BLO: |", "sc", "BLO: sc|"],
    ["|, inc", "sc", "sc|, inc"],
    ["sc, [hdc], inc", "dc", "sc, dc|, inc"],
  ])("%s + %s → %s", (before, stitch, after) => {
    const insertion: Insertion = { kind: "stitch", label: stitch };
    expect(marked(insertNotation(field(before), insertion))).toBe(after);
  });
});

describe("inserting a loop", () => {
  test.each<[string, string, string]>([
    ["|", "BLO", "BLO|"],
    ["sc|", "BLO", "sc BLO|"],
    ["sc, |", "FLO", "sc, FLO|"],
  ])("%s + %s → %s", (before, loop, after) => {
    const insertion: Insertion = { kind: "loop", label: loop };
    expect(marked(insertNotation(field(before), insertion))).toBe(after);
  });
});

describe("inserting a group", () => {
  test.each<[string, string]>([
    ["|", "(|)"],
    ["sc 2|", "sc 2, (|)"],
    ["[sc, inc]", "(sc, inc)|"],
  ])("%s → %s", (before, after) => {
    expect(marked(insertNotation(field(before), { kind: "group" }))).toBe(
      after,
    );
  });
});

describe("inserting a repeat", () => {
  test.each<[string, string]>([
    ["(sc, inc)|", "(sc, inc) x|"],
    ["(sc, inc) |", "(sc, inc) x|"],
    ["inc|", "inc x|"],
  ])("%s → %s", (before, after) => {
    expect(marked(insertNotation(field(before), { kind: "repeat" }))).toBe(
      after,
    );
  });
});
