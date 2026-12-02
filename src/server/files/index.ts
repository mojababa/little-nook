import "server-only";

import path from "node:path";

import {
  localFileStore,
  s3FileStore,
  type FileStore,
  type LocalFileStore,
} from "./store";

/**
 * The app's object storage, picked from the environment: Cloudflare R2 when
 * `R2_BUCKET` is set, else the local stand-in, which keeps files under
 * `FILE_STORAGE_DIR` (default `.local-files`). Deployments on Vercel must
 * configure R2: they have no disk to keep files on.
 */
function fileStoreFromEnv(): { store: FileStore; local?: LocalFileStore } {
  const env = process.env;
  if (env.R2_BUCKET) {
    if (
      !env.R2_ACCOUNT_ID ||
      !env.R2_ACCESS_KEY_ID ||
      !env.R2_SECRET_ACCESS_KEY
    ) {
      throw new Error(
        "R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY must be set",
      );
    }
    const store = s3FileStore({
      endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      bucket: env.R2_BUCKET,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    });
    return { store };
  }
  if (env.VERCEL) throw new Error("R2_BUCKET is not set");
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  const local = localFileStore({
    // Not a file to bundle: chosen at runtime, and never used on Vercel.
    dir: path.resolve(
      /*turbopackIgnore: true*/ env.FILE_STORAGE_DIR || ".local-files",
    ),
    secret,
  });
  return { store: local, local };
}

let chosen: ReturnType<typeof fileStoreFromEnv> | undefined;

/** The app's object storage. Only adapters (actions, route handlers) call this. */
export function getFileStore(): FileStore {
  chosen ??= fileStoreFromEnv();
  return chosen.store;
}

/**
 * The local stand-in, when it is the app's storage: for the route its URLs
 * point to. Undefined when files are kept in R2.
 */
export function getLocalFileStore(): LocalFileStore | undefined {
  chosen ??= fileStoreFromEnv();
  return chosen.local;
}
