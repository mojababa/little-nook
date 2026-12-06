# little-nook

A mobile-first web app for people who crochet: supplies, patterns, projects and what they earn. Next.js (App Router) + TypeScript, Postgres + Drizzle, Tailwind + shadcn/ui, next-intl.

## Prerequisites

- Node.js 24
- pnpm (the version pinned in `package.json` → `packageManager`; `corepack enable` picks it up)
- Docker, for the local Postgres

## Setup

```sh
pnpm install
cp .env.example .env.local     # defaults match compose.yaml
docker compose up -d --wait    # Postgres 17 on localhost:5433, with little_nook and little_nook_test
pnpm db:migrate                # apply migrations to the dev database
pnpm dev                       # http://localhost:3000
```

Compose publishes Postgres on port **5433** so it doesn't clash with a locally installed Postgres on 5432.

### Environment variables

| Variable               | Used by                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------- |
| `DATABASE_URL`         | The app, `pnpm db:*` scripts and E2E                                                |
| `TEST_DATABASE_URL`    | Integration tests (rebuilt from migrations per run)                                 |
| `BETTER_AUTH_SECRET`   | Signs sessions and email links (required at runtime)                                |
| `BETTER_AUTH_URL`      | The app's public origin; defaults to the Vercel deployment URL, else `localhost`    |
| `RESEND_API_KEY`       | Sends verification and password-reset email through Resend (required in prod)       |
| `EMAIL_FROM`           | Sender address for that email, e.g. `Little Nook <hello@…>`                         |
| `EMAIL_OUTBOX_DIR`     | Without Resend: write emails as JSON files here instead of printing them to stdout  |
| `GOOGLE_CLIENT_ID`     | Google OAuth client for “Continue with Google”; off unless both Google vars are set |
| `GOOGLE_CLIENT_SECRET` | Its secret                                                                          |
| `R2_BUCKET`            | Keeps uploaded files in this Cloudflare R2 bucket (required on Vercel)              |
| `R2_ACCOUNT_ID`        | The Cloudflare account the bucket is in                                             |
| `R2_ACCESS_KEY_ID`     | R2 API token with Object Read & Write on the bucket                                 |
| `R2_SECRET_ACCESS_KEY` | Its secret                                                                          |
| `FILE_STORAGE_DIR`     | Without R2: keep uploaded files in this folder (default `.local-files`)             |
| `CRON_SECRET`          | Lets Vercel cron run the daily jobs under `/api/cron/` (required in prod)           |

Locally, without `RESEND_API_KEY`, verification and reset emails (with their links) are printed in the `pnpm dev` output.

### Google sign-in

“Continue with Google” needs an OAuth client from the [Google Cloud console](https://console.cloud.google.com/apis/credentials):

1. **OAuth consent screen** (Google Auth Platform → Branding): app name _Little Nook_, the app's home page, and the **Privacy Policy** and **Terms of Service** links: `<origin>/privacy` and `<origin>/terms`. Add the origin's domain under _Authorized domains_. Scopes: `openid`, `email`, `profile` only.
2. **Credentials → Create OAuth client ID → Web application**, with an _Authorized redirect URI_ per environment: `<origin>/api/auth/callback/google` (e.g. `http://localhost:3000/api/auth/callback/google` locally).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Pages read them at build time to show the button, so redeploy after setting them.

Vercel previews get a new URL per deployment, which Google won't accept as a redirect URI, so Google sign-in only works on origins you have registered.

### File storage

Uploaded files (pattern PDFs and images, project photos, avatars) live in Cloudflare R2. Each belongs to a workspace, or to one user for what is theirs alone (their avatar). Browsers upload and download them directly, through short-lived signed URLs the app hands out, so file bytes never pass through the app's functions. Pages link to `/api/files/<id>`, which checks the file belongs to the user's workspace or to the user and redirects to a signed URL. See `src/server/files/`.

Without `R2_BUCKET` (locally, in tests and in CI) files are kept on disk instead, served through `/api/local-files/*` with the same kind of signed URLs. That route checks no session: like R2, it accepts only URLs the app signed, and the signature is the authorisation. Hosted deployments must use R2.

To set up R2:

1. Create a bucket (e.g. `little-nook`) and an API token with **Object Read & Write** on it; set `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.
2. Add a CORS policy to the bucket, so the browser can upload to it and the PDF viewer can read from it:

   ```json
   [
     {
       "AllowedOrigins": ["https://<your app's origin>"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["content-type", "range"],
       "ExposeHeaders": ["content-length", "content-range", "accept-ranges"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

Keep the bucket private (no public access or custom domain): only signed URLs should reach it.

### Scheduled jobs

Vercel cron (`crons` in `vercel.json`) runs one job a day: `/api/cron/due-soon` raises the due-soon notifications of client orders coming due, in every workspace, and resolves those no longer due soon. Changes to a project's status or due date update its notification at once; the job catches up as the days pass.

Vercel sends the job `Authorization: Bearer $CRON_SECRET`. Without `CRON_SECRET` the route refuses every request, so set it on production: a random value such as `openssl rand -hex 32` gives, with no spaces or newline (the header must match exactly). To run it locally: `curl -H "Authorization: Bearer <secret>" localhost:3000/api/cron/due-soon`.

## Database and migrations

The schema lives in `src/db/schema.ts`; migrations are committed in `drizzle/`.

```sh
pnpm db:generate --name <change>   # after editing the schema: write a new migration
pnpm db:migrate                    # apply pending migrations to DATABASE_URL
pnpm db:studio                     # browse the dev database
```

Never edit an applied migration; generate a new one.

## Scripts

| Command                 | What it does                                                |
| ----------------------- | ----------------------------------------------------------- |
| `pnpm dev`              | Dev server                                                  |
| `pnpm build`            | Production build                                            |
| `pnpm lint`             | ESLint                                                      |
| `pnpm format`           | Prettier (write); `pnpm format:check` to check only         |
| `pnpm typecheck`        | Generate route types, then `tsc --noEmit`                   |
| `pnpm test`             | All Vitest tests (unit + integration)                       |
| `pnpm test:unit`        | Pure-module tests only (`src/**/*.test.ts`)                 |
| `pnpm test:integration` | Integration tests against Postgres (`src/**/*.int.test.ts`) |
| `pnpm test:e2e`         | Playwright against a production build (builds first)        |

Before the first `pnpm test:e2e`, install the browser: `pnpm exec playwright install chromium`. E2E runs against `DATABASE_URL` (run `pnpm db:migrate` first) and signs up throwaway `@example.test` users there; the server writes its emails to `.e2e-outbox/`, where the tests read their links.

> **Windows:** run builds and E2E from the folder's real casing (e.g. `D:\Projekti\…`, not `D:\projekti\…`). A mismatched drive path makes the bundler load React twice and every page fails to prerender with “Invalid hook call”.

## Conventions

### Domain service layer

Business logic lives in `src/server/<module>/` as plain functions taking a workspace context and an input:

```ts
export async function renameWorkspace(
  ctx: WorkspaceContext,
  input: { name: string },
): Promise<Result<undefined, "name-required">>;
```

- `WorkspaceContext` (`src/server/context.ts`) carries the database handle and the workspace id. Every query is scoped by `ctx.workspaceId`.
- Expected refusals (validation, rule violations) return a `Result` (`src/server/result.ts`); unexpected failures throw.
- What belongs to the user rather than their workspace (their name and avatar, deleting their account) takes a `ProfileContext` instead (`src/server/accounts/profile.ts`): the database handle, the user's id and file storage. Its queries are scoped by `ctx.userId`.
- Work sessions (`src/server/projects/work-sessions.ts`) are an exception to workspace scoping: a member's single running timer and their sessions never overlapping are rules about the user's time, so the queries that keep them are scoped by `userId`.
- Scheduled jobs are the other exception: they run for every workspace at once, with no one logged in, so their service functions take a `db` (e.g. `refreshDueSoonNotifications()` in `src/server/notifications/due-soon.ts`). Each still writes rows to the workspace they came from.
- Server actions and route handlers are thin adapters: derive the context from the session with `requireWorkspaceContext()` (or `requireProfileContext()`) (`src/server/session.ts`), call the service, map the result to a response. No business logic in them.

### Auth and workspaces

- Better Auth (`src/server/auth/auth.ts`) handles email + password, email verification, password reset and Google sign-in; its endpoints are served at `/api/auth/*` and called from the browser through `src/lib/auth-client.ts`. A session only exists for a verified user.
- Signing up with email creates the user's personal workspace in the currency they picked, with them as `owner` (`workspace_members`). Signing up with Google creates the user without one: `requireWorkspaceContext()` (and so every app page) sends them to `/welcome` to choose the currency, which calls `setUpPersonalWorkspace()`.
- Account linking: continuing with Google links to an existing account with the same email only when Google and the account have both verified it; otherwise it fails with `account_not_linked` and creates nothing. Logged-in users link and unlink Google in settings (the Google address may differ); the only remaining way to log in can't be unlinked. The rules are tested in `src/server/auth/google.int.test.ts`. Every user has exactly one workspace for now; `workspaceContextForUser()` resolves it. It and `createPersonalWorkspace()` take a `db` rather than a context, because they run before there is one.
- `src/proxy.ts` redirects app routes to `/login` when there is no session cookie, but that is only an optimisation. **Every page, server action and route handler that reads or changes data calls `requireUser()` or `requireWorkspaceContext()` (or `requireStorageContext()`, which adds file storage, or `requireProfileContext()` for the user's own profile) itself**, because layouts don't re-render on client-side navigation. Under Cache Components, those calls read the request, so the components making them sit inside `<Suspense>`. The scheduled jobs' route handlers (`/api/cron/*`) are the exception: Vercel cron calls them with no session, so they check `CRON_SECRET` instead (`isCronRequest()`, `src/server/cron.ts`).
- Settings: users change their name and avatar, their email (it changes once they open the link Better Auth sends to the new address), their password, log out of all devices, and delete their account. Deleting it (`deleteAccount()`, run by Better Auth's `beforeDelete`) removes the user, the workspaces only they belong to with all their data, and the stored files, in one transaction. The workspace currency can change only until its first ledger transaction (`changeWorkspaceCurrency()`).
- The app's sections are listed in `src/lib/app-sections.ts`; the proxy treats their paths as logged-in only.

### Tests

- **Integration tests** (`*.int.test.ts`, next to the module) call service functions against a real Postgres. Import `test` from `@tests/integration/fixtures`: it gives each test a fresh workspace as `ctx`. Use `createWorkspace()` for extra workspaces (e.g. isolation checks). For auth flows, `createTestAuth()` gives an auth instance on the test database whose emails land in an in-memory `outbox`; sign up with `signUp()` (or `signUpVerified()`) and `uniqueEmail()`. For Google, `tests/integration/google.ts` fakes Google's token endpoint and gives a cookie-keeping `createBrowser(auth)` that can `continueWithGoogle()` and `linkGoogle()` as any `googleProfile()`. The database is rebuilt from the committed migrations at the start of each run.
- **Unit tests** (`*.test.ts`) are for pure modules with no database.
- **E2E** (`e2e/*.spec.ts`) covers a few critical journeys only; business rules are tested at the service layer.

### i18n

The interface is in English (`en`) and Serbian in Latin script (`sr-Latn`), listed in `src/i18n/config.ts` (with the browser languages that map to them); each has a catalogue registered in `src/i18n/messages.ts`. All UI text comes from the message catalogues in `messages/` via next-intl: `useTranslations` / `getTranslations`. Message keys are type-checked against the English catalogue, and a unit test (`src/i18n/messages.test.ts`) fails CI when a key exists in one catalogue but not another, so **add every new key to every catalogue**. Format dates, numbers and money with next-intl's formatter (`useFormatter` / `getFormatter`, or ICU arguments such as `{date, date, long}`), never by hand.

- URLs carry no locale. `src/proxy.ts` rewrites every page request to the hidden `[locale]` root segment (`src/app/[locale]/`), choosing the language from the `NEXT_LOCALE` cookie, else the browser's Accept-Language, else English. Pages read it as a root param (`src/i18n/request.ts`), so each locale prerenders statically. Server actions can't read root params: pass the locale to `getTranslations({ locale, namespace })` (e.g. `requireUser().locale`).
- The language is saved on the user (`users.locale`). New users get the one they were browsing in; logging in sets the device's cookie from the account; `AccountLocaleSync` in the app layouts catches devices that stayed logged in while it changed elsewhere. Emails and the personal workspace name use the account's language.
- Users switch language with `LanguageSwitcher` (in settings and the public footer). The language is the root segment, so switching reloads the page.

### PWA

Little Nook is installable but online-only. The manifest is `src/app/manifest.ts`, icons live in `public/icons/` (plus `src/app/icon.svg`, `apple-icon.png` and `favicon.ico`), and the brand colours in `src/lib/brand.ts`. The service worker (`public/sw.js`, registered in production builds only) caches the app shell: the `/offline` page shown when a page can't load, and the build's static assets. It never caches page HTML or data and leaves non-GET requests alone. It is registered as `/sw.js?v=<build version>` (Vercel deployment ID, else the git commit; see `next.config.ts`), so each deploy installs a fresh worker and drops the previous build's caches.

### UI components

shadcn/ui components are added with `pnpm dlx shadcn@latest add <component>` and live in `src/components/ui/`.

## CI

`.github/workflows/ci.yml` runs on pull requests to `main` and pushes to `main`: **lint** (ESLint + Prettier), **typecheck**, **test** (Postgres 17 service container, migrations applied), **e2e** (Playwright, Chromium, production build) and **build**. A newer run cancels a superseded one. Dependabot keeps npm packages and GitHub Actions up to date.
