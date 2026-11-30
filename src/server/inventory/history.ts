import { err, type Result } from "@/server/result";

/**
 * Runs `remove`, which hard-deletes inventory records, and reports
 * "in-history" when history still refers to any of them.
 *
 * The tables that hold history (transactions, reservations, patterns,
 * projects) refer to inventory records with `no action` foreign keys, so the
 * database refuses such a delete, whichever history table it is: a new kind
 * of history is covered by declaring its foreign keys that way. Those records
 * can only be archived. See docs/adr/0001-archive-vs-delete-by-foreign-keys.md.
 */
export async function deleteUnlessInHistory<E extends string>(
  remove: () => Promise<Result<undefined, E>>,
): Promise<Result<undefined, E | "in-history">> {
  try {
    return await remove();
  } catch (error) {
    if (isForeignKeyViolation(error)) return err("in-history");
    throw error;
  }
}

const foreignKeyViolation = "23503";

/** Whether `error`, or the driver error it wraps, is a foreign key violation. */
function isForeignKeyViolation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5 && current instanceof Object; depth++) {
    if ((current as { code?: unknown }).code === foreignKeyViolation) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
