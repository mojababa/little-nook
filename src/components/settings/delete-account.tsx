"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Field, FormError, useAuthSubmit } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";

import { SettingsSection } from "./settings-form-parts";

/**
 * Deleting the account, workspace and stored files with it, once
 * confirmed: with the password, or for Google-only accounts a log-in
 * under a day old (Better Auth's check).
 */
export function DeleteAccount({ hasPassword }: { hasPassword: boolean }) {
  const t = useTranslations("AppPages.settings.deleteAccount");
  const router = useRouter();
  const { error, pending, submit } = useAuthSubmit();

  function deleteAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    void submit(
      () =>
        authClient.deleteUser(
          hasPassword ? { password: String(password ?? "") } : {},
        ),
      () => {
        router.replace("/");
        router.refresh();
      },
    );
  }

  return (
    <SettingsSection title={t("title")}>
      <p className="text-sm text-muted-foreground">{t("intro")}</p>
      <Dialog>
        <DialogTrigger
          render={<Button variant="destructive" className="self-start" />}
        >
          <Trash2 aria-hidden />
          {t("open")}
        </DialogTrigger>
        <DialogContent>
          <form onSubmit={deleteAccount} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t("confirmTitle")}</DialogTitle>
              <DialogDescription>
                {hasPassword ? t("confirmPassword") : t("confirmRecentLogin")}
              </DialogDescription>
            </DialogHeader>
            {hasPassword && (
              <Field
                label={t("password")}
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            )}
            <FormError code={error} />
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>
                {t("cancel")}
              </DialogClose>
              <Button type="submit" variant="destructive" disabled={pending}>
                {pending ? t("deleting") : t("confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}
