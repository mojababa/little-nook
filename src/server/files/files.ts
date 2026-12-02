import { randomUUID } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { files } from "@/db/schema";
import { fileKindOf, fileKinds, type FileKind } from "@/lib/files";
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
// URLs for the workspace's own files.

/** A workspace context with object storage, for services that keep files. */
export type StorageContext = WorkspaceContext & { files: FileStore };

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
  /** To pass to `recordUpload` once the browser has uploaded the file. */
  key: string;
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
  const type = contentType.split(";")[0].trim().toLowerCase();
  const kind = fileKindOf(type);
  if (!kind || !accept.includes(kind) || !Number.isInteger(size) || size < 1) {
    return err("unsupported-file-type");
  }
  if (size > fileKinds[kind].maxBytes) return err("file-too-large");
  return ok({ kind, type });
}

const workspaceFolder = (ctx: WorkspaceContext) =>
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
 * Records the upload at `key` (from `prepareUpload`), named `name`, in
 * `db` (the caller's transaction, so the file and what it is attached to
 * are saved together). What arrived is checked against `accept` again, and
 * removed when it doesn't fit.
 */
export async function recordUpload(
  ctx: StorageContext,
  db: Executor,
  upload: { key: string; name: string },
  accept: readonly FileKind[],
): Promise<Result<StoredFile, UploadError>> {
  const folder = workspaceFolder(ctx);
  if (
    !upload.key.startsWith(folder) ||
    !isId(upload.key.slice(folder.length))
  ) {
    return err("upload-missing");
  }
  const object = await ctx.files.stat(upload.key);
  if (!object) return err("upload-missing");
  const checked = checkFile(object.contentType, object.size, accept);
  if (!checked.ok) {
    await ctx.files.delete(upload.key);
    return checked;
  }

  const name = cleanName(upload.name);
  const [file] = await db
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
 * Deletes the workspace's files `fileIds`, with what they are attached to,
 * in `db` (the caller's transaction), then their stored bytes. Run it in a
 * transaction: when storage fails, it throws, and the files stay.
 */
export async function deleteFiles(
  ctx: StorageContext,
  db: Executor,
  fileIds: readonly string[],
): Promise<void> {
  if (!fileIds.length) return;
  const deleted = await db
    .delete(files)
    .where(
      and(
        inArray(files.id, [...fileIds]),
        eq(files.workspaceId, ctx.workspaceId),
      ),
    )
    .returning({ key: files.key });
  for (const { key } of deleted) await ctx.files.delete(key);
}
