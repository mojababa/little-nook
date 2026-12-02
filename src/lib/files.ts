const mb = 1024 * 1024;

/**
 * The kinds of file the app takes uploads of, with the types it accepts
 * for each and how big one may be. Images are only those every browser
 * shows (no SVG, which can carry scripts, or HEIC).
 */
export const fileKinds = {
  pdf: { types: ["application/pdf"], maxBytes: 50 * mb },
  image: {
    types: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    maxBytes: 15 * mb,
  },
} as const satisfies Record<
  string,
  { types: readonly string[]; maxBytes: number }
>;

export type FileKind = keyof typeof fileKinds;

/** The kind of file of type `contentType`, when it is one the app takes. */
export function fileKindOf(contentType: string): FileKind | undefined {
  const type = contentType.split(";")[0].trim().toLowerCase();
  return (Object.keys(fileKinds) as FileKind[]).find((kind) =>
    (fileKinds[kind].types as readonly string[]).includes(type),
  );
}

/** For a file input's `accept`: the types of `kinds`. */
export function acceptedTypes(kinds: readonly FileKind[]): string {
  return kinds.flatMap((kind) => fileKinds[kind].types).join(",");
}

/** Whole megabytes, for telling people the limit. */
export const megabytes = (bytes: number) => Math.round(bytes / mb);
