"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Field, FormError, useAuthSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

import { SettingsNoticeText, SettingsSection } from "./settings-form-parts";

/**
 * Where the link in the email to the new address leads, once opened (see
 * `SettingsNotice`). Better Auth adds `error=` when the link has failed.
 */
const afterVerifying = "/settings?email=changed";

/**
 * The address the user logs in with, and changing it: the change takes
 * effect once they open the link emailed to the new address.
 */
export function EmailSection({ email }: { email: string }) {
  const t = useTranslations("AppPages.settings.email");
  const { error, pending, submit } = useAuthSubmit({ staysPending: false });
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [same, setSame] = useState(false);

  function changeEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const newEmail = String(form.get("newEmail") ?? "").trim();
    setSentTo(null);
    setSame(newEmail.toLowerCase() === email.toLowerCase());
    if (newEmail.toLowerCase() === email.toLowerCase()) return;
    void submit(
      () => authClient.changeEmail({ newEmail, callbackURL: afterVerifying }),
      () => setSentTo(newEmail),
    );
  }

  return (
    <SettingsSection title={t("title")}>
      <p className="text-sm">{t("current", { email })}</p>
      <form onSubmit={changeEmail} className="flex flex-col gap-3">
        <Field
          label={t("newEmail")}
          name="newEmail"
          type="email"
          autoComplete="email"
          required
        />
        <FormError code={error} />
        {same && (
          <p role="alert" className="text-sm text-destructive">
            {t("same")}
          </p>
        )}
        {sentTo && (
          <SettingsNoticeText>
            {t("sent", { email: sentTo })}
          </SettingsNoticeText>
        )}
        <Button type="submit" className="self-start" disabled={pending}>
          {pending ? t("submitting") : t("submit")}
        </Button>
      </form>
    </SettingsSection>
  );
}
