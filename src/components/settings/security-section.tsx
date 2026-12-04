"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Field, FormError, useAuthSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

import { SettingsNoticeText, SettingsSection } from "./settings-form-parts";

/** Changing the password, and logging out everywhere. */
export function SecuritySection({ hasPassword }: { hasPassword: boolean }) {
  const t = useTranslations("AppPages.settings.security");
  return (
    <SettingsSection title={t("title")}>
      {hasPassword ? (
        <ChangePasswordForm />
      ) : (
        <p className="text-sm text-muted-foreground">{t("noPassword")}</p>
      )}
      <LogOutEverywhere />
    </SettingsSection>
  );
}

function ChangePasswordForm() {
  const t = useTranslations("AppPages.settings.security");
  const { error, pending, submit } = useAuthSubmit({ staysPending: false });
  const [changed, setChanged] = useState(false);

  function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setChanged(false);
    void submit(
      () =>
        authClient.changePassword({
          currentPassword: String(form.get("currentPassword") ?? ""),
          newPassword: String(form.get("newPassword") ?? ""),
        }),
      () => {
        formElement.reset();
        setChanged(true);
      },
    );
  }

  return (
    <form onSubmit={changePassword} className="flex flex-col gap-3">
      <h3 className="font-medium">{t("changePassword")}</h3>
      <Field
        label={t("currentPassword")}
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        required
      />
      <Field
        label={t("newPassword")}
        hint={t("passwordHint")}
        name="newPassword"
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
      />
      <FormError code={error} />
      {changed && (
        <SettingsNoticeText>{t("passwordChanged")}</SettingsNoticeText>
      )}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? t("submittingPassword") : t("submitPassword")}
      </Button>
    </form>
  );
}

function LogOutEverywhere() {
  const t = useTranslations("AppPages.settings.security");
  const router = useRouter();
  const { error, pending, submit } = useAuthSubmit();

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <Button
        variant="outline"
        className="self-start"
        disabled={pending}
        aria-describedby="log-out-everywhere-hint"
        onClick={() =>
          submit(
            () => authClient.revokeSessions(),
            () => {
              router.replace("/login");
              router.refresh();
            },
          )
        }
      >
        <LogOut aria-hidden />
        {pending ? t("loggingOut") : t("logOutEverywhere")}
      </Button>
      <p id="log-out-everywhere-hint" className="text-xs text-muted-foreground">
        {t("logOutEverywhereHint")}
      </p>
      <FormError code={error} />
    </div>
  );
}
