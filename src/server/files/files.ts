import { randomUUID } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { files } from "@/db/schema";
import {
  bareContentType,
  fileKindOf,
  fileKinds,
  type FileKind,
} from "@/lib/files";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { err, ok, type Result } from "@/server/result";

import type { FileStore, UploadTarget } from "./store";

// Uploads, for whatever they are attached to (pattern PDFs and images, later
// avatars and photos). An upload takes three steps:
//
// 1. `prepareUpload` checks the file's type and size, and hands out a URL
//    the browser PUTs it to, at a key under the workspace's own folder.
// 2. The browser uploads it straight to storage.
// 3. `recordUpload` checks what arrived and records it, in the transaction
//    of whoever attaches it.
//
// Files are then downloaded through `fileDownloadUrl`, which only hands out
// URLs for the workspace's own files, and removed with `deleteFiles`.
//
// Uploads prepared but never recorded leave their bytes in storage: nothing
// clears them up yet.

/** A workspace context with object storage, for services that keep files. */
export type StorageContext = WorkspaceContext & { files: FileStore };

/** A storage context whose queries may run in a transaction in progress. */
type StorageExecutor = Omit<StorageContext, "db"> & { db: Executor };

export type UploadError =
  | "unsupported-file-type"
  | "file-too-large"
  /** It never arrived, was recorded already, or isn't the workspace's. */
  | "upload-missing";

export type UploadRequest = {
  /** The file's name on the uploader's device. */
  name: string;
  contentType: string;
  /** In bytes. */
  size: number;
};

export type PreparedUpload = UploadTarget & {
  /** Names the upload to `recordUpload` once the browser has sent it. */
  key: string;
};

/** A finished upload, as the browser reports it to be recorded. */
export type Upload = {
  /** From `prepareUpload`. */
  key: string;
  /** The file's name on the uploader's device. */
  name: string;
};

export type StoredFile = {
  id: string;
  name: string;
  kind: FileKind;
  size: number;
};

/**
 * The kind of a file of `contentType` and `size`, with its type as
 * stored, when it is one of `accept`.
 */
function checkFile(
  contentType: string,
  size: number,
  accept: readonly FileKind[],
): Result<{ kind: FileKind; type: string }, UploadError> {
  const kind = fileKindOf(contentType);
  if (!kind || !accept.includes(kind) || !Number.isInteger(size) || size < 1) {
    return err("unsupported-file-type");
  }
  if (size > fileKinds[kind].maxBytes) return err("file-too-large");
  return ok({ kind, type: bareContentType(contentType) });
}

/** Every key of the workspace's files starts with this. */
const workspaceFolder = (ctx: { workspaceId: string }) =>
  `workspaces/${ctx.workspaceId}/`;

/**
 * Where the browser uploads a file of the kinds in `accept`, or why it
 * can't. The upload is the workspace's once `recordUpload` records it.
 */
export async function prepareUpload(
  ctx: StorageContext,
  request: UploadRequest,
  accept: readonly FileKind[],
): Promise<Result<PreparedUpload, UploadError>> {
  const checked = checkFile(request.contentType, request.size, accept);
  if (!checked.ok) return checked;
  const key = `${workspaceFolder(ctx)}${randomUUID()}`;
  const target = await ctx.files.uploadUrl(key, {
    contentType: checked.value.type,
    size: request.size,
  });
  return ok({ key, ...target });
}

/** `name` as shown and downloaded: without folders or control characters. */
function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return clean.slice(0, 200) || "file";
}

/**
 * Records `upload` as the workspace's file. Pass the transaction that
 * attaches it as `ctx.db`, so the file and what it is attached to are saved
 * together. What arrived is checked against `accept` again, and removed
 * when it doesn't fit.
 */
export async function recordUpload(
  ctx: StorageExecutor,
  upload: Upload,
  accept: readonly FileKind[],
): Promise<Result<StoredFile, UploadError>> {
  const folder = workspaceFolder(ctx);
  if (
    !upload.key.startsWith(folder) ||
    !isId(upload.key.slice(folder.length))
  ) {
    return err("upload-missing");
  }
  // Before anything below deletes what doesn't fit `accept`: a recorded
  // file's bytes are never at stake.
  const [recorded] = await ctx.db
    .select({ id: files.id })
    .from(files)
    .where(eq(files.key, upload.key));
  if (recorded) return err("upload-missing");
  const object = await ctx.files.stat(upload.key);
  if (!object) return err("upload-missing");
  const checked = checkFile(object.contentType, object.size, accept);
  if (!checked.ok) {
    await ctx.files.delete(upload.key);
    return checked;
  }

  const name = cleanName(upload.name);
  const [file] = await ctx.db
    .insert(files)
    .values({
      workspaceId: ctx.workspaceId,
      key: upload.key,
      name,
      contentType: object.contentType,
      size: object.size,
    })
    .onConflictDoNothing({ target: files.key })
    .returning({ id: files.id });
  if (!file) return err("upload-missing");
  return ok({
    id: file.id,
    name,
    kind: checked.value.kind,
    size: object.size,
  });
}

/**
 * A short-lived URL for one of the workspace's files, shown in the browser
 * or, when `download`, saved. Undefined when the workspace has no such file.
 *
 * Anyone holding the URL can use it until it expires (up to two hours, see
 * `FileStore.downloadUrl`), even after leaving the workspace.
 */
export async function fileDownloadUrl(
  ctx: StorageContext,
  fileId: string,
  options: { download: boolean },
): Promise<string | undefined> {
  if (!isId(fileId)) return undefined;
  const [file] = await ctx.db
    .select({ key: files.key, name: files.name })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.workspaceId, ctx.workspaceId)));
  if (!file) return undefined;
  return ctx.files.downloadUrl(file.key, {
    name: file.name,
    download: options.download,
  });
}

/**
 * Deletes the workspace's files `fileIds` and what they are attached to,
 * in `ctx.db` (the caller's transaction). Their bytes stay in storage until
 * the caller runs the returned clean-up, once the transaction has
 * committed: a rolled-back delete then never loses a file's bytes.
 */
export async function deleteFiles(
  ctx: StorageExecutor,
  fileIds: readonly string[],
): Promise<() => Promise<void>> {
  const deleted = fileIds.length
    ? await ctx.db
        .delete(files)
        .where(
          and(
            inArray(files.id, [...fileIds]),
            eq(files.workspaceId, ctx.workspaceId),
          ),
        )
        .returning({ key: files.key })
    : [];
  return async () => {
    for (const { key } of deleted) {
      try {
        await ctx.files.delete(key);
      } catch (error) {
        // The file is gone from the app; its bytes are only orphaned.
        console.error(`Couldn't delete stored file ${key}`, error);
      }
    }
  };
}
