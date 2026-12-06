import type { FileKind } from "./files";

/** The kinds of file an offer's photos can be: only images. */
export const offerPhotoKinds = ["image"] as const satisfies readonly FileKind[];
