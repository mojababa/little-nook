// What the stitch button bar types into a row's instruction: a stitch,
// loop, group or repeat at the cursor, joined to what's before it the way
// the notation parser reads it.

/** What a button of the stitch button bar inserts. */
export type Insertion =
  /** A stitch's abbreviation, e.g. `sc`, as a new item unless it's counted. */
  | { kind: "stitch"; label: string }
  /** A loop, e.g. `BLO`, beside the stitch it's for. */
  | { kind: "loop"; label: string }
  /** Brackets: around the selection, else with the cursor between. */
  | { kind: "group" }
  /** A repeat's `x`, for its count to be typed after. */
  | { kind: "repeat" };

/** A text field's value and selection, as the DOM gives them. */
export type TextField = {
  value: string;
  selectionStart: number;
  selectionEnd: number;
};

/** Where an item starts: after a separator or an opening bracket. */
const itemStart = /[,;:([{]/;

/** An item's start that counts the stitch after it, or names its loop. */
const leadsAStitch = /^(\d+|blo|flo)$/i;

/**
 * What goes between `before` and a new item: nothing at the start of an
 * item, a space after a count or loop (`6 sc`, `BLO sc`), else a comma.
 */
function itemJoin(before: string): string {
  const tail = before.trimEnd();
  const spaced = before !== tail;
  const last = tail.at(-1);
  if (last === undefined || /[([{]/.test(last)) return "";
  if (itemStart.test(last)) return spaced ? "" : " ";
  let start = tail.length;
  while (start > 0 && !itemStart.test(tail[start - 1])) start--;
  if (leadsAStitch.test(tail.slice(start).trim())) return spaced ? "" : " ";
  return ", ";
}

/**
 * The field's value and cursor once `insertion` replaces its selection.
 */
export function insertNotation(
  field: TextField,
  insertion: Insertion,
): { value: string; cursor: number } {
  const { value, selectionStart, selectionEnd } = field;
  let before = value.slice(0, selectionStart);
  const selected = value.slice(selectionStart, selectionEnd);
  const after = value.slice(selectionEnd);
  const spaceJoin = before === before.trimEnd() && before ? " " : "";

  let inserted: string;
  let cursor: number;
  switch (insertion.kind) {
    case "stitch":
    case "group": {
      const join = itemJoin(before);
      // A comma goes right after the item before it, not after its spaces.
      if (join.startsWith(",")) before = before.trimEnd();
      if (insertion.kind === "stitch") {
        inserted = join + insertion.label;
        cursor = inserted.length;
      } else {
        inserted = `${join}(${selected})`;
        cursor = selected ? inserted.length : inserted.length - 1;
      }
      break;
    }
    case "loop":
      inserted = spaceJoin + insertion.label;
      cursor = inserted.length;
      break;
    case "repeat":
      inserted = `${spaceJoin}x`;
      cursor = inserted.length;
      break;
  }
  return {
    value: before + inserted + after,
    cursor: before.length + cursor,
  };
}
