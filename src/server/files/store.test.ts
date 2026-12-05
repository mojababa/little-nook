import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { localFileStore, s3FileStore, type LocalFileStore } from "./store";

const origin = "http://localhost:3000";
const key = "workspaces/7a1c0f9e-1111-4222-8333-944455556666/file-1";

describe("local file store", () => {
  let dir: string;
  let store: LocalFileStore;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "little-nook-files-"));
    store = localFileStore({ dir, secret: "test-secret" });
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  /** PUTs `body` to the upload target as a browser would. */
  async function put(
    target: { url: string; headers: Record<string, string> },
    body: string,
    headers = target.headers,
  ) {
    return store.receive(
      new Request(new URL(target.url, origin), {
        method: "PUT",
        headers,
        body,
      }),
    );
  }

  /** GETs `url` as a browser would. */
  const get = (url: string) => store.serve(new Request(new URL(url, origin)));

  test("stores an upload and serves it back by its download URL", async () => {
    const target = await store.uploadUrl(key, {
      contentType: "application/pdf",
      size: 5,
    });
    expect((await put(target, "%PDF-")).status).toBe(200);

    expect(await store.stat(key)).toEqual({
      contentType: "application/pdf",
      size: 5,
    });
    const response = await get(
      await store.downloadUrl(key, { name: "Zeka.pdf", download: false }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("%PDF-");
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(/^inline;/);
  });

  test("refuses an upload of another size or type than was signed", async () => {
    const target = await store.uploadUrl(key, {
      contentType: "image/png",
      size: 3,
    });
    expect((await put(target, "four")).status).toBe(403);
    expect(
      (await put(target, "abc", { "Content-Type": "image/svg+xml" })).status,
    ).toBe(403);
    expect(await store.stat(key)).toBeUndefined();
  });

  test("refuses URLs that were tampered with", async () => {
    const target = await store.uploadUrl(key, {
      contentType: "image/png",
      size: 3,
    });
    const bigger = target.url.replace("size=3", "size=4");
    expect((await put({ ...target, url: bigger }, "abcd")).status).toBe(403);

    expect((await put(target, "abc")).status).toBe(200);
    const download = await store.downloadUrl(key, {
      name: "a.png",
      download: false,
    });
    const otherKey = download.replace("file-1", "file-2");
    expect((await get(otherKey)).status).toBe(403);
    expect((await get(download)).status).toBe(200);
  });

  test("deletes what it stores", async () => {
    const target = await store.uploadUrl(key, {
      contentType: "image/png",
      size: 3,
    });
    await put(target, "abc");
    await store.delete(key);
    expect(await store.stat(key)).toBeUndefined();
    await store.delete(key); // Already gone: no error.
  });

  test("copies what it stores to a new key, independent of the original", async () => {
    const target = await store.uploadUrl(key, {
      contentType: "application/pdf",
      size: 5,
    });
    await put(target, "%PDF-");
    const copyKey = key.replace("file-1", "file-2");

    await store.copy(key, copyKey);
    await store.delete(key);

    expect(await store.stat(copyKey)).toEqual({
      contentType: "application/pdf",
      size: 5,
    });
    const response = await get(
      await store.downloadUrl(copyKey, { name: "Zeka.pdf", download: false }),
    );
    expect(await response.text()).toBe("%PDF-");
  });
});

describe("S3 file store", () => {
  const store = s3FileStore({
    endpoint: "https://account.r2.cloudflarestorage.com",
    bucket: "little-nook",
    accessKeyId: "AKIDEXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
  });

  test("signs uploads for exactly the file's type and size", async () => {
    const target = await store.uploadUrl(key, {
      contentType: "application/pdf",
      size: 1234,
    });
    const url = new URL(target.url);
    expect(url.origin + url.pathname).toBe(
      `https://account.r2.cloudflarestorage.com/little-nook/${key}`,
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-length;content-type;host",
    );
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(target.headers).toEqual({ "Content-Type": "application/pdf" });
  });

  test("hands out the same download URL all hour, named for the file", async () => {
    const options = { name: "Šal.pdf", download: true };
    const first = await store.downloadUrl(key, options);
    expect(await store.downloadUrl(key, options)).toBe(first);
    const url = new URL(first);
    expect(url.searchParams.get("response-content-disposition")).toBe(
      `attachment; filename="_al.pdf"; filename*=UTF-8''%C5%A0al.pdf`,
    );
    expect(url.searchParams.get("X-Amz-Expires")).toBe("7200");
  });

  test("percent-encodes what a header's extended file name may not hold", async () => {
    const url = new URL(
      await store.downloadUrl(key, {
        name: "Bunny's ears (v2)*.pdf",
        download: true,
      }),
    );
    expect(url.searchParams.get("response-content-disposition")).toBe(
      `attachment; filename="Bunny's ears (v2)*.pdf"; filename*=UTF-8''Bunny%27s%20ears%20%28v2%29%2A.pdf`,
    );
  });
});
