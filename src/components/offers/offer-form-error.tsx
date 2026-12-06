"use client";

import { useTranslations } from "next-intl";

import type { OfferError } from "@/app/[locale]/(app)/offers/errors";
import { fileLimits } from "@/lib/files";

/** Why an offer form was refused, if it was. */
export function OfferFormError({ code }: { code: OfferError | null }) {
  const t = useTranslations("Offers.errors");
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(code, fileLimits)}
    </p>
  );
}
