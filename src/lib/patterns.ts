import type { FileKind } from "./files";

/** How hard a pattern is to make, on the Craft Yarn Council's scale. */
export const patternDifficulties = [
  "beginner",
  "easy",
  "intermediate",
  "experienced",
] as const;

export type PatternDifficulty = (typeof patternDifficulties)[number];

export function isPatternDifficulty(
  value: unknown,
): value is PatternDifficulty {
  return (patternDifficulties as readonly unknown[]).includes(value);
}

/**
 * The kinds of content a pattern can hold, which the pattern list filters
 * by, in the order they are listed.
 */
export const patternContentTypes = ["rows", "pdf", "link"] as const;

export type PatternContentType = (typeof patternContentTypes)[number];

export function isPatternContentType(
  value: unknown,
): value is PatternContentType {
  return (patternContentTypes as readonly unknown[]).includes(value);
}

/** The kinds of file a pattern can have attached. */
export const patternAttachmentKinds = [
  "pdf",
  "image",
] as const satisfies readonly FileKind[];

/** Estimated hours are kept to this many decimals, e.g. 2.5 or 0.25 hours. */
export const hoursDigits = 2;
