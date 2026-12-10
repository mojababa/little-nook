import { useEffect, useRef } from "react";

import type { FieldErrors } from "@/server/result";

/**
 * The message of each input the server refused, by the name it is sent
 * under, as `message` words its error: for a `CheckedInput`'s `error`.
 */
export function inputMessages<E extends string>(
  fieldErrors: FieldErrors<E> | undefined,
  message: (error: E) => string,
): Partial<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(fieldErrors ?? {}).flatMap(([name, error]) =>
      error ? [[name, message(error)]] : [],
    ),
  );
}

/**
 * A ref for a form that moves focus to its first invalid input once the
 * server refused some of its inputs (`state`): the first one to fix.
 */
export function useFocusOnRefusedInput(state: {
  fieldErrors?: Partial<Record<string, string>>;
}) {
  const form = useRef<HTMLFormElement>(null);
  // Effects run again when a page kept hidden is shown: a refusal moves
  // focus once.
  const focused = useRef<object | null>(null);
  useEffect(() => {
    if (!state.fieldErrors || focused.current === state) return;
    focused.current = state;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);
  return form;
}
