/**
 * What domain service functions return when an operation can be refused for a
 * domain reason (validation, rule violation). Unexpected failures still throw.
 *
 * A refusal names one `error` about the whole operation. One that checks
 * what was typed into several inputs (`F`, its field errors) may instead
 * refuse each wrong input at once, in `fieldErrors`, with at most one such
 * `error` beside them.
 */
export type Result<T, E extends string = string, F extends string = never> =
  | { ok: true; value: T }
  | { ok: false; error: E; fieldErrors?: undefined }
  | ([F] extends [never]
      ? never
      : { ok: false; error?: E; fieldErrors: FieldErrors<F> });

/**
 * Why each refused input was refused, keyed by the name the input is sent
 * under (`name`, `gramsPerSkein`, `field.<id>`, …).
 */
export type FieldErrors<F extends string = string> = Partial<Record<string, F>>;

export const ok = <T = undefined>(value?: T): Result<T, never> => ({
  ok: true,
  value: value as T,
});

export const err = <E extends string>(error: E): Result<never, E> => ({
  ok: false,
  error,
});

/**
 * The refusal of the inputs in `fieldErrors`, with the operation's own
 * `error` if any. Undefined when nothing was refused.
 */
export function refuseFields<F extends string, E extends string = never>(
  fieldErrors: FieldErrors<F>,
  error?: E,
): Result<never, E, F> | undefined {
  if (!Object.keys(fieldErrors).length) return error && err(error);
  // TypeScript can't resolve `Result`'s condition on a generic `F`.
  return (
    error === undefined
      ? { ok: false, fieldErrors }
      : { ok: false, error, fieldErrors }
  ) as Result<never, E, F>;
}

/**
 * A refusal as one error, for a form that shows one: its own error, or else
 * the first of its field errors.
 */
export function oneError<E extends string, F extends string>(refusal: {
  error?: E;
  fieldErrors?: FieldErrors<F>;
}): E | F {
  const error =
    refusal.error ?? Object.values(refusal.fieldErrors ?? {}).find(Boolean);
  if (!error) throw new Error("A refusal without an error.");
  return error;
}
