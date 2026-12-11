"use client";

import { cn } from "cn";
import { useLocale } from "next-intl";
import { useId } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { minorUnitDigits, type Currency } from "@/lib/currencies";
import { editableNumber } from "@/lib/money";

// The inputs of forms whose inputs the server checks one by one. Once it
// refuses what was typed in one, it is marked invalid (the outline), with
// the message right under it, which assistive technology reads as its
// description.

type CheckedInputProps = Omit<React.ComponentProps<typeof Input>, "id"> & {
  id?: string;
  /** Why the server refused what was sent in it, if it did: the message. */
  error?: string;
  /** Shown at its right, e.g. a unit. Hidden from assistive technology. */
  marker?: string;
  /** Of the box holding the input and its message: the input fills it. */
  className?: string;
};

/** An input that shows why the server refused it, if it did. */
export function CheckedInput({
  id,
  error,
  marker,
  className,
  style,
  "aria-describedby": describedBy,
  ...input
}: CheckedInputProps) {
  const ownId = useId();
  const inputId = id ?? ownId;
  const errorId = `${inputId}-error`;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="relative">
        <Input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            [error && errorId, describedBy].filter(Boolean).join(" ") ||
            undefined
          }
          className="h-10"
          // Room for the marker, however long its word.
          style={
            marker
              ? { paddingRight: `calc(${marker.length}ch + 1.25rem)`, ...style }
              : style
          }
          {...input}
        />
        {marker && (
          <span
            aria-hidden
            data-slot="input-marker"
            className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5 text-sm text-muted-foreground"
          >
            {marker}
          </span>
        )}
      </div>
      <RefusalMessage id={errorId} error={error} />
    </div>
  );
}

/**
 * Why the server refused an input, if it did: the message under it, for
 * inputs other than a `CheckedInput` (a select, a text area). The input
 * is marked `aria-invalid` and described by it (`id`).
 */
export function RefusalMessage({
  id,
  error,
  className,
}: {
  id: string;
  error?: string;
  className?: string;
}) {
  if (!error) return null;
  return (
    <p id={id} className={cn("text-xs text-destructive", className)}>
      {error}
    </p>
  );
}

/** What a number input shows before anything is typed in it. */
export type NumberHints = {
  /** Its unit or currency, if any: "123" says it takes a number otherwise. */
  marker?: string;
  /** The placeholder's example number, written as the user writes numbers. */
  example?: number;
  /** The decimals the example is written with. */
  exampleDigits?: number;
  /** "numeric" for whole numbers: a keyboard without a decimal mark. */
  inputMode?: "decimal" | "numeric";
};

/**
 * The hints of an input taking an amount of `currency`: marked with the
 * currency, or `marker`, with an example written as amounts of it are:
 * 12.50, or 1250 in a currency without cents.
 */
export function moneyHints(
  currency: Currency,
  marker: string = currency,
): NumberHints {
  const digits = minorUnitDigits(currency);
  return { marker, example: digits ? 12.5 : 1250, exampleDigits: digits };
}

/**
 * An input that takes a number, typed as the user writes numbers. A text
 * input with the decimal keyboard: a number input would refuse "2,5". A
 * marker at its right and an example placeholder tell it from a text input.
 */
export function NumberInput({
  marker = "123",
  example = 3.5,
  exampleDigits = 1,
  inputMode = "decimal",
  ...input
}: Omit<CheckedInputProps, "inputMode"> & NumberHints) {
  const locale = useLocale();
  return (
    <CheckedInput
      inputMode={inputMode}
      autoComplete="off"
      marker={marker}
      placeholder={editableNumber(example, locale, {
        min: exampleDigits,
        max: exampleDigits,
      })}
      {...input}
    />
  );
}

/**
 * A labelled `CheckedInput`, or `NumberInput` with `number`, with an
 * optional hint under it. `className` sizes the input's box.
 */
export function LabeledInput({
  label,
  hint,
  number,
  className,
  ...input
}: Omit<CheckedInputProps, "marker" | "inputMode"> & {
  label: string;
  hint?: string;
  name: string;
  number?: NumberHints;
}) {
  // Unique per form: Next.js keeps pages navigated away from mounted (hidden),
  // so two forms with the same input can be in the document at once.
  const id = useId();
  const hintId = `${id}-hint`;
  const props = {
    id,
    "aria-describedby": hint ? hintId : undefined,
    className,
    ...input,
  };
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {number ? (
        <NumberInput {...number} {...props} />
      ) : (
        <CheckedInput {...props} />
      )}
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
