// The notation parser for crochet: a row's text, as written in a pattern,
// into the stitches it makes, in order.

/** The stitch names of US patterns, or of UK ones. */
export const terminologies = ["us", "uk"] as const;

export type Terminology = (typeof terminologies)[number];

export function isTerminology(value: unknown): value is Terminology {
  return terminologies.includes(value as Terminology);
}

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

/** A stitch as named: `sc2tog` is a decrease made of single crochets. */
type Named = { stitch: CrochetStitch; base?: CrochetStitch };

/** The stitches named alike in both terminologies. */
const shared: Record<string, CrochetStitch> = {
  mr: "magic-ring",
  "magic ring": "magic-ring",
  "magic circle": "magic-ring",
  ch: "chain",
  chain: "chain",
  "sl st": "slip-stitch",
  slst: "slip-stitch",
  ss: "slip-stitch",
  inc: "increase",
  dec: "decrease",
  invdec: "invisible-decrease",
  "inv dec": "invisible-decrease",
};

/** The basic stitches each terminology names its own way. */
const basics: Record<Terminology, Record<string, CrochetStitch>> = {
  us: {
    sc: "single",
    hdc: "half-double",
    dc: "double",
    tr: "treble",
    dtr: "double-treble",
  },
  // UK names each basic stitch one up from US: a US sc is a UK dc.
  uk: {
    dc: "single",
    htr: "half-double",
    tr: "double",
    dtr: "treble",
    trtr: "double-treble",
    ttr: "double-treble",
  },
};

/** Basic stitches an increase or decrease is named after, e.g. `hdc inc`. */
const bases = new Set<CrochetStitch>([
  "single",
  "half-double",
  "double",
  "treble",
]);

/**
 * Every name of a stitch in `terminology`, as its words (see `lex`): the
 * basic stitches, the shared ones, and increases and decreases of a basic
 * stitch (`sc inc`, `sc dec`, `sc2tog`).
 */
function vocabulary(terminology: Terminology): Map<string, Named> {
  const names = new Map<string, Named>();
  for (const [name, stitch] of Object.entries({
    ...shared,
    ...basics[terminology],
  })) {
    names.set(lex(name).join(" "), { stitch });
  }
  for (const [name, base] of Object.entries(basics[terminology])) {
    if (!bases.has(base)) continue;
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

/** The most words a name of a stitch or loop has. */
const longestName = 3;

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

  peek(): string | undefined {
    return this.lexemes[this.at];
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

const separators = new Set([",", ";", "."]);
const brackets: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const repeatMarks = new Set(["x", "×", "*"]);

/** What a row's label starts with, as in `Rnd 3:` or `R3:`. */
const rowLabels = new Set(["row", "rnd", "round", "rd", "r"]);

/** Words a stated count may end with, as in `(18 sts)`. */
const stitchWords = new Set(["st", "sts", "stitch", "stitches"]);

/** Items that make no stitches. */
const ignoredItems = new Set(["turn", "join"]);

/** Words saying where stitches go, after `in`, `into` or `to`. */
const locationWords = new Set([
  "next",
  "same",
  "first",
  "st",
  "sts",
  "stitch",
  "stitches",
  "join",
]);

/** The most stitches a row may make: more is surely a typo. */
const maxTokens = 1000;

/** `tokens` made `times` times over, at least once. */
function repeat<T>(tokens: T[], times: number): T[] {
  if (times < 1 || tokens.length * times > maxTokens) throw new Unparseable();
  return Array.from({ length: times }, () => tokens).flat();
}

/**
 * How many times what was just read is made, if the reader is at a
 * repeat: `x6`, `× 6`, `*6` or `6 times`.
 */
function repeatCount(reader: Reader): number | undefined {
  const next = reader.peek();
  if (next !== undefined && repeatMarks.has(next)) {
    reader.next();
    const times = reader.number();
    if (times === undefined) throw new Unparseable();
    return times;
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
 * Where the stitches go, if the reader is at `in`, `into` or `to` and the
 * words after it. Stitches named there are only where, as in `to first sc`.
 */
function location(reader: Reader): Location | undefined {
  const next = reader.peek();
  if (next !== "in" && next !== "into" && next !== "to") return undefined;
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
 * when it names no loop.
 */
function item(reader: Reader, inherited?: Loop): StitchToken[] {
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
  const times = repeatCount(reader);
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
    times ?? repeatCount(reader) ?? 1,
  );
}

/** A bracketed list, made once or as many times as its repeat says. */
function group(reader: Reader, closer: string, loop?: Loop): StitchToken[] {
  const tokens = list(reader, closer, loop);
  if (reader.next() !== closer) throw new Unparseable();
  return repeat(tokens, repeatCount(reader) ?? 1);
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
 * Whether the reader is at the stitch count a row states at its end, as in
 * `(18)` or `[18 sts]`; if so, reads it.
 */
function statedCount(reader: Reader): boolean {
  const save = reader.mark();
  const opener = reader.next();
  if (
    opener !== undefined &&
    opener in brackets &&
    reader.number() !== undefined
  ) {
    if (stitchWords.has(reader.peek()!)) reader.next();
    if (reader.next() === brackets[opener]) {
      if (reader.peek() === ".") reader.next();
      if (reader.done()) return true;
    }
  }
  reader.reset(save);
  return false;
}

/**
 * Items and groups separated by commas or semicolons, up to `closer` or the
 * end of the row, worked into `loop` when they name none. After a group,
 * the next may follow without a separator.
 */
function list(reader: Reader, closer?: string, loop?: Loop): StitchToken[] {
  const tokens: StitchToken[] = [];
  const atEnd = () =>
    reader.done() ||
    reader.peek() === closer ||
    (closer === undefined && statedCount(reader));
  for (;;) {
    loop = loopForTheRest(reader) ?? loop;
    const opener = reader.peek();
    const isGroup = opener !== undefined && opener in brackets;
    if (isGroup && !atEnd()) {
      reader.next();
      tokens.push(...group(reader, brackets[opener], loop));
    } else {
      tokens.push(...item(reader, loop));
    }
    if (atEnd()) return tokens;
    if (separators.has(reader.peek()!)) {
      reader.next();
      if (atEnd()) return tokens;
    } else if (!isGroup) {
      throw new Unparseable();
    }
  }
}

/** Reads past the row's label, as in `Rnd 3:`, if it has one. */
function label(reader: Reader) {
  const save = reader.mark();
  if (
    rowLabels.has(reader.next()!) &&
    reader.number() !== undefined &&
    reader.next() === ":"
  ) {
    return;
  }
  reader.reset(save);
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
    const reader = new Reader(lex(text), terminology);
    label(reader);
    const tokens = list(reader).map((token) => ({ ...token }));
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

/** What `terminology` writes for a loop. */
export const loopLabels: Record<Loop, string> = { back: "BLO", front: "FLO" };

/**
 * The stitch's abbreviation in `terminology`, e.g. `sc`, or `hdc inc` for
 * an increase of a named stitch.
 */
export function stitchLabel(
  token: Pick<StitchToken, "stitch" | "base">,
  terminology: Terminology,
): string {
  const names = labels[terminology];
  return token.base
    ? `${names[token.base]} ${names[token.stitch]}`
    : names[token.stitch];
}
