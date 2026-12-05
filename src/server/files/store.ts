import { createHmac, timingSafeEqual } from "node:crypto";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { AwsClient, AwsV4Signer } from "aws4fetch";

/** What object storage holds at a key. */
export type StoredObject = {
  contentType: string;
  /** In bytes. */
  size: number;
};

/** Where the browser sends a file's bytes: a PUT of the file as its body. */
export type UploadTarget = {
  url: string;
  /** To send with the PUT. */
  headers: Record<string, string>;
};

/**
 * Object storage for uploaded files. Browsers upload and download directly
 * through the short-lived signed URLs it hands out, so file bytes never pass
 * through the app's server functions. Deciding who may have a URL is the
 * files module's job (./files.ts), not the store's.
 */
export type FileStore = {
  /**
   * A URL that accepts exactly this object at `key` (its type and size are
   * part of the signature) for a few minutes.
   */
  uploadUrl(key: string, object: StoredObject): Promise<UploadTarget>;
  /**
   * A URL that serves the object at `key` for at least an hour, named
   * `name`: shown in the browser, or saved when `download`. It stays the
   * same within the hour, so browsers can cache what it serves.
   */
  downloadUrl(
    key: string,
    options: { name: string; download: boolean },
  ): Promise<string>;
  /** The object at `key`, or undefined when nothing is stored there. */
  stat(key: string): Promise<StoredObject | undefined>;
  /**
   * Stores a copy of the object at `from` at `to`, which then stays when
   * `from` is removed. Throws when nothing is stored at `from`.
   */
  copy(from: string, to: string): Promise<void>;
  /** Removes the object at `key`, if there is one. */
  delete(key: string): Promise<void>;
};

const uploadSeconds = 10 * 60;
const hourMs = 60 * 60 * 1000;

/**
 * The start of the current hour, which download URLs are signed at and
 * stay valid for two hours from, so a URL is the same all hour long and
 * still good for at least an hour after it is handed out.
 */
function downloadWindow(now = Date.now()) {
  const start = Math.floor(now / hourMs) * hourMs;
  return { start, expires: start + 2 * hourMs };
}

/** `value` percent-encoded as RFC 5987 asks of an extended parameter. */
const rfc5987 = (value: string) =>
  encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** A Content-Disposition header that keeps `name`'s letters (č, š). */
export function contentDisposition(name: string, download: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${rfc5987(name)}`;
}

// ── S3-compatible storage (Cloudflare R2 in production) ───────────────────────

export type S3StoreConfig = {
  /** e.g. https://<account id>.r2.cloudflarestorage.com */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/**
 * Cloudflare R2 through its S3-compatible API, addressed path-style. The
 * bucket must allow the app's origin to PUT and GET (CORS): see the README.
 */
export function s3FileStore(config: S3StoreConfig): FileStore {
  const credentials = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
  };
  const client = new AwsClient(credentials);
  const objectUrl = (key: string) =>
    new URL(`${config.endpoint.replace(/\/+$/, "")}/${config.bucket}/${key}`);

  return {
    async uploadUrl(key, object) {
      const url = objectUrl(key);
      url.searchParams.set("X-Amz-Expires", String(uploadSeconds));
      const signed = await new AwsV4Signer({
        ...credentials,
        method: "PUT",
        url: url.toString(),
        // Signed, so the upload must be exactly this type and size. The
        // browser sets Content-Length from the body itself.
        headers: {
          "content-type": object.contentType,
          "content-length": String(object.size),
        },
        signQuery: true,
        allHeaders: true,
      }).sign();
      return {
        url: signed.url.toString(),
        headers: { "Content-Type": object.contentType },
      };
    },

    async downloadUrl(key, { name, download }) {
      const { start, expires } = downloadWindow();
      const url = objectUrl(key);
      url.searchParams.set("X-Amz-Expires", String((expires - start) / 1000));
      url.searchParams.set(
        "response-content-disposition",
        contentDisposition(name, download),
      );
      url.searchParams.set("response-cache-control", "private, max-age=3600");
      const signed = await new AwsV4Signer({
        ...credentials,
        method: "GET",
        url: url.toString(),
        signQuery: true,
        datetime: new Date(start).toISOString().replace(/[:-]|\.\d{3}/g, ""),
      }).sign();
      return signed.url.toString();
    },

    async stat(key) {
      const response = await client.fetch(objectUrl(key), { method: "HEAD" });
      if (response.status === 404) return undefined;
      if (!response.ok) {
        throw new Error(`Storage refused HEAD ${key} (${response.status})`);
      }
      return {
        contentType: response.headers.get("content-type") ?? "",
        size: Number(response.headers.get("content-length") ?? 0),
      };
    },

    async copy(from, to) {
      const response = await client.fetch(objectUrl(to), {
        method: "PUT",
        headers: {
          "x-amz-copy-source": `/${config.bucket}/${from.split("/").map(encodeURIComponent).join("/")}`,
        },
      });
      if (!response.ok) {
        throw new Error(`Storage refused to copy ${from} (${response.status})`);
      }
    },

    async delete(key) {
      const response = await client.fetch(objectUrl(key), {
        method: "DELETE",
      });
      if (!response.ok && response.status !== 404) {
        throw new Error(`Storage refused DELETE ${key} (${response.status})`);
      }
    },
  };
}

// ── Local disk (development, tests, CI) ───────────────────────────────────────

/**
 * A stand-in for R2 that keeps files on disk and hands out signed URLs to
 * the app's own route (src/app/api/local-files), which calls `receive` and
 * `serve`. For development and tests only: hosted deployments have no disk
 * to keep files on.
 */
export type LocalFileStore = FileStore & {
  /** Stores a PUT to an upload URL, or refuses it (4xx). */
  receive(request: Request): Promise<Response>;
  /** Answers a GET of a download URL. */
  serve(request: Request): Promise<Response>;
};

const safeKey = /^[\w-]+(\/[\w-]+)*$/;

/** The route that calls `receive` and `serve`. */
const routePath = "/api/local-files";

export function localFileStore(options: {
  /** The folder to keep files in. */
  dir: string;
  /** Signs the URLs. */
  secret: string;
}): LocalFileStore {
  const filePath = (key: string) => {
    if (!safeKey.test(key)) throw new Error(`Unexpected storage key ${key}`);
    return path.join(options.dir, ...key.split("/"));
  };
  const metaPath = (key: string) => `${filePath(key)}.meta.json`;

  const signature = (method: string, key: string, params: URLSearchParams) =>
    createHmac("sha256", options.secret)
      .update(`${method}\n${key}\n${params.toString()}`)
      .digest("base64url");

  function signedUrl(method: string, key: string, params: URLSearchParams) {
    params.sort();
    params.set("signature", signature(method, key, params));
    return `${routePath}/${key}?${params}`;
  }

  /**
   * The key a request to a signed URL is for, with the URL's parameters,
   * when its signature holds and it hasn't expired.
   */
  function verified(request: Request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${routePath}/`)) return undefined;
    const key = decodeURIComponent(url.pathname.slice(routePath.length + 1));
    if (!safeKey.test(key)) return undefined;
    const params = new URLSearchParams(url.searchParams);
    const given = Buffer.from(params.get("signature") ?? "");
    params.delete("signature");
    params.sort();
    const expected = Buffer.from(signature(request.method, key, params));
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return undefined;
    if (Number(params.get("expires")) < Date.now()) return undefined;
    return { key, params };
  }

  async function stat(key: string): Promise<StoredObject | undefined> {
    try {
      return JSON.parse(await readFile(metaPath(key), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  return {
    async uploadUrl(key, object) {
      const params = new URLSearchParams({
        expires: String(Date.now() + uploadSeconds * 1000),
        type: object.contentType,
        size: String(object.size),
      });
      return {
        url: signedUrl("PUT", key, params),
        headers: { "Content-Type": object.contentType },
      };
    },

    async downloadUrl(key, { name, download }) {
      const params = new URLSearchParams({
        expires: String(downloadWindow().expires),
        name,
        download: download ? "1" : "0",
      });
      return signedUrl("GET", key, params);
    },

    stat,

    async copy(from, to) {
      await mkdir(path.dirname(filePath(to)), { recursive: true });
      await copyFile(filePath(from), filePath(to));
      await copyFile(metaPath(from), metaPath(to));
    },

    async delete(key) {
      await rm(filePath(key), { force: true });
      await rm(metaPath(key), { force: true });
    },

    async receive(request) {
      const signed = verified(request);
      if (!signed) return new Response("Forbidden", { status: 403 });
      const { key, params } = signed;
      const contentType = params.get("type") ?? "";
      if (request.headers.get("content-type") !== contentType) {
        return new Response("Wrong Content-Type", { status: 403 });
      }
      const body = Buffer.from(await request.arrayBuffer());
      if (body.length !== Number(params.get("size"))) {
        return new Response("Wrong size", { status: 403 });
      }
      await mkdir(path.dirname(filePath(key)), { recursive: true });
      await writeFile(filePath(key), body);
      const meta: StoredObject = { contentType, size: body.length };
      await writeFile(metaPath(key), JSON.stringify(meta));
      return new Response(null, { status: 200 });
    },

    async serve(request) {
      const signed = verified(request);
      if (!signed) return new Response("Forbidden", { status: 403 });
      const { key, params } = signed;
      const object = await stat(key);
      if (!object) return new Response("Not found", { status: 404 });
      return new Response(new Uint8Array(await readFile(filePath(key))), {
        headers: {
          "Content-Type": object.contentType,
          "Content-Length": String(object.size),
          "Content-Disposition": contentDisposition(
            params.get("name") ?? "file",
            params.get("download") === "1",
          ),
          "Cache-Control": "private, max-age=3600",
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
  };
}
