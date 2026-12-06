import type { NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";

import {
  readTransactionSearchParams,
  transactionFilters,
} from "@/app/[locale]/(app)/finances/search-params";
import { exportTransactionsCsv } from "@/server/finances/transactions";
import { requireUser, requireWorkspaceContext } from "@/server/session";

/**
 * The transaction list as a CSV download, narrowed by the same search
 * params as the Finances page (`type`, `from`, `to`, `category`), with its
 * headers and types in the user's language.
 */
export async function GET(request: NextRequest) {
  const ctx = await requireWorkspaceContext();
  const { locale } = await requireUser();
  const [t, tInventory] = await Promise.all([
    getTranslations({ locale, namespace: "Finances" }),
    getTranslations({ locale, namespace: "Inventory" }),
  ]);
  const params = request.nextUrl.searchParams;

  const csv = await exportTransactionsCsv(
    ctx,
    transactionFilters(readTransactionSearchParams((name) => params.get(name))),
    {
      columns: {
        date: t("csv.date"),
        type: t("csv.type"),
        category: t("csv.category"),
        item: t("csv.item"),
        variant: t("csv.variant"),
        quantity: t("csv.quantity"),
        unit: t("csv.unit"),
        amount: t("csv.amount"),
        currency: t("csv.currency"),
        note: t("csv.note"),
      },
      types: {
        purchase: t("types.purchase"),
        adjustment: t("types.adjustment"),
        other_expense: t("types.other_expense"),
        other_income: t("types.other_income"),
        consumption: t("types.consumption"),
        sale: t("types.sale"),
      },
      units: {
        piece: tInventory("unitNames.piece"),
        skein: tInventory("unitNames.skein"),
        gram: tInventory("unitNames.gram"),
        meter: tInventory("unitNames.meter"),
      },
    },
  );

  // Named for the day it was made: the server's, which only the name shows.
  const madeOn = new Date().toISOString().slice(0, 10);
  // A byte order mark, so spreadsheets read the names' letters (č, š) as UTF-8.
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${t("csv.filename")}-${madeOn}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
