import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { SessionGate } from "@/components/app/session-gate";
import { SignInMethods } from "@/components/app/sign-in-methods";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { DeleteAccount } from "@/components/settings/delete-account";
import { EmailSection } from "@/components/settings/email-section";
import { ProfileSection } from "@/components/settings/profile-section";
import { SecuritySection } from "@/components/settings/security-section";
import { SettingsNotice } from "@/components/settings/settings-notice";
import { StitchTerminologySection } from "@/components/settings/stitch-terminology-section";
import { WorkspaceSection } from "@/components/settings/workspace-section";
import { getStitchTerminology } from "@/server/accounts/preferences";
import { getProfile } from "@/server/accounts/profile";
import { getWorkspace } from "@/server/accounts/workspaces";
import { isGoogleSignInEnabled } from "@/server/auth";
import {
  requireProfileContext,
  requireSignInMethods,
  requireWorkspaceContext,
} from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.settings");
  return { title: t("title") };
}

export default function SettingsPage() {
  const t = useTranslations("AppPages.settings");
  return (
    <main className="flex max-w-xl flex-col gap-10">
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <Suspense>
        {/* Back from the new email's link, or from linking Google. */}
        <SettingsNotice />
      </Suspense>
      <Suspense>
        <SessionGate>
          <AccountSections />
        </SessionGate>
      </Suspense>
      <section className="flex flex-col gap-3">
        <h2
          id="settings-language"
          className="text-lg font-semibold tracking-tight"
        >
          {t("language.title")}
        </h2>
        <LanguageSwitcher
          className="w-full max-w-xs [&_select]:h-10"
          aria-describedby="settings-language-hint"
        />
        <p
          id="settings-language-hint"
          className="text-sm text-muted-foreground"
        >
          {t("language.hint")}
        </p>
      </section>
      <Suspense>
        <SessionGate>
          <StitchTerminology />
        </SessionGate>
      </Suspense>
      <Suspense>
        <SessionGate>
          <SecuritySections />
        </SessionGate>
      </Suspense>
    </main>
  );
}

/** The profile, email and workspace. */
async function AccountSections() {
  const ctx = await requireWorkspaceContext();
  const [profile, workspace] = await Promise.all([
    getProfile(ctx),
    getWorkspace(ctx),
  ]);
  return (
    <>
      <ProfileSection name={profile.name} avatarId={profile.avatarId} />
      <EmailSection email={profile.email} />
      <WorkspaceSection
        name={workspace.name}
        currency={workspace.currency}
        currencyLocked={workspace.currencyLocked}
        hourlyRate={workspace.hourlyRate}
        materialsMarkup={workspace.materialsMarkup}
      />
    </>
  );
}

/** The stitch names the user writes and reads rows in. */
async function StitchTerminology() {
  const terminology = await getStitchTerminology(await requireProfileContext());
  return <StitchTerminologySection terminology={terminology} />;
}

/** How the user logs in, their password and sessions, and deleting it all. */
async function SecuritySections() {
  const methods = await requireSignInMethods();
  return (
    <>
      <SignInMethods {...methods} googleAvailable={isGoogleSignInEnabled()} />
      <SecuritySection hasPassword={methods.hasPassword} />
      <DeleteAccount hasPassword={methods.hasPassword} />
    </>
  );
}
