import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll } from "vitest";

import { localFileStore, type UploadTarget } from "@/server/files/store";

const origin = "http://localhost:3000";

/**
 * Object storage for a test file: the local stand-in, on a temporary folder
 * removed when the file finishes. `put` uploads to a URL it handed out, as
 * the browser does.
 */
export function createTestFileStore() {
  const dir = mkdtempSync(path.join(tmpdir(), "little-nook-files-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const store = localFileStore({ dir, secret: "integration-test-secret" });

  return {
    store,
    /** PUTs `body` to `target`; throws when the store refuses it. */
    async put(target: UploadTarget, body: string | Uint8Array<ArrayBuffer>) {
      const response = await store.receive(
        new Request(new URL(target.url, origin), {
          method: "PUT",
          headers: target.headers,
          body,
        }),
      );
      if (!response.ok) {
        throw new Error(`Upload refused: ${await response.text()}`);
      }
    },
    /** GETs a download URL it handed out. */
    get(url: string) {
      return store.serve(new Request(new URL(url, origin)));
    },
  };
}
