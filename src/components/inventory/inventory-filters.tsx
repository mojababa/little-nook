"use client";

import Form from "next/form";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import type { CategoryField } from "@/server/inventory/categories";

export type InventorySearchParams = {
  q: string;
  category: string;
  /** Wanted field values by field id (`f.<id>` in the URL). */
  fieldValues: Record<string, string>;
  archived: boolean;
  /** Only variants running low (`low=1` in the URL). */
  lowStock: boolean;
};

/**
 * The inventory's search and filters, as a GET form: the URL holds them, so
 * a filtered view can be bookmarked. Picking a category reloads with its
 * field filters.
 */
export function InventoryFilters({
  current,
  categories,
  fields,
  options,
}: {
  current: InventorySearchParams;
  categories: { id: string; name: string }[];
  /** The chosen category's fields. */
  fields: CategoryField[];
  /** The values to offer per field id. */
  options: Record<string, string[]>;
}) {
  const t = useTranslations("Inventory");
  const format = useFormatter();
  const filtered =
    current.q ||
    current.category ||
    current.archived ||
    current.lowStock ||
    Object.values(current.fieldValues).some(Boolean);

  return (
    <Form
      action="/inventory"
      role="search"
      className="flex flex-col gap-4 rounded-lg border p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="inventory-search">{t("search")}</Label>
          <Input
            id="inventory-search"
            type="search"
            name="q"
            defaultValue={current.q}
            placeholder={t("searchPlaceholder")}
            className="h-10"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="inventory-category">{t("category")}</Label>
          <NativeSelect
            id="inventory-category"
            name="category"
            defaultValue={current.category}
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">
              {t("allCategories")}
            </NativeSelectOption>
            {categories.map((category) => (
              <NativeSelectOption key={category.id} value={category.id}>
                {category.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {fields.map((field) => (
          <div key={field.id} className="flex flex-col gap-2">
            <Label htmlFor={`inventory-field-${field.id}`}>{field.name}</Label>
            <NativeSelect
              id={`inventory-field-${field.id}`}
              name={`f.${field.id}`}
              defaultValue={current.fieldValues[field.id] ?? ""}
              className="w-full [&_select]:h-10"
            >
              <NativeSelectOption value="">{t("any")}</NativeSelectOption>
              {(options[field.id] ?? []).map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {field.kind === "number"
                    ? format.number(Number(value))
                    : value}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="low"
          value="1"
          defaultChecked={current.lowStock}
          className="size-4"
        />
        {t("lowStockOnly")}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="archived"
          value="1"
          defaultChecked={current.archived}
          className="size-4"
        />
        {t("showArchived")}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit">{t("filter")}</Button>
        {filtered && (
          <Link
            href="/inventory"
            className="text-sm underline-offset-4 hover:underline"
          >
            {t("clearFilters")}
          </Link>
        )}
      </div>
    </Form>
  );
}
