import { randomUUID } from "node:crypto";

import { and, eq, inArray, or, type SQL } from "drizzle-orm";

import type { Executor } from "@/db/client";
import { files } from "@/db/schema";
import {
  bareContentType,
  fileKindOf,
  fileKinds,
  type FileKind,
} from "@/lib/files";
import type { MemberContext } from "@/server/accounts/workspace-context";
import type { WorkspaceContext } from "@/server/context";
import { isId } from "@/server/inventory/values";
import { err, ok, type Result } from "@/server/result";

import type { FileStore, UploadTarget } from "./store";

// Uploads, for whatever they are attached to (pattern PDFs and images,
// avatars, later photos). Each file has an owner: a workspace, or a single
// user for what is theirs alone (their avatar). An upload takes three steps:
//
// 1. `prepareUpload` checks the file's type and size, and hands out a URL
//    the browser PUTs it to, at a key under the owner's own folder.
// 2. The browser uploads it straight to storage.
// 3. `recordUpload` checks what arrived and records it, in the transaction
//    of whoever attaches it.
//
// Files are then downloaded through `fileDownloadUrl`, which only hands out
// URLs for the files of the workspace and user asking, copied with
// `copyFiles` (a project keeps copies of its pattern's) and removed with
// `deleteFiles`.
//
// Uploads prepared but never recorded leave their bytes in storage: nothing
// clears them up yet.

/** A workspace context with object storage, for services that keep files. */
export type StorageContext = WorkspaceContext & { files: FileStore };

/**
 * The database and object storage, for what reads or changes both. Its
 * queries may run in a transaction in progress.
 */
type FileAccess = { db: Executor; files: FileStore };

/**
 * Who a file belongs to, and so who may download it: from
 * `workspaceFiles` or `userFiles`.
 */
export type FileOwner = {
  /** Every key of the owner's files starts with this. */
  folder: string;
  /** The owner's column in `files`. */
  column: { workspaceId: string } | { userId: string };
  /** Matches the owner's files. */
  owns: SQL;
};

/** The workspace's files, e.g. those attached to its patterns. */
export const workspaceFiles = ({
  workspaceId,
}: {
  workspaceId: string;
}): FileOwner => ({
  folder: `workspaces/${workspaceId}/`,
  column: { workspaceId },
  owns: eq(files.workspaceId, workspaceId),
});

/** The files that are only the user's, e.g. their avatar. */
export const userFiles = ({ userId }: { userId: string }): FileOwner => ({
  folder: `users/${userId}/`,
  column: { userId },
  owns: eq(files.userId, userId),
});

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

/**
 * Where the browser uploads a file of the kinds in `accept`, or why it
 * can't. The upload is `owner`'s once `recordUpload` records it.
 */
export async function prepareUpload(
  ctx: { files: FileStore },
  owner: FileOwner,
  request: UploadRequest,
  accept: readonly FileKind[],
): Promise<Result<PreparedUpload, UploadError>> {
  const checked = checkFile(request.contentType, request.size, accept);
  if (!checked.ok) return checked;
  const key = `${owner.folder}${randomUUID()}`;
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
 * Records `upload` as `owner`'s file: only an upload prepared for them.
 * Pass the transaction that attaches it as `ctx.db`, so the file and what
 * it is attached to are saved together. What arrived is checked against
 * `accept` again, and removed when it doesn't fit.
 */
export async function recordUpload(
  ctx: FileAccess,
  owner: FileOwner,
  upload: Upload,
  accept: readonly FileKind[],
): Promise<Result<StoredFile, UploadError>> {
  const folder = owner.folder;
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
      ...owner.column,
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
 * A short-lived URL for one of the workspace's files, or of the member's
 * own (`ctx.userId`), shown in the browser or, when `download`, saved.
 * Undefined when they have no such file.
 *
 * Anyone holding the URL can use it until it expires (up to two hours, see
 * `FileStore.downloadUrl`), even after leaving the workspace.
 */
export async function fileDownloadUrl(
  ctx: StorageContext & Pick<MemberContext, "userId">,
  fileId: string,
  options: { download: boolean },
): Promise<string | undefined> {
  if (!isId(fileId)) return undefined;
  const [file] = await ctx.db
    .select({ key: files.key, name: files.name })
    .from(files)
    .where(
      and(
        eq(files.id, fileId),
        or(workspaceFiles(ctx).owns, userFiles(ctx).owns),
      ),
    );
  if (!file) return undefined;
  return ctx.files.downloadUrl(file.key, {
    name: file.name,
    download: options.download,
  });
}

/**
 * Deletes `owner`'s files `fileIds` and what they are attached to, in
 * `ctx.db` (the caller's transaction). Their bytes stay in storage until
 * the caller runs the returned clean-up, once the transaction has
 * committed: a rolled-back delete then never loses a file's bytes.
 */
export async function deleteFiles(
  ctx: FileAccess,
  owner: FileOwner,
  fileIds: readonly string[],
): Promise<() => Promise<void>> {
  if (!fileIds.length) return async () => {};
  return deleteWhere(ctx, and(owner.owns, inArray(files.id, [...fileIds]))!);
}

/** The copies `copyFiles` made, and how to take back their stored bytes. */
export type CopiedFiles = {
  /** The copy's id by the original's id. */
  copies: Map<string, string>;
  /**
   * Deletes the copies' stored bytes: for the caller to run when its
   * transaction, which recorded them, doesn't commit.
   */
  discard: () => Promise<void>;
};

/**
 * Copies `owner`'s files `fileIds`, bytes and all, recording the copies in
 * `ctx.db` (the caller's transaction), so that what they are attached to
 * keeps them when the originals are deleted.
 */
export async function copyFiles(
  ctx: FileAccess,
  owner: FileOwner,
  fileIds: readonly string[],
): Promise<CopiedFiles> {
  const copies = new Map<string, string>();
  const copiedKeys: string[] = [];
  const discard = async () => {
    for (const key of copiedKeys) {
      try {
        await ctx.files.delete(key);
      } catch (error) {
        // Never recorded: its bytes are only orphaned.
        console.error(`Couldn't delete stored copy ${key}`, error);
      }
    }
  };
  if (!fileIds.length) return { copies, discard };

  const originals = await ctx.db
    .select({
      id: files.id,
      key: files.key,
      name: files.name,
      contentType: files.contentType,
      size: files.size,
    })
    .from(files)
    .where(and(owner.owns, inArray(files.id, [...fileIds])));
  try {
    for (const { id, key: original, ...file } of originals) {
      const key = `${owner.folder}${randomUUID()}`;
      await ctx.files.copy(original, key);
      copiedKeys.push(key);
      const [copy] = await ctx.db
        .insert(files)
        .values({ ...owner.column, key, ...file })
        .returning({ id: files.id });
      copies.set(id, copy.id);
    }
  } catch (error) {
    await discard();
    throw error;
  }
  return { copies, discard };
}

/**
 * Deletes every one of `owner`'s files, as `deleteFiles` does: for when
 * the owner goes.
 */
export function deleteEveryFile(
  ctx: FileAccess,
  owner: FileOwner,
): Promise<() => Promise<void>> {
  return deleteWhere(ctx, owner.owns);
}

async function deleteWhere(
  ctx: FileAccess,
  condition: SQL,
): Promise<() => Promise<void>> {
  const deleted = await ctx.db
    .delete(files)
    .where(condition)
    .returning({ key: files.key });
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
