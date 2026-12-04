"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  loopLabels,
  stitchLabel,
  type CrochetStitch,
  type Loop,
} from "@/lib/notation/crochet";
import type { Insertion } from "@/lib/notation/insert";
import type { Terminology } from "@/lib/notation/terminology";

/** The stitches on the bar, most used first. */
const stitches: CrochetStitch[] = [
  "single",
  "half-double",
  "double",
  "treble",
  "increase",
  "decrease",
  "chain",
  "slip-stitch",
  "magic-ring",
];

const loops: Loop[] = ["back", "front"];

/**
 * Buttons that type stitches, loops, groups and repeats into a row's
 * instruction, named in the user's `terminology`: quicker than a phone's
 * keyboard. They leave the focus in the instruction, keyboard open.
 */
export function StitchBar({
  terminology,
  onInsert,
}: {
  terminology: Terminology;
  onInsert: (insertion: Insertion) => void;
}) {
  const t = useTranslations("Patterns.instructions");
  const buttons: { insertion: Insertion; text: string; label?: string }[] = [
    ...stitches.map((stitch) => {
      const text = stitchLabel({ stitch }, terminology);
      return { insertion: { kind: "stitch", label: text } as const, text };
    }),
    ...loops.map((loop) => {
      const text = loopLabels[loop];
      return { insertion: { kind: "loop", label: text } as const, text };
    }),
    { insertion: { kind: "group" }, text: "( )", label: t("group") },
    { insertion: { kind: "repeat" }, text: "×", label: t("repeat") },
  ];

  return (
    <div
      role="group"
      aria-label={t("stitchBar")}
      className="flex flex-wrap gap-1"
    >
      {buttons.map(({ insertion, text, label }) => (
        <Button
          key={text}
          type="button"
          variant="outline"
          size="sm"
          aria-label={t("insert", { text: label ?? text })}
          title={label}
          // Keeps the focus, and a phone's keyboard, in the instruction.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onInsert(insertion)}
          className="h-9 min-w-11 font-mono"
        >
          {text}
        </Button>
      ))}
    </div>
  );
}
