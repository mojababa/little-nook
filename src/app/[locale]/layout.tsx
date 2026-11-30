import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { notFound } from "next/navigation";
import { locale as localeParam } from "next/root-params";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";

import { ServiceWorkerRegistration } from "@/components/pwa/service-worker-registration";
import { isLocale, locales } from "@/i18n/config";
import { themeColor } from "@/lib/brand";

import "../globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext"],
});

// Every page is prerendered once per locale; the proxy picks which one a
// visitor gets (see src/i18n/request.ts).
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  return {
    title: { default: t("title"), template: t("titleTemplate") },
    description: t("description"),
    applicationName: t("title"),
    appleWebApp: {
      capable: true,
      title: t("title"),
      statusBarStyle: "default",
    },
  };
}

export const viewport: Viewport = {
  themeColor,
};

export default async function RootLayout({
  children,
}: LayoutProps<"/[locale]">) {
  const locale = await localeParam();
  // Reached only by asking for /<unknown>/… directly: the proxy never does.
  if (!isLocale(locale)) notFound();
  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
