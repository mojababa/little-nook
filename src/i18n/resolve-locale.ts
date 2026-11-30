import { defaultLocale, isLocale, type Locale } from "./config";

/** Which interface language a browser language (primary subtag) gets. */
const byLanguage: Record<string, Locale> = {
  en: "en",
  sr: "sr-Latn",
};

/**
 * The language to show a visitor: the one saved in the locale cookie, else
 * their browser's most preferred language we support, else English.
 */
export function resolveLocale({
  cookie,
  acceptLanguage,
}: {
  cookie?: string | null;
  acceptLanguage?: string | null;
}): Locale {
  if (isLocale(cookie)) return cookie;
  for (const language of preferredLanguages(acceptLanguage ?? "")) {
    const locale = byLanguage[language];
    if (locale) return locale;
  }
  return defaultLocale;
}

/** Primary language subtags from an Accept-Language header, most preferred first. */
function preferredLanguages(header: string): string[] {
  return header
    .split(",")
    .map((entry, index) => {
      const [tag, ...params] = entry.trim().split(";");
      const q = params
        .map((param) => param.trim().match(/^q=([\d.]+)$/)?.[1])
        .find((value) => value !== undefined);
      return {
        language: tag.split("-")[0].toLowerCase(),
        weight: q === undefined ? 1 : Number(q),
        index,
      };
    })
    .filter(({ language, weight }) => language && weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .map(({ language }) => language);
}
