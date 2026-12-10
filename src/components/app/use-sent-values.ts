"use client";

import { useState } from "react";

import type { Refusable } from "@/lib/sent-values";

/**
 * What a form sent, once its action refused it (`state`), for its inputs
 * to start from instead of the stored values.
 *
 * React resets a form once its action is done, refused or not, and a reset
 * puts selects, radios and controlled inputs back to how they first
 * rendered. So the form is keyed by `key`, which changes with every
 * refusal, even the same one twice in a row: the form then renders afresh
 * on what was sent instead of being reset. A form that goes through keeps
 * its key and is reset as before. Without JavaScript, the page comes back
 * from the server already started from what was sent.
 */
export function useSentValues(state: Refusable) {
  const [seen, setSeen] = useState({ state, key: 0 });
  if (seen.state !== state) {
    setSeen({ state, key: state.values ? seen.key + 1 : seen.key });
  }
  const values = state.values;
  return {
    key: seen.key,
    /** Whether the form was refused: its inputs show what was sent. */
    refused: values !== undefined,
    /** Everything sent, by input name; undefined unless refused. */
    values,
    /** What was sent as `name`; undefined unless refused. */
    value: (name: string): string | undefined => values?.[name]?.[0],
    /** Every value sent as `name`, in order; empty unless refused. */
    all: (name: string): string[] => values?.[name] ?? [],
  };
}

/** A form's state as `useSentValues` gives it: what was sent, if refused. */
export type SentForm = ReturnType<typeof useSentValues>;
