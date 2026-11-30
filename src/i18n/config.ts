/**
 * The interface languages. Serbian is written in Latin script, so its locale
 * names the script: dates and currency names then come out in Latin too.
 */
export const locales = ["en", "sr-Latn"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

/** Each language's name, in that language: how the language picker lists it. */
export const localeNames: Record<Locale, string> = {
  en: "English",
  "sr-Latn": "Srpski",
};

export function isLocale(value: unknown): value is Locale {
  return (locales as readonly unknown[]).includes(value);
}

/**
 * The cookie that carries the language on this device. The proxy renders
 * every page in it; for logged-in users it mirrors the language saved on
 * their account (see src/server/locale-actions.ts).
 */
export const localeCookie = {
  name: "NEXT_LOCALE",
  options: {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  },
} as const;
