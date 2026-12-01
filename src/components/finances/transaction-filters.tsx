"use client";

import Form from "next/form";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import type { TransactionType } from "@/server/ledger/transactions";

/** The transaction list's filters, as the URL holds them. */
export type TransactionSearchParams = {
  type: string;
  from: string;
  to: string;
  category: string;
};

const types: TransactionType[] = [
  "purchase",
  "adjustment",
  "other_expense",
  "other_income",
];

/**
 * The transaction list's filters, as a GET form: the URL holds them, so a
 * filtered view can be bookmarked and exported as it is.
 */
export function TransactionFilters({
  current,
  categories,
}: {
  current: TransactionSearchParams;
  categories: { id: string; name: string; archived: boolean }[];
}) {
  const t = useTranslations("Finances");
  const filtered = Object.values(current).some(Boolean);

  return (
    <Form
      action="/finances"
      role="search"
      className="flex flex-col gap-4 rounded-lg border p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="transactions-type">{t("filters.type")}</Label>
          <NativeSelect
            id="transactions-type"
            name="type"
            defaultValue={current.type}
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">
              {t("filters.allTypes")}
            </NativeSelectOption>
            {types.map((type) => (
              <NativeSelectOption key={type} value={type}>
                {t(`types.${type}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="transactions-category">{t("filters.category")}</Label>
          <NativeSelect
            id="transactions-category"
            name="category"
            defaultValue={current.category}
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">
              {t("filters.allCategories")}
            </NativeSelectOption>
            {categories.map((category) => (
              <NativeSelectOption key={category.id} value={category.id}>
                {category.archived
                  ? t("filters.archivedCategory", { name: category.name })
                  : category.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="transactions-from">{t("filters.from")}</Label>
          <Input
            id="transactions-from"
            type="date"
            name="from"
            defaultValue={current.from}
            className="h-10"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="transactions-to">{t("filters.to")}</Label>
          <Input
            id="transactions-to"
            type="date"
            name="to"
            defaultValue={current.to}
            className="h-10"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit">{t("filters.filter")}</Button>
        {filtered && (
          <Link
            href="/finances"
            className="text-sm underline-offset-4 hover:underline"
          >
            {t("filters.clear")}
          </Link>
        )}
      </div>
    </Form>
  );
}
