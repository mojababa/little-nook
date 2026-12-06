"use client";

import Form from "next/form";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type OfferSearchParams = { q: string; archived: boolean };

/**
 * The catalogue's search and filter, as a GET form: the URL holds them, so
 * a filtered view can be bookmarked.
 */
export function OfferFilters({ current }: { current: OfferSearchParams }) {
  const t = useTranslations("Offers");
  const filtered = current.q || current.archived;

  return (
    <Form
      action="/offers"
      role="search"
      className="flex flex-col gap-4 rounded-lg border p-4"
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="offer-search">{t("search")}</Label>
        <Input
          id="offer-search"
          type="search"
          name="q"
          defaultValue={current.q}
          placeholder={t("searchPlaceholder")}
          className="h-10"
        />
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
            href="/offers"
            className="text-sm underline-offset-4 hover:underline"
          >
            {t("clearFilters")}
          </Link>
        )}
      </div>
    </Form>
  );
}
