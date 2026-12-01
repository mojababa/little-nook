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
import { patternContentTypes } from "@/lib/patterns";

export type PatternSearchParams = {
  q: string;
  /** A kind of content patterns must hold (`content` in the URL). */
  content: string;
  archived: boolean;
};

/**
 * The pattern list's search and filters, as a GET form: the URL holds them,
 * so a filtered view can be bookmarked.
 */
export function PatternFilters({ current }: { current: PatternSearchParams }) {
  const t = useTranslations("Patterns");
  const filtered = current.q || current.content || current.archived;

  return (
    <Form
      action="/patterns"
      role="search"
      className="flex flex-col gap-4 rounded-lg border p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="pattern-search">{t("search")}</Label>
          <Input
            id="pattern-search"
            type="search"
            name="q"
            defaultValue={current.q}
            placeholder={t("searchPlaceholder")}
            className="h-10"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="pattern-content">{t("content")}</Label>
          <NativeSelect
            id="pattern-content"
            name="content"
            defaultValue={current.content}
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
            className="w-full [&_select]:h-10"
          >
            <NativeSelectOption value="">{t("anyContent")}</NativeSelectOption>
            {patternContentTypes.map((type) => (
              <NativeSelectOption key={type} value={type}>
                {t(`contentTypes.${type}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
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
            href="/patterns"
            className="text-sm underline-offset-4 hover:underline"
          >
            {t("clearFilters")}
          </Link>
        )}
      </div>
    </Form>
  );
}
