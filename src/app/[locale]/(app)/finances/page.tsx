import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { OtherTransactionDialog } from "@/components/finances/other-transaction-dialog";
import {
  TransactionFilters,
  type TransactionSearchParams,
} from "@/components/finances/transaction-filters";
import { TransactionList } from "@/components/finances/transaction-list";
import { buttonVariants } from "@/components/ui/button";
import { getWorkspace } from "@/server/accounts/workspaces";
import { listTransactions } from "@/server/finances/transactions";
import { listCategories } from "@/server/inventory/categories";
import { requireWorkspaceContext } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppPages.finances");
  return { title: t("title") };
}

type SearchParams = Record<string, string | string[] | undefined>;

function parseSearchParams(params: SearchParams): TransactionSearchParams {
  const one = (value: SearchParams[string]) =>
    (Array.isArray(value) ? value[0] : value) ?? "";
  return {
    type: one(params.type),
    from: one(params.from),
    to: one(params.to),
    category: one(params.category),
  };
}

export default function FinancesPage({
  searchParams,
}: PageProps<"/[locale]/finances">) {
  const t = useTranslations("AppPages.finances");
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <Suspense>
        <Finances searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Finances({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [t, ctx] = await Promise.all([
    getTranslations("Finances"),
    requireWorkspaceContext(),
  ]);
  const current = parseSearchParams(await searchParams);
  const [workspace, transactions, active, archived] = await Promise.all([
    getWorkspace(ctx),
    listTransactions(ctx, {
      type: current.type,
      from: current.from,
      to: current.to,
      categoryId: current.category,
    }),
    listCategories(ctx),
    listCategories(ctx, { archived: true }),
  ]);
  const filtered = Object.values(current).some(Boolean);
  const exportQuery = new URLSearchParams(
    Object.entries(current).filter(([, value]) => value),
  ).toString();

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <OtherTransactionDialog
          target={{ record: "other_expense" }}
          currency={workspace.currency}
          label={t("addExpense")}
          variant="default"
        />
        <OtherTransactionDialog
          target={{ record: "other_income" }}
          currency={workspace.currency}
          label={t("addIncome")}
        />
      </div>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("transactions")}
          </h2>
          <a
            href={`/api/finances/export${exportQuery && `?${exportQuery}`}`}
            download
            title={t("exportHint")}
            className={buttonVariants({ variant: "outline" })}
          >
            {t("exportCsv")}
          </a>
        </div>
        <TransactionFilters
          key={JSON.stringify(current)}
          current={current}
          // History refers to archived categories too.
          categories={[...active, ...archived].sort((a, b) =>
            a.name.localeCompare(b.name),
          )}
        />
        {transactions.length ? (
          <TransactionList
            transactions={transactions}
            currency={workspace.currency}
          />
        ) : (
          <p className="text-muted-foreground">
            {filtered ? t("noMatches") : t("empty")}
          </p>
        )}
      </section>
    </>
  );
}
