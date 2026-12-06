"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { fileKindOf, fileKinds, type FileKind } from "@/lib/files";
import type {
  PreparedUpload,
  Upload,
  UploadRequest,
} from "@/server/files/files";
import type { Result } from "@/server/result";

/** Why the browser itself refused, or failed, an upload. */
export type BrowserUploadError =
  "unsupported-file-type" | "file-too-large" | "upload-failed";

/**
 * Uploads `file` as the shared upload service takes it (src/server/files):
 * `prepare` hands out where to send it, the browser sends it straight to
 * storage, and `record` attaches it to whatever it is for. Returns why it
 * was refused, if it was; throws when a request fails on the way.
 */
export async function uploadFile<E extends string>(
  file: File,
  accept: readonly FileKind[],
  steps: {
    prepare: (request: UploadRequest) => Promise<Result<PreparedUpload, E>>;
    record: (upload: Upload) => Promise<{ error: E | null }>;
  },
): Promise<E | BrowserUploadError | null> {
  // Checked again on the server; this saves uploading what it will refuse.
  const kind = fileKindOf(file.type);
  if (!kind || !accept.includes(kind)) return "unsupported-file-type";
  if (file.size > fileKinds[kind].maxBytes) return "file-too-large";

  const prepared = await steps.prepare({
    name: file.name,
    contentType: file.type,
    size: file.size,
  });
  if (!prepared.ok) return prepared.error;
  const response = await fetch(prepared.value.url, {
    method: "PUT",
    headers: prepared.value.headers,
    body: file,
  });
  if (!response.ok) return "upload-failed";
  return (await steps.record({ key: prepared.value.key, name: file.name }))
    .error;
}

type QueuedUpload<E> = { id: string; name: string; error?: E };

/**
 * Uploads several files one after another with `send`, each listed (see
 * `UploadQueue`) until it is done, or with why it failed.
 */
export function useUploadQueue<E extends string>(
  send: (file: File) => Promise<E | null>,
  /** For a file whose upload, or action, fails on the way. */
  failed: E,
) {
  const [uploads, setUploads] = useState<QueuedUpload<E>[]>([]);

  async function upload(files: File[]) {
    // A new choice starts afresh: earlier failures were seen.
    setUploads((current) => current.filter((each) => !each.error));
    for (const file of files) {
      const entry = { id: crypto.randomUUID(), name: file.name };
      setUploads((current) => [...current, entry]);
      // A dropped connection fails this file only.
      const error = await send(file).catch((): E => failed);
      setUploads((current) =>
        error
          ? current.map((each) =>
              each.id === entry.id ? { ...each, error } : each,
            )
          : current.filter((each) => each.id !== entry.id),
      );
    }
  }

  return {
    uploads,
    uploading: uploads.some((each) => !each.error),
    upload,
  };
}

/** The files `useUploadQueue` is sending, and those that failed. */
export function UploadQueue<E extends string>({
  uploads,
  uploadingLabel,
  failedLabel,
}: {
  uploads: QueuedUpload<E>[];
  uploadingLabel: (name: string) => string;
  failedLabel: (name: string, error: E) => string;
}) {
  if (uploads.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-sm" aria-live="polite">
      {uploads.map((each) =>
        each.error ? (
          <li key={each.id} role="alert" className="text-destructive">
            {failedLabel(each.name, each.error)}
          </li>
        ) : (
          <li key={each.id} className="flex items-center gap-2">
            <Loader2 aria-hidden className="size-4 animate-spin" />
            {uploadingLabel(each.name)}
          </li>
        ),
      )}
    </ul>
  );
}
