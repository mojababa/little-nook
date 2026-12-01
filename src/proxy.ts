import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

import { localeCookie } from "@/i18n/config";
import { resolveLocale } from "@/i18n/resolve-locale";
import { appSections } from "@/lib/app-sections";

/**
 * Pages only a logged-in user can open: the app (its sections and the
 * notifications) and the first-login step.
 */
const loggedInPaths = [
  "/welcome",
  "/notifications",
  ...appSections.map(({ href }) => href),
];

function needsSession(pathname: string) {
  return loggedInPaths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

/**
 * Runs before every page.
 *
 * Optimistic redirects based on whether a session cookie is present. They save
 * a round trip but are not the security check: every app page re-checks the
 * session on the server (src/server/session.ts).
 *
 * Then it renders the page in the visitor's language: URLs carry no locale,
 * so the request is rewritten to the hidden `[locale]` root segment.
 */
export function proxy(request: NextRequest) {
  const hasSession = getSessionCookie(request) !== null;
  const { pathname, search } = request.nextUrl;

  // The installed app opens on "/": take logged-in users straight in.
  if (pathname === "/" && hasSession) {
    return NextResponse.redirect(new URL("/home", request.url));
  }
  if (needsSession(pathname) && !hasSession) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const locale = resolveLocale({
    cookie: request.cookies.get(localeCookie.name)?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
  return NextResponse.rewrite(
    new URL(
      `/${locale}${pathname === "/" ? "" : pathname}${search}`,
      request.url,
    ),
  );
}

export const config = {
  // Every page: not the auth API, Next.js internals, or files with an
  // extension (public/, the service worker, the manifest and icons).
  matcher: ["/((?!api/|_next/|_vercel/|.*\\..*).*)"],
};
