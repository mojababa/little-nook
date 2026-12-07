import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { OtherTransactionDialog } from "@/components/finances/other-transaction-dialog";
import { TransactionFilters } from "@/components/finances/transaction-filters";
import { TransactionList } from "@/components/finances/transaction-list";
import { buttonVariants } from "@/components/ui/button";
import { getWorkspace } from "@/server/accounts/workspaces";
import { listTransactions } from "@/server/finances/transactions";
import { listCategories } from "@/server/inventory/categories";
import { requireWorkspaceContext } from "@/server/session";

import {
  readTransactionSearchParams,
  transactionFilters,
} from "../search-params";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Finances");
  return { title: t("transactions") };
}

type SearchParams = Record<string, string | string[] | undefined>;

/** The first value of the search param `name`, if any. */
function firstValue(params: SearchParams, name: string) {
  const value = params[name];
  return Array.isArray(value) ? value[0] : value;
}

export default function TransactionsPage({
  searchParams,
}: PageProps<"/[locale]/finances/transactions">) {
  const t = useTranslations("Finances");
  return (
    <main className="flex flex-col gap-6">
      <Link
        href="/finances"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToFinances")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t("transactions")}
      </h1>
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
  const params = await searchParams;
  const current = readTransactionSearchParams((name) =>
    firstValue(params, name),
  );
  const [workspace, transactions, active, archived] = await Promise.all([
    getWorkspace(ctx),
    listTransactions(ctx, transactionFilters(current)),
    listCategories(ctx),
    listCategories(ctx, { archived: true }),
  ]);
  const filtered = Object.values(current).some(Boolean);
  const exportQuery = new URLSearchParams(
    Object.entries(current).filter(([, value]) => value),
  ).toString();

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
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
        <a
          href={`/api/finances/export${exportQuery && `?${exportQuery}`}`}
          download
          title={t("exportHint")}
          className={buttonVariants({ variant: "outline" })}
        >
          {t("exportCsv")}
        </a>
      </div>

      <section className="flex flex-col gap-4">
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
