import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { StoredImage } from "@/components/app/stored-image";
import { OfferPhotos } from "@/components/offers/offer-photos";
import { OfferPricing } from "@/components/offers/offer-pricing";
import { OfferSellButton } from "@/components/offers/offer-sell-button";
import { buttonVariants } from "@/components/ui/button";
import { fromMinorUnits, moneyFormat } from "@/lib/money";
import { getWorkspace } from "@/server/accounts/workspaces";
import { getOffer } from "@/server/offers/offers";
import { getOfferPricing } from "@/server/offers/pricing";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.offers");
  return { title: t("title") };
}

export default function OfferPage({
  params,
}: PageProps<"/[locale]/offers/[id]">) {
  const t = useTranslations("Offers.offer");
  return (
    <main className="flex flex-col gap-6">
      <Link
        href="/offers"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToOffers")}
      </Link>
      <Suspense>
        <OfferDetails params={params} />
      </Suspense>
    </main>
  );
}

async function OfferDetails({ params }: { params: Promise<{ id: string }> }) {
  const [t, tFiles, format, ctx, { id }] = await Promise.all([
    getTranslations("Offers"),
    getTranslations("Patterns.files"),
    getFormatter(),
    requireWorkspaceContext(),
    params,
  ]);
  const [offer, pricing, { currency }] = await Promise.all([
    getOffer(ctx, id),
    getOfferPricing(ctx, id),
    getWorkspace(ctx),
  ]);
  if (!offer || !pricing) notFound();
  const cover = offer.photos.find((photo) => photo.cover);
  const facts = [
    {
      term: t("offer.price"),
      value:
        offer.listedPrice === null
          ? t("noPrice")
          : format.number(
              fromMinorUnits(offer.listedPrice, currency),
              moneyFormat(currency),
            ),
    },
    {
      term: t("offer.stock"),
      value: offer.finishedStock
        ? t("inStock", { count: offer.finishedStock })
        : t("madeToOrder"),
    },
  ];

  return (
    <>
      {cover && (
        <StoredImage
          fileId={cover.id}
          alt={tFiles("coverOf", { name: offer.name })}
          className="max-h-80 w-full rounded-lg border object-cover"
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {offer.name}
          </h1>
          {offer.pattern && (
            <p className="text-sm text-muted-foreground">
              {t("offer.madeFrom")}{" "}
              <Link
                href={`/patterns/${offer.pattern.id}`}
                className="underline underline-offset-4"
              >
                {offer.pattern.name}
              </Link>
              {offer.pattern.archived && ` (${t("offer.archivedPattern")})`}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {!offer.archived && (
            <Link
              href={`/projects/new?offer=${offer.id}`}
              className={buttonVariants()}
            >
              {t("offer.startProject")}
            </Link>
          )}
          <Link
            href={`/offers/${offer.id}/edit`}
            className={buttonVariants({ variant: "outline" })}
          >
            {t("offer.edit")}
          </Link>
        </div>
      </div>
      {offer.archived && (
        <p className="rounded-lg border bg-muted px-4 py-3 text-sm">
          {t("offer.archivedNotice")}
        </p>
      )}
      <dl className="grid gap-x-6 gap-y-1 rounded-lg border px-4 py-3 sm:grid-cols-[auto_1fr]">
        {facts.map((fact) => (
          <div key={fact.term} className="contents">
            <dt className="text-sm text-muted-foreground">{fact.term}</dt>
            <dd className="mb-2 break-words sm:mb-0">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {offer.description ? (
        <p className="whitespace-pre-wrap">{offer.description}</p>
      ) : (
        <p className="text-muted-foreground">{t("offer.noDescription")}</p>
      )}
      <OfferPricing
        pricing={pricing}
        currency={currency}
        hasPattern={offer.pattern !== null}
      />
      <section aria-label={t("offer.pieces")} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("offer.pieces")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("offer.piecesHint")}
          </p>
        </div>
        {offer.finishedPieces.length > 0 && (
          <OfferSellButton piece={offer.finishedPieces[0]} />
        )}
        {offer.finishedPieces.length ? (
          <ul className="flex flex-col gap-1">
            {offer.finishedPieces.map((piece) => (
              <li key={piece.id}>
                <Link
                  href={`/projects/${piece.id}`}
                  className="underline-offset-4 hover:underline"
                >
                  {piece.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("offer.noPieces")}</p>
        )}
      </section>
      <OfferPhotos offerId={offer.id} photos={offer.photos} />
    </>
  );
}
