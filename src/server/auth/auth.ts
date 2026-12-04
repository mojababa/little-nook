import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { eq } from "drizzle-orm";
import { createTranslator } from "next-intl";

import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import {
  defaultLocale,
  localeCookie,
  toLocale,
  type Locale,
} from "@/i18n/config";
import { messages } from "@/i18n/messages";
import { resolveLocale } from "@/i18n/resolve-locale";
import { isCurrency } from "@/lib/currencies";
import { deleteAccount } from "@/server/accounts/deletion";
import { createPersonalWorkspace } from "@/server/accounts/workspace-context";
import type { Mailer } from "@/server/email/mailer";
import type { FileStore } from "@/server/files/store";

export type AuthDeps = {
  db: Db;
  mailer: Mailer;
  /** The app's public origin, e.g. https://littlenook.app. */
  baseURL: string;
  secret: string;
  /**
   * Turns off Better Auth's per-IP rate limiting (on in production by default).
   * Only for E2E runs, where every test shares one IP.
   */
  disableRateLimit?: boolean;
  /** Google OAuth client; without it, "Continue with Google" is off. */
  google?: { clientId: string; clientSecret: string };
  /**
   * The app's object storage, to delete an account's stored files with it.
   * Only asked for then.
   */
  files: () => FileStore;
};

const emailSignUpPath = "/sign-up/email";

/** The language saved on the account (Better Auth's additional field). */
function accountLocale(user: object): Locale {
  return toLocale((user as { locale?: unknown }).locale);
}

function translator<N extends "Emails" | "Workspace">(
  locale: Locale,
  namespace: N,
) {
  return createTranslator({ locale, messages: messages[locale], namespace });
}

/**
 * Better Auth configured for Little Nook: email + password with required email
 * verification and password reset by email, and "Continue with Google" when a
 * Google client is configured. Signing up with email also creates the user's
 * personal workspace in the currency they chose (`currency` in the sign-up
 * body); Google sign-ups choose it on first login (/welcome).
 *
 * New users get the language they were browsing in (the locale cookie, else
 * their browser's), and emails speak the user's language. Logging in sets the
 * device's locale cookie to the language saved on the account.
 *
 * From settings, users change their email (once they open the link sent to
 * the new address), change their password, log out everywhere and delete
 * their account, which deletes their workspace and stored files with it.
 *
 * The app's instance comes from `getAuth()` (`@/server/auth`); tests build one
 * on the test database.
 */
export function createAuth({
  db,
  mailer,
  baseURL,
  secret,
  disableRateLimit,
  google,
  files,
}: AuthDeps) {
  return betterAuth({
    appName: "Little Nook",
    baseURL,
    secret,
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    advanced: { database: { generateId: "uuid" } },
    telemetry: { enabled: false },
    ...(disableRateLimit && { rateLimit: { enabled: false } }),
    user: {
      additionalFields: {
        // Set on sign-up (see databaseHooks), then changed from settings.
        locale: {
          type: "string",
          required: false,
          defaultValue: defaultLocale,
          input: false,
        },
      },
      // Verified by a link to the new address (see sendVerificationEmail).
      changeEmail: { enabled: true },
      // Confirmed with the password, or a session under a day old. The
      // account goes in one transaction, with everything only theirs.
      deleteUser: {
        enabled: true,
        async beforeDelete(user) {
          await deleteAccount({ db, files: files(), userId: user.id });
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, url }) {
        const t = translator(accountLocale(user), "Emails");
        await mailer.send({
          to: user.email,
          subject: t("resetPassword.subject"),
          text: t("resetPassword.body", { name: user.name, url }),
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Logging in unverified sends a fresh link, e.g. when the first expired.
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      async sendVerificationEmail({ user, url }) {
        const t = translator(accountLocale(user), "Emails");
        // Changing the email address sends the link to the new one, which
        // isn't the account's until it is opened.
        const [account] = await db
          .select({ email: schema.users.email })
          .from(schema.users)
          .where(eq(schema.users.id, user.id));
        const message =
          account && account.email !== user.email
            ? "changeEmail"
            : "verifyEmail";
        await mailer.send({
          to: user.email,
          subject: t(`${message}.subject`),
          text: t(`${message}.body`, { name: user.name, url }),
        });
      },
    },
    account: {
      // Continuing with Google links to an existing account with the same
      // email only when both Google and the account have verified it (so
      // nobody can pre-register someone else's address); otherwise the
      // callback fails with `account_not_linked` and no account is created.
      // These are Better Auth's defaults, spelled out because they are rules.
      accountLinking: {
        enabled: true,
        trustedProviders: [],
        requireLocalEmailVerified: true,
        // Linking from settings happens while logged in, so the Google
        // account may use another address.
        allowDifferentEmails: true,
        // Unlinking the only way to log in is refused.
        allowUnlinkingAll: false,
      },
    },
    ...(google && {
      socialProviders: {
        google: {
          ...google,
          prompt: "select_account",
          // Google accounts almost always have a verified email; one that
          // doesn't gets a verification email instead of a session.
          requireEmailVerification: true,
        },
      },
    }),
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        const { newSession } = ctx.context;
        if (!newSession) return;
        ctx.setCookie(
          localeCookie.name,
          accountLocale(newSession.user),
          localeCookie.options,
        );
      }),
    },
    databaseHooks: {
      user: {
        create: {
          async before(user, ctx) {
            if (
              ctx?.path === emailSignUpPath &&
              !isCurrency(ctx.body?.currency)
            ) {
              throw APIError.from("BAD_REQUEST", {
                code: "INVALID_CURRENCY",
                message: "Choose a supported currency",
              });
            }
            const locale = resolveLocale({
              cookie: ctx?.getCookie(localeCookie.name),
              acceptLanguage: ctx?.headers?.get("accept-language"),
            });
            return { data: { ...user, locale } };
          },
          async after(user, ctx) {
            // Google sign-ups choose their currency on first login (/welcome).
            if (ctx?.path !== emailSignUpPath) return;
            try {
              await createPersonalWorkspace(db, {
                ownerId: user.id,
                name: translator(accountLocale(user), "Workspace")(
                  "personalName",
                  {
                    name: user.name,
                  },
                ),
                currency: ctx!.body.currency,
                locale: accountLocale(user),
              });
            } catch (error) {
              // Without a workspace the account is unusable: remove it so
              // signing up again with the same address works.
              await db.delete(schema.users).where(eq(schema.users.id, user.id));
              throw error;
            }
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
