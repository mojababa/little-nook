import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { OfferForm } from "@/components/offers/offer-form";
import { getWorkspace } from "@/server/accounts/workspaces";
import { browsePatterns } from "@/server/patterns/browse";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Offers.offer");
  return { title: t("newTitle") };
}

export default function NewOfferPage() {
  const t = useTranslations("Offers.offer");
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Link
        href="/offers"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToOffers")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t("newTitle")}</h1>
      <Suspense>
        <NewOffer />
      </Suspense>
    </main>
  );
}

async function NewOffer() {
  const ctx = await requireWorkspaceContext();
  const [patterns, workspace] = await Promise.all([
    browsePatterns(ctx),
    getWorkspace(ctx),
  ]);
  return (
    <OfferForm
      patterns={patterns.map(({ id, name }) => ({ id, name }))}
      currency={workspace.currency}
    />
  );
}
