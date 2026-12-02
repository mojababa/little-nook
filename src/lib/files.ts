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

/** `contentType` without parameters, in lower case: image/png. */
export function bareContentType(contentType: string): string {
  return contentType.split(";")[0].trim().toLowerCase();
}

/** The kind of file of type `contentType`, when it is one the app takes. */
export function fileKindOf(contentType: string): FileKind | undefined {
  const type = bareContentType(contentType);
  return (Object.keys(fileKinds) as FileKind[]).find((kind) =>
    (fileKinds[kind].types as readonly string[]).includes(type),
  );
}

/** For a file input's `accept`: the types of `kinds`. */
export function acceptedTypes(kinds: readonly FileKind[]): string {
  return kinds.flatMap((kind) => fileKinds[kind].types).join(",");
}

/** The size limits, in whole megabytes, as the messages that name them take. */
export const fileLimits = {
  pdfMb: fileKinds.pdf.maxBytes / mb,
  imageMb: fileKinds.image.maxBytes / mb,
};

/**
 * Where pages link to a stored file: the app's own route, which checks it
 * is the workspace's and redirects to storage (src/app/api/files). Shown
 * in the browser, or saved when `download`.
 */
export function fileUrl(fileId: string, options?: { download: boolean }) {
  return `/api/files/${fileId}${options?.download ? "?download=1" : ""}`;
}
