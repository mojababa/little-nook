/**
 * What a refused form sent, to show it again: its entries by input name,
 * each with every value in the order sent (inputs repeated in rows send
 * several). Files are left out: a page can't fill a file input again.
 */
export type SentValues = Record<string, string[]>;

/** A form state that holds what was sent, once the server refused it. */
export type Refusable = { values?: SentValues };

/**
 * The entries of `form` as `SentValues`, for a server action to return
 * with its refusal. Next.js's own entries (`$ACTION_…`) are left out.
 */
export function sentValues(form: FormData): SentValues {
  const values: SentValues = {};
  for (const [name, value] of form.entries()) {
    if (typeof value !== "string" || name.startsWith("$ACTION")) continue;
    (values[name] ??= []).push(value);
  }
  return values;
}

/** A server action's refusal `error` of `form`, with what it sent. */
export function refusal<E>(error: E, form: FormData) {
  return { error, values: sentValues(form) };
}

/**
 * A server action's refusal of `form` that may refuse inputs one by one:
 * its error for the whole form (null for none) and, if any, the error of
 * each refused input by the name it is sent under, with what it sent.
 */
export function inputsRefusal<E, F>(
  refused: { error?: E; fieldErrors?: Partial<Record<string, F>> },
  form: FormData,
) {
  return {
    ...refusal(refused.error ?? null, form),
    ...(refused.fieldErrors && { fieldErrors: refused.fieldErrors }),
  };
}

/**
 * `fieldErrors` as the form lists its rows. A service keys the input
 * `input` of a repeated row by the row's place among those it was given
 * (`<input>.<place>`); a form's blank rows are dropped before, so here
 * each place becomes the form's row (`rows[place]`). Other inputs' errors
 * stay as they are.
 */
export function byFormRow<F>(
  fieldErrors: Partial<Record<string, F>> | undefined,
  input: string,
  rows: readonly number[],
): Partial<Record<string, F>> | undefined {
  if (!fieldErrors) return undefined;
  const prefix = `${input}.`;
  return Object.fromEntries(
    Object.entries(fieldErrors).map(([name, error]) => [
      name.startsWith(prefix)
        ? `${prefix}${rows[Number(name.slice(prefix.length))]}`
        : name,
      error,
    ]),
  );
}
