import { getRequestConfig } from "next-intl/server";
import { locale as localeParam } from "next/root-params";

import { defaultLocale, isLocale } from "./config";
import { messages } from "./messages";

// URLs carry no locale: the proxy (src/proxy.ts) rewrites every page request
// to the hidden `[locale]` root segment, picked from the locale cookie. Pages
// read it here as a root param, so each locale still prerenders statically.
// Server actions and route handlers can't read root params: they pass the
// locale explicitly (e.g. the user's saved one).
export default getRequestConfig(async ({ locale: requested }) => {
  const param = requested ?? (await localeParam());
  const locale = isLocale(param) ? param : defaultLocale;
  return { locale, messages: messages[locale] };
});
