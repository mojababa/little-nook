import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { SessionGate } from "@/components/app/session-gate";
import { PatternForm } from "@/components/patterns/pattern-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Patterns.pattern");
  return { title: t("newTitle") };
}

export default function NewPatternPage() {
  const t = useTranslations("Patterns.pattern");
  return (
    <main className="flex max-w-2xl flex-col gap-6">
      <Link
        href="/patterns"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {t("backToPatterns")}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t("newTitle")}</h1>
      <Suspense>
        <SessionGate>
          <PatternForm />
        </SessionGate>
      </Suspense>
    </main>
  );
}
