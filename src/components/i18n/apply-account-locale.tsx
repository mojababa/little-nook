"use client";

import { useEffect } from "react";

import { applyAccountLocale } from "@/server/locale-actions";

const attemptKey = "account-locale-attempt";
const retryAfterMs = 60_000;

/**
 * Switches this device to the account's language (`locale`) and reloads into
 * it. If the page still isn't in that language a moment later (a browser
 * refusing the cookie), it gives up for a while instead of reloading in a loop.
 */
export function ApplyAccountLocale({ locale }: { locale: string }) {
  useEffect(() => {
    const last = sessionStorage.getItem(attemptKey)?.split(" ");
    if (last?.[0] === locale && Date.now() - Number(last[1]) < retryAfterMs) {
      return;
    }
    sessionStorage.setItem(attemptKey, `${locale} ${Date.now()}`);
    void applyAccountLocale().then(() => window.location.reload());
  }, [locale]);
  return null;
}
