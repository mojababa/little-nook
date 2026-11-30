import { useFormatter } from "next-intl";

import type { CategoryField } from "@/server/inventory/categories";

/** A variant's details as "Brand Alize · Color Red", numbers in the locale. */
export function FieldValues({
  fields,
  values,
}: {
  fields: CategoryField[];
  values: Record<string, string>;
}) {
  const format = useFormatter();
  const shown = fields.filter((field) => values[field.id]);
  if (!shown.length) return null;
  return (
    <dl className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
      {shown.map((field) => (
        <div key={field.id} className="flex gap-1">
          <dt className="text-muted-foreground">{field.name}</dt>
          <dd>
            {field.kind === "number"
              ? format.number(Number(values[field.id]))
              : values[field.id]}
          </dd>
        </div>
      ))}
    </dl>
  );
}
