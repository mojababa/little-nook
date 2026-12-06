import { Image as ImageIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { StoredImage } from "@/components/app/stored-image";
import {
  OfferFilters,
  type OfferSearchParams,
} from "@/components/offers/offer-filters";
import { buttonVariants } from "@/components/ui/button";
import { fromMinorUnits, moneyFormat } from "@/lib/money";
import { getWorkspace } from "@/server/accounts/workspaces";
import { browseOffers } from "@/server/offers/browse";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.offers");
  return { title: t("title") };
}

type SearchParams = Record<string, string | string[] | undefined>;

function parseSearchParams(params: SearchParams): OfferSearchParams {
  const one = (value: SearchParams[string]) =>
    (Array.isArray(value) ? value[0] : value) ?? "";
  return { q: one(params.q), archived: one(params.archived) === "1" };
}

export default function OffersPage({
  searchParams,
}: PageProps<"/[locale]/offers">) {
  const t = useTranslations();
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("AppPages.offers.title")}
        </h1>
        <Link href="/offers/new" className={buttonVariants()}>
          {t("Offers.newOffer")}
        </Link>
      </div>
      <Suspense>
        <Offers searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Offers({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [t, format, ctx, params] = await Promise.all([
    getTranslations("Offers"),
    getFormatter(),
    requireWorkspaceContext(),
    searchParams,
  ]);
  const current = parseSearchParams(params);
  const [offers, { currency }] = await Promise.all([
    browseOffers(ctx, { search: current.q, archived: current.archived }),
    getWorkspace(ctx),
  ]);

  return (
    <>
      <OfferFilters key={JSON.stringify(current)} current={current} />
      {offers.length ? (
        <ul className="flex flex-col gap-3">
          {offers.map((offer) => (
            <li
              key={offer.id}
              className="flex items-start gap-3 rounded-lg border p-3 sm:p-4"
            >
              {offer.coverId ? (
                <StoredImage
                  fileId={offer.coverId}
                  alt=""
                  loading="lazy"
                  className="size-16 shrink-0 rounded-md border object-cover"
                />
              ) : (
                <span className="flex size-16 shrink-0 items-center justify-center rounded-md border bg-muted">
                  <ImageIcon
                    aria-hidden
                    className="size-6 text-muted-foreground"
                  />
                </span>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link
                    href={`/offers/${offer.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {offer.name}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {offer.listedPrice === null
                      ? t("noPrice")
                      : format.number(
                          fromMinorUnits(offer.listedPrice, currency),
                          moneyFormat(currency),
                        )}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {[
                    offer.finishedStock
                      ? t("inStock", { count: offer.finishedStock })
                      : t("madeToOrder"),
                    ...(offer.archived ? [t("archived")] : []),
                  ].join(" · ")}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          {current.q
            ? t("noMatches")
            : current.archived
              ? t("noArchived")
              : t("empty")}
        </p>
      )}
    </>
  );
}
