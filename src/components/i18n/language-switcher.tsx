"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";

import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { localeNames, locales } from "@/i18n/config";
import { changeLocale } from "@/server/locale-actions";

/**
 * Picks the interface language. Saved on the account when logged in, and on
 * this device either way.
 */
export function LanguageSwitcher({
  className,
  "aria-describedby": describedBy,
}: {
  className?: string;
  "aria-describedby"?: string;
}) {
  const t = useTranslations("LanguageSwitcher");
  const locale = useLocale();
  const [pending, startTransition] = useTransition();

  return (
    <NativeSelect
      aria-label={t("label")}
      aria-describedby={describedBy}
      value={locale}
      disabled={pending}
      className={className}
      onChange={(event) => {
        const chosen = event.target.value;
        startTransition(async () => {
          await changeLocale(chosen);
          // The language is the page's root segment: only a full load
          // swaps it (see src/i18n/request.ts).
          window.location.reload();
        });
      }}
    >
      {locales.map((option) => (
        <NativeSelectOption key={option} value={option} lang={option}>
          {localeNames[option]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
