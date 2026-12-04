// The notation parser for crochet: a row's text, as written in a pattern,
// into the stitches it makes, in order. What it knows of crochet is the
// vocabulary below; the reading itself is the grammar after it.

import type { Terminology } from "./terminology";

export type CrochetStitch =
  | "magic-ring"
  | "chain"
  | "slip-stitch"
  | "single"
  | "half-double"
  | "double"
  | "treble"
  | "double-treble"
  | "increase"
  | "decrease"
  | "invisible-decrease";

/** The loop of a stitch a new one is worked into, when only one. */
export type Loop = "back" | "front";

/** One stitch the row makes. */
export type StitchToken = {
  kind: "stitch";
  stitch: CrochetStitch;
  /** For an increase or decrease, the stitch it's made of, when named. */
  base?: CrochetStitch;
  loop?: Loop;
  /** How many stitches it leaves in the row, for its stitch count. */
  count: number;
};

/** A word of a row that couldn't be read as stitches. */
export type WordToken = { kind: "word"; text: string };

export type ParsedRow =
  | { status: "parsed"; tokens: StitchToken[]; stitchCount: number }
  | { status: "unparseable"; tokens: WordToken[]; stitchCount: null };

// The vocabulary

/** How many stitches each stitch leaves in the row. */
const counts: Record<CrochetStitch, number> = {
  // Rings, chains and slip stitches start, turn or join rows: no stitch of
  // the row is made of them…
  "magic-ring": 0,
  chain: 0,
  "slip-stitch": 0,
  single: 1,
  "half-double": 1,
  double: 1,
  treble: 1,
  "double-treble": 1,
  increase: 2,
  decrease: 1,
  "invisible-decrease": 1,
};

/** …except a row of chains alone, a foundation chain: each chain counts. */
const foundation: CrochetStitch = "chain";

/** Stitches not worked into a loop of another. */
const loopless = new Set<CrochetStitch>(["magic-ring", "chain"]);

/** What each terminology writes for a stitch. */
const labels: Record<Terminology, Record<CrochetStitch, string>> = {
  us: {
    "magic-ring": "MR",
    chain: "ch",
    "slip-stitch": "sl st",
    single: "sc",
    "half-double": "hdc",
    double: "dc",
    treble: "tr",
    "double-treble": "dtr",
    increase: "inc",
    decrease: "dec",
    "invisible-decrease": "invdec",
  },
  // UK names each basic stitch one up from US: a US sc is a UK dc.
  uk: {
    "magic-ring": "MR",
    chain: "ch",
    "slip-stitch": "ss",
    single: "dc",
    "half-double": "htr",
    double: "tr",
    treble: "dtr",
    "double-treble": "trtr",
    increase: "inc",
    decrease: "dec",
    "invisible-decrease": "invdec",
  },
};

/** Other names a stitch goes by, in either terminology… */
const sharedAliases: Record<string, CrochetStitch> = {
  "magic ring": "magic-ring",
  "magic circle": "magic-ring",
  chain: "chain",
  slst: "slip-stitch",
  "inv dec": "invisible-decrease",
};

/** …and in one of them only. */
const aliases: Record<Terminology, Record<string, CrochetStitch>> = {
  us: { ...sharedAliases, ss: "slip-stitch" },
  uk: { ...sharedAliases, "sl st": "slip-stitch", ttr: "double-treble" },
};

/** Basic stitches an increase or decrease is named after, e.g. `hdc inc`. */
const bases: CrochetStitch[] = ["single", "half-double", "double", "treble"];

/** A stitch as named: `sc2tog` is a decrease made of single crochets. */
type Named = { stitch: CrochetStitch; base?: CrochetStitch };

/**
 * Every name of a stitch in `terminology`, as its words (see `lex`): its
 * label, its aliases, and increases and decreases of a basic stitch
 * (`sc inc`, `sc dec`, `sc2tog`).
 */
function vocabulary(terminology: Terminology): Map<string, Named> {
  const names = new Map<string, Named>();
  const label = labels[terminology];
  for (const [stitch, name] of Object.entries(label)) {
    names.set(lex(name).join(" "), { stitch: stitch as CrochetStitch });
  }
  for (const [name, stitch] of Object.entries(aliases[terminology])) {
    names.set(lex(name).join(" "), { stitch });
  }
  for (const base of bases) {
    const name = lex(label[base]).join(" ");
    names.set(`${name} inc`, { stitch: "increase", base });
    names.set(`${name} dec`, { stitch: "decrease", base });
    names.set(`${name} 2 tog`, { stitch: "decrease", base });
  }
  return names;
}

const vocabularies: Record<Terminology, Map<string, Named>> = {
  us: vocabulary("us"),
  uk: vocabulary("uk"),
};

/** The names of the loops, as their words. */
const loops = new Map<string, Loop>([
  ["blo", "back"],
  ["back loop", "back"],
  ["back loops", "back"],
  ["back loop only", "back"],
  ["back loops only", "back"],
  ["flo", "front"],
  ["front loop", "front"],
  ["front loops", "front"],
  ["front loop only", "front"],
  ["front loops only", "front"],
]);

/** What patterns write for a loop, in either terminology. */
export const loopLabels: Record<Loop, string> = { back: "BLO", front: "FLO" };

/**
 * The stitch's abbreviation in `terminology`, e.g. `sc`, or `hdc inc` for
 * an increase of a named stitch.
 */
export function stitchLabel(
  token: Pick<StitchToken, "stitch" | "base">,
  terminology: Terminology,
): string {
  const label = labels[terminology];
  return token.base
    ? `${label[token.base]} ${label[token.stitch]}`
    : label[token.stitch];
}

// The grammar

/** The most words a name of a stitch or loop has. */
const longestName = 3;

/** The most stitches a row may make: more is surely a typo. */
const maxTokens = 1000;

const separators = new Set([",", ";", "."]);

/** Group brackets, by their closer: stars too, as in `*sc, inc* x6`. */
const brackets: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "*": "*",
};

/** What a row's label starts with, as in `Rnd 3:` or `R3:`. */
const rowLabels = new Set(["row", "rnd", "round", "rd", "r"]);

/** Words a stated count may end with, as in `(18 sts)`. */
const stitchWords = new Set(["st", "sts", "stitch", "stitches"]);

/** Items that make no stitches. */
const ignoredItems = new Set(["turn", "join"]);

/** What starts where stitches go: `in next st`, `to first sc`. */
const prepositions = new Set(["in", "into", "to"]);

/** Words saying where stitches go, after a preposition. */
const locationWords = new Set([
  ...prepositions,
  "next",
  "same",
  "first",
  "st",
  "sts",
  "stitch",
  "stitches",
  "join",
]);

/**
 * The text's words, numbers and marks, lower-cased: "2sc, inv dec" is
 * `2`, `sc`, `,`, `inv`, `dec`.
 */
function lex(text: string): string[] {
  return text.toLowerCase().match(/\d+|[a-z]+|[^\s\da-z]/g) ?? [];
}

class Unparseable extends Error {}

/** Reads a row's lexemes one by one. */
class Reader {
  private at = 0;

  constructor(
    private readonly lexemes: string[],
    private readonly terminology: Terminology,
  ) {}

  done() {
    return this.at >= this.lexemes.length;
  }

  peek(ahead = 0): string | undefined {
    return this.lexemes[this.at + ahead];
  }

  next(): string | undefined {
    return this.lexemes[this.at++];
  }

  /** Where the reader is, to go back to with `reset`. */
  mark(): number {
    return this.at;
  }

  reset(mark: number) {
    this.at = mark;
  }

  /** The number next, if a number is next. */
  number(): number | undefined {
    const next = this.peek();
    if (next === undefined || !/^\d+$/.test(next)) return undefined;
    this.at++;
    return Number(next);
  }

  /** The stitch named next, if one is, by its longest name. */
  stitch(): Named | undefined {
    return this.name(vocabularies[this.terminology]);
  }

  /** The loop named next, if one is. */
  loop(): Loop | undefined {
    return this.name(loops);
  }

  /** What the longest of `names` that's next names, if any is next. */
  private name<T>(names: Map<string, T>): T | undefined {
    for (let length = longestName; length > 0; length--) {
      const words = this.lexemes.slice(this.at, this.at + length);
      if (words.length < length) continue;
      const named = names.get(words.join(" "));
      if (named !== undefined) {
        this.at += length;
        return named;
      }
    }
    return undefined;
  }
}

/** `tokens` made `times` times over, at least once. */
function repeat<T>(tokens: T[], times: number): T[] {
  if (times < 1 || tokens.length * times > maxTokens) throw new Unparseable();
  return Array.from({ length: times }, () => tokens).flat();
}

/**
 * How many times what was just read is made, if the reader is at a
 * repeat: `x6`, `× 6`, `*6` or `6 times`. Within a list that ends at
 * `closer`, which may be a star.
 */
function repeatCount(reader: Reader, closer?: string): number | undefined {
  const next = reader.peek();
  if (next === "x" || next === "×") {
    reader.next();
    const times = reader.number();
    if (times === undefined) throw new Unparseable();
    return times;
  }
  // A star closes a group of stars instead, or one without a number.
  if (next === "*" && closer !== "*" && /^\d+$/.test(reader.peek(1) ?? "")) {
    reader.next();
    return reader.number();
  }
  const save = reader.mark();
  const times = reader.number();
  if (times !== undefined && reader.peek() === "times") {
    reader.next();
    return times;
  }
  reader.reset(save);
  return undefined;
}

/** `a` or `b`, whichever is given; unparseable when they differ. */
function either(a: Loop | undefined, b: Loop | undefined): Loop | undefined {
  if (a && b && a !== b) throw new Unparseable();
  return a ?? b;
}

/** Where an item's stitches go, e.g. `in next 3 sts` or `in MR`. */
type Location = {
  /** How many stitches it spans, when it says. */
  spans?: number;
  /** Whether it is a magic ring: the item makes one first. */
  ring: boolean;
  loop?: Loop;
};

/**
 * Where the stitches go, if the reader is at a preposition and the words
 * after it. Stitches named there are only where, as in `to first sc`.
 */
function location(reader: Reader): Location | undefined {
  if (!prepositions.has(reader.peek()!)) return undefined;
  reader.next();
  const where: Location = { ring: false };
  let read = 0;
  for (; ; read++) {
    const word = reader.peek();
    if (word !== undefined && locationWords.has(word)) {
      reader.next();
      // A number only counts stitches after `next`: `in next 3 sts`.
      if (word === "next") {
        const spans = reader.number();
        if (spans !== undefined) where.spans = spans;
      }
      continue;
    }
    const loop = reader.loop();
    if (loop) {
      where.loop = either(where.loop, loop);
      continue;
    }
    const named = reader.stitch();
    if (!named) break;
    if (named.stitch === "magic-ring") where.ring = true;
  }
  if (read === 0) throw new Unparseable();
  return where;
}

/**
 * One item of a list: a stitch with how many to make and where, e.g.
 * `6 sc in MR`, `sc 3`, `blo sc` or `inc x6`; worked into `inherited`
 * when it names no loop. Within a list that ends at `closer`.
 */
function item(
  reader: Reader,
  inherited?: Loop,
  closer?: string,
): StitchToken[] {
  const first = reader.loop();
  const before = reader.number();
  const named = reader.stitch();
  if (!named) {
    const word = reader.next();
    if (!first && before === undefined && word && ignoredItems.has(word)) {
      return [];
    }
    throw new Unparseable();
  }
  const times = repeatCount(reader, closer);
  const after = times === undefined ? reader.number() : undefined;
  const then = reader.loop();
  const where = location(reader);
  const made = [before, after, where?.spans].filter((n) => n !== undefined);
  if (made.length > 1) throw new Unparseable();
  const { stitch, base } = named;
  const loop = loopless.has(stitch)
    ? undefined
    : (either(either(first, then), where?.loop) ?? inherited);
  const token: StitchToken = {
    kind: "stitch",
    stitch,
    ...(base && { base }),
    ...(loop && { loop }),
    count: counts[stitch],
  };
  const ring: StitchToken[] = where?.ring
    ? [{ kind: "stitch", stitch: "magic-ring", count: counts["magic-ring"] }]
    : [];
  return repeat(
    [...ring, ...repeat([token], made[0] ?? 1)],
    times ?? repeatCount(reader, closer) ?? 1,
  );
}

/**
 * A bracketed list, up to `closer`, made once or as many times as its
 * repeat says. Within a list that ends at `outer`.
 */
function group(
  reader: Reader,
  closer: string,
  loop?: Loop,
  outer?: string,
): StitchToken[] {
  const tokens = list(reader, closer, loop);
  if (reader.next() !== closer) throw new Unparseable();
  return repeat(tokens, repeatCount(reader, outer) ?? 1);
}

/**
 * Whether the reader is at a loop said once for the items after it, as in
 * `BLO: sc 6` or `in FLO, sc 6`; if so, reads it.
 */
function loopForTheRest(reader: Reader): Loop | undefined {
  const save = reader.mark();
  if (reader.peek() === "in") reader.next();
  const loop = reader.loop();
  const next = reader.next();
  if (loop && (next === ":" || separators.has(next!))) return loop;
  reader.reset(save);
  return undefined;
}

/**
 * Items and groups separated by commas or semicolons, up to `closer` or the
 * end of the row, worked into `loop` when they name none. After a group,
 * the next may follow without a separator.
 */
function list(reader: Reader, closer?: string, loop?: Loop): StitchToken[] {
  const tokens: StitchToken[] = [];
  const atEnd = () => reader.done() || reader.peek() === closer;
  for (;;) {
    loop = loopForTheRest(reader) ?? loop;
    const opener = reader.peek();
    const isGroup = opener !== undefined && opener in brackets;
    if (isGroup) {
      reader.next();
      tokens.push(...group(reader, brackets[opener], loop, closer));
    } else {
      tokens.push(...item(reader, loop, closer));
    }
    if (atEnd()) return tokens;
    if (separators.has(reader.peek()!)) {
      reader.next();
      // A row may end with one, as in `inc x6.`
      if (atEnd()) return tokens;
    } else if (!isGroup) {
      throw new Unparseable();
    }
  }
}

/** The row's lexemes without its label, as in `Rnd 3:`, if it has one. */
function withoutLabel(lexemes: string[]): string[] {
  const [first, number, colon] = lexemes;
  return rowLabels.has(first) && /^\d+$/.test(number) && colon === ":"
    ? lexemes.slice(3)
    : lexemes;
}

/**
 * The row's lexemes without the stitch count it states at its end, as in
 * `(18)`, `[18 sts]` or `(18 sc)`, if it states one.
 */
function withoutStatedCount(
  lexemes: string[],
  terminology: Terminology,
): string[] {
  const end = lexemes.at(-1) === "." ? lexemes.length - 1 : lexemes.length;
  const start = lexemes.findLastIndex((lexeme) => lexeme in brackets);
  if (start < 0) return lexemes;
  const reader = new Reader(lexemes.slice(start, end), terminology);
  const opener = reader.next()!;
  if (reader.number() === undefined) return lexemes;
  if (stitchWords.has(reader.peek()!)) reader.next();
  else reader.stitch();
  if (reader.next() !== brackets[opener] || !reader.done()) return lexemes;
  return lexemes.slice(0, start);
}

/** The row's words, as they were written. */
function words(text: string): WordToken[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ kind: "word", text: word }));
}

/**
 * The stitches the row `text` makes, in order, with repeats expanded, and
 * the stitches it leaves; read in the `terminology` it's written in. Text
 * it can't read comes back as its words.
 */
export function parseCrochetRow(
  text: string,
  terminology: Terminology,
): ParsedRow {
  try {
    const lexemes = withoutStatedCount(withoutLabel(lex(text)), terminology);
    const tokens = list(new Reader(lexemes, terminology)).map((token) => ({
      ...token,
    }));
    if (tokens.length === 0 || tokens.length > maxTokens) {
      throw new Unparseable();
    }
    if (tokens.every((token) => token.stitch === foundation)) {
      for (const token of tokens) token.count = 1;
    }
    const stitchCount = tokens.reduce((sum, token) => sum + token.count, 0);
    return { status: "parsed", tokens, stitchCount };
  } catch (error) {
    if (!(error instanceof Unparseable)) throw error;
    return { status: "unparseable", tokens: words(text), stitchCount: null };
  }
}
