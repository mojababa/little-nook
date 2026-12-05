import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

import { IconButton } from "./icon-button";

/**
 * Moves (to place `to`), duplicates or deletes (`intent`) what `fields`
 * name, e.g. its id, through an editor's shared action `arrange`, asking
 * first when given `confirm`. A large icon, or with `small` a small one,
 * matching small Edit buttons, with the label shown beside the icon when
 * `labelled`.
 */
export function ArrangeButton({
  arrange,
  fields,
  intent,
  to,
  icon: Icon,
  label,
  disabled,
  confirm,
  small = false,
  labelled = false,
}: {
  arrange: (form: FormData) => void;
  fields: Record<string, string>;
  intent: "move" | "duplicate" | "delete";
  to?: number;
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  confirm?: string;
  small?: boolean;
  labelled?: boolean;
}) {
  const button = {
    type: "submit",
    disabled,
    onClick: (event: React.MouseEvent) => {
      if (confirm && !window.confirm(confirm)) event.preventDefault();
    },
  } as const;
  return (
    <form action={arrange} className="contents">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <input type="hidden" name="intent" value={intent} />
      {to !== undefined && <input type="hidden" name="to" value={to} />}
      {!small ? (
        <IconButton icon={Icon} label={label} {...button} />
      ) : labelled ? (
        <Button
          variant={intent === "delete" ? "destructive" : "outline"}
          size="sm"
          {...button}
        >
          <Icon aria-hidden />
          {label}
        </Button>
      ) : (
        <IconButton
          icon={Icon}
          label={label}
          variant="outline"
          size="icon-sm"
          {...button}
        />
      )}
    </form>
  );
}
