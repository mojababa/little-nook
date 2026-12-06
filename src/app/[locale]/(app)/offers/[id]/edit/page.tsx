import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { OfferForm } from "@/components/offers/offer-form";
import { OfferLifecycleButtons } from "@/components/offers/offer-lifecycle-buttons";
import { getWorkspace } from "@/server/accounts/workspaces";
import { getOffer } from "@/server/offers/offers";
import { getOfferPricing } from "@/server/offers/pricing";
import { browsePatterns } from "@/server/patterns/browse";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Offers.offer");
  return { title: t("editTitle") };
}

export default function EditOfferPage({
  params,
}: PageProps<"/[locale]/offers/[id]/edit">) {
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Suspense>
        <EditOffer params={params} />
      </Suspense>
    </main>
  );
}

async function EditOffer({ params }: { params: Promise<{ id: string }> }) {
  const [t, ctx, { id }] = await Promise.all([
    getTranslations("Offers"),
    requireWorkspaceContext(),
    params,
  ]);
  const [offer, pricing, patterns, workspace] = await Promise.all([
    getOffer(ctx, id),
    getOfferPricing(ctx, id),
    browsePatterns(ctx),
    getWorkspace(ctx),
  ]);
  if (!offer || !pricing) notFound();

  return (
    <>
      <Link
        href={`/offers/${offer.id}`}
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("offer.backToOffer")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t("offer.editTitle")}
      </h1>
      <OfferForm
        offer={offer}
        patterns={patterns.map(({ id, name }) => ({ id, name }))}
        currency={workspace.currency}
        pricing={pricing.inputs}
      />
      <section className="flex flex-col gap-3 border-t pt-6">
        <p className="text-sm text-muted-foreground">{t("lifecycle.hint")}</p>
        <OfferLifecycleButtons id={offer.id} archived={offer.archived} />
      </section>
    </>
  );
}
