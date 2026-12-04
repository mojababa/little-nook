import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { getDb } from "@/db";
import { toLocale } from "@/i18n/config";
import type { ProfileContext } from "@/server/accounts/profile";
import {
  workspaceContextForUser,
  type MemberContext,
} from "@/server/accounts/workspace-context";
import { getAuth } from "@/server/auth";
import { getFileStore } from "@/server/files";
import type { StorageContext } from "@/server/files/files";

// The session helpers adapters (pages, server actions, route handlers) use.
// Each one re-checks the session itself: never rely on a layout or the proxy
// having checked it, because layouts don't re-render on every navigation.

const getSession = cache(async () => {
  // Read the request first: that is where prerendering stops.
  const requestHeaders = await headers();
  return getAuth().api.getSession({ headers: requestHeaders });
});

/** The logged-in user, or null when no one is logged in. */
export async function currentUser() {
  const session = await getSession();
  // Sessions are only created for verified users; the check is belt and braces.
  if (!session?.user.emailVerified) return null;
  const { id, name, email, locale } = session.user;
  return {
    id,
    name,
    email,
    /** The interface language saved on their account. */
    locale: toLocale(locale),
  };
}

/** The logged-in user. Redirects to /login when there is none. */
export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * The workspace context for the logged-in user, passed to every service
 * function. Redirects to /login when no one is logged in, and to /welcome
 * when the user hasn't set up their workspace yet (Google sign-ups).
 */
export const requireWorkspaceContext = cache(
  async (): Promise<MemberContext> => {
    await requireUser();
    const ctx = await currentWorkspaceContext();
    if (!ctx) redirect("/welcome");
    return ctx;
  },
);

/**
 * `requireWorkspaceContext()` with the app's object storage, for services
 * that keep files.
 */
export async function requireStorageContext(): Promise<
  MemberContext & StorageContext
> {
  return { ...(await requireWorkspaceContext()), files: getFileStore() };
}

/**
 * The logged-in user's context for editing their profile, with the app's
 * object storage. Redirects to /login when no one is logged in.
 */
export async function requireProfileContext(): Promise<ProfileContext> {
  const { id } = await requireUser();
  return { db: getDb(), userId: id, files: getFileStore() };
}

/**
 * The workspace context for the logged-in user, or null when no one is
 * logged in or they have no workspace yet. For what shows alongside a page
 * (like the notification bell) and leaves redirecting to the page.
 */
export const currentWorkspaceContext = cache(
  async (): Promise<MemberContext | null> => {
    const user = await currentUser();
    if (!user) return null;
    return (await workspaceContextForUser(getDb(), user.id)) ?? null;
  },
);

/** How the logged-in user can log in. Redirects to /login when no one is. */
export async function requireSignInMethods() {
  await requireUser();
  const accounts = await getAuth().api.listUserAccounts({
    headers: await headers(),
  });
  return {
    hasPassword: accounts.some(
      (account) => account.providerId === "credential",
    ),
    /** The id to unlink Google with, when it is linked. */
    googleAccountId:
      accounts.find((account) => account.providerId === "google")?.id ?? null,
  };
}
