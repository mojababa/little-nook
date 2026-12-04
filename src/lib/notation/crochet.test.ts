import { describe, expect, test } from "vitest";

import { parseCrochetRow, stitchLabel, type StitchToken } from "./crochet";
import type { Terminology } from "./terminology";

/** A token as `stitch`, `stitch:base` or `stitch/loop`, for compact tables. */
function show(token: StitchToken): string {
  return (
    token.stitch +
    (token.base ? `:${token.base}` : "") +
    (token.loop ? `/${token.loop}` : "")
  );
}

/** `ids` over and over, `n` times. */
function times(n: number, ...ids: string[]): string[] {
  return Array.from({ length: n }, () => ids).flat();
}

describe("a row in US terms", () => {
  test.each<[string, string[], number]>([
    ["6 sc", times(6, "single"), 6],
    ["sc 3", times(3, "single"), 3],
    ["2sc, hdc", ["single", "single", "half-double"], 3],
    [
      "sc, hdc, dc, tr, dtr",
      ["single", "half-double", "double", "treble", "double-treble"],
      5,
    ],
    ["sc; inc; dec", ["single", "increase", "decrease"], 4],
    ["SC 2, INC", ["single", "single", "increase"], 4],
    [
      "inc, invdec, inv dec",
      ["increase", "invisible-decrease", "invisible-decrease"],
      4,
    ],
    // Repeats
    ["inc x6", times(6, "increase"), 12],
    ["(sc, inc) x6", times(6, "single", "increase"), 18],
    ["(sc, inc) × 6", times(6, "single", "increase"), 18],
    ["(2 sc, inc) *6", times(6, "single", "single", "increase"), 24],
    ["[sc, dec] 3 times", times(3, "single", "decrease"), 6],
    ["{sc, inc}", ["single", "increase"], 3],
    [
      "(sc, inc) x2, sc 3",
      [...times(2, "single", "increase"), ...times(3, "single")],
      9,
    ],
    [
      "(sc, inc) x2 sc 3",
      [...times(2, "single", "increase"), ...times(3, "single")],
      9,
    ],
    // Nested groups
    [
      "[(sc, inc) x2, dc] x3",
      times(3, "single", "increase", "single", "increase", "double"),
      21,
    ],
    ["((sc) x2, inc) x2", times(2, "single", "single", "increase"), 8],
    // Rings, chains and slip stitches leave no stitches of their own…
    ["MR, 6 sc", ["magic-ring", ...times(6, "single")], 6],
    ["magic ring, sc 6", ["magic-ring", ...times(6, "single")], 6],
    ["6 sc in MR", ["magic-ring", ...times(6, "single")], 6],
    ["ch 1, sc 4, turn", ["chain", ...times(4, "single")], 4],
    ["sc 6, sl st to first sc", [...times(6, "single"), "slip-stitch"], 6],
    ["sc 6, slst to join", [...times(6, "single"), "slip-stitch"], 6],
    ["sc 6, join", times(6, "single"), 6],
    // …but a row of chains alone is a foundation chain.
    ["ch 15", times(15, "chain"), 15],
    // Where the stitches go
    ["sc in next 3 sts, 3 sc in next st", times(6, "single"), 6],
    ["2 dc in same st, dc in next stitch", times(3, "double"), 3],
    // Increases and decreases of a named stitch
    [
      "hdc inc, sc2tog, dc2tog, sc dec",
      [
        "increase:half-double",
        "decrease:single",
        "decrease:double",
        "decrease:single",
      ],
      5,
    ],
    // Back and front loops
    ["sc blo, flo sc", ["single/back", "single/front"], 2],
    [
      "6 sc in blo, inc in FLO",
      [...times(6, "single/back"), "increase/front"],
      8,
    ],
    ["BLO: sc 2, inc", ["single/back", "single/back", "increase/back"], 4],
    [
      "in FLO, (sc, inc) x2, sc",
      [...times(2, "single/front", "increase/front"), "single/front"],
      7,
    ],
    ["(blo sc) x2, sc", ["single/back", "single/back", "single"], 3],
    [
      "sc in back loop only, sc in front loops",
      ["single/back", "single/front"],
      2,
    ],
    // A row's label and stated count are not stitches.
    ["Rnd 3: (sc, inc) x6 (18)", times(6, "single", "increase"), 18],
    ["Row 12: sc 4, turn [4 sts]", times(4, "single"), 4],
    ["R2: inc x6. (12 st)", times(6, "increase"), 12],
    ["(sc, inc) x6 (18 sc)", times(6, "single", "increase"), 18],
    [
      "sc 6, sl st to first sc to join",
      [...times(6, "single"), "slip-stitch"],
      6,
    ],
    // Repeats between stars
    ["*sc, inc* x6", times(6, "single", "increase"), 18],
    [
      "*2 sc, inc* 3 times, sc 2",
      [...times(3, "single", "single", "increase"), "single", "single"],
      14,
    ],
  ])("%s", (text, tokens, stitchCount) => {
    const row = parseCrochetRow(text, "us");
    expect(row.status).toBe("parsed");
    expect(row.tokens.map((token) => show(token as StitchToken))).toEqual(
      tokens,
    );
    expect(row.stitchCount).toBe(stitchCount);
  });
});

describe("a row the parser can't read", () => {
  test.each<[string, Terminology, string, string[]]>([
    [
      "no count to go by",
      "us",
      "sc in each st around",
      ["sc", "in", "each", "st", "around"],
    ],
    [
      "prose",
      "us",
      "Stuff the head firmly.",
      ["Stuff", "the", "head", "firmly."],
    ],
    ["a US stitch in UK terms", "uk", "6 sc in MR", ["6", "sc", "in", "MR"]],
    ["an unclosed group", "us", "(sc, inc x6", ["(sc,", "inc", "x6"]],
    ["mismatched brackets", "us", "(sc, inc] x6", ["(sc,", "inc]", "x6"]],
    ["a repeat of none", "us", "(sc, inc) x0", ["(sc,", "inc)", "x0"]],
    ["a count of none", "us", "sc 0", ["sc", "0"]],
    [
      "two counts",
      "us",
      "2 sc in next 3 sts",
      ["2", "sc", "in", "next", "3", "sts"],
    ],
    ["two loops", "us", "sc blo in flo", ["sc", "blo", "in", "flo"]],
    ["a missing separator", "us", "sc 6 inc", ["sc", "6", "inc"]],
    ["a repeat without a count", "us", "(sc, inc) x", ["(sc,", "inc)", "x"]],
    ["no stitches", "us", "turn", ["turn"]],
    ["nothing", "us", "  ", []],
    [
      "a count stated mid-row",
      "us",
      "sc 6 (6), inc",
      ["sc", "6", "(6),", "inc"],
    ],
    ["too many stitches to follow", "us", "(sc) x100000", ["(sc)", "x100000"]],
  ])("%s (%s): %s", (_, terminology, text, words) => {
    const row = parseCrochetRow(text, terminology);
    expect(row).toEqual({
      status: "unparseable",
      tokens: words.map((word) => ({ kind: "word", text: word })),
      stitchCount: null,
    });
  });
});

describe("a row in UK terms", () => {
  test.each<[string, string[], number]>([
    ["6 dc in MR", ["magic-ring", ...times(6, "single")], 6],
    [
      "dc, htr, tr, dtr, trtr",
      ["single", "half-double", "double", "treble", "double-treble"],
      5,
    ],
    ["(dc, inc) x6 (18)", times(6, "single", "increase"), 18],
    [
      "dc2tog, htr inc, tr2tog, dc dec",
      [
        "decrease:single",
        "increase:half-double",
        "decrease:double",
        "decrease:single",
      ],
      5,
    ],
    [
      "BLO: dc 6, ss to first dc",
      [...times(6, "single/back"), "slip-stitch/back"],
      6,
    ],
    ["ch 1, turn, dc in next 4 sts", ["chain", ...times(4, "single")], 4],
  ])("%s", (text, tokens, stitchCount) => {
    const row = parseCrochetRow(text, "uk");
    expect(row.status).toBe("parsed");
    expect(row.tokens.map((token) => show(token as StitchToken))).toEqual(
      tokens,
    );
    expect(row.stitchCount).toBe(stitchCount);
  });
});

describe("a stitch's label", () => {
  test.each<[string, Terminology, string[]]>([
    [
      "sc, hdc, dc, tr, dtr, sl st, ch, MR",
      "us",
      ["sc", "hdc", "dc", "tr", "dtr", "sl st", "ch", "MR"],
    ],
    [
      "dc, htr, tr, dtr, trtr, ss, ch, MR",
      "uk",
      ["dc", "htr", "tr", "dtr", "trtr", "ss", "ch", "MR"],
    ],
    [
      "inc, dec, invdec, hdc inc, sc2tog",
      "us",
      ["inc", "dec", "invdec", "hdc inc", "sc dec"],
    ],
    ["htr inc, dc2tog", "uk", ["htr inc", "dc dec"]],
  ])("%s (%s)", (text, terminology, labels) => {
    const row = parseCrochetRow(text, terminology);
    expect(
      row.tokens.map((token) => stitchLabel(token as StitchToken, terminology)),
    ).toEqual(labels);
  });
});
