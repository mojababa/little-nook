"use client";

import {
  BookOpen,
  House,
  Package,
  Settings,
  SquareKanban,
  Tag,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { appSections, type AppSection } from "@/lib/app-sections";

const icons: Record<AppSection["key"], LucideIcon> = {
  home: House,
  inventory: Package,
  patterns: BookOpen,
  projects: SquareKanban,
  offers: Tag,
  finances: Wallet,
  settings: Settings,
};

type IsCurrent = (href: string) => boolean;

function useIsCurrent(): IsCurrent {
  const pathname = usePathname();
  return (href) => pathname === href || pathname.startsWith(`${href}/`);
}

const noneCurrent: IsCurrent = () => false;

// The navigation marks the current section, which needs the URL. On pages
// with a dynamic segment (e.g. /inventory/items/[id]) the URL is only known
// at request time, so each navigation prerenders unmarked and the marked one
// streams in (see usePathname with Cache Components in the Next.js docs).

/** Desktop: every section in a sidebar. */
export function AppSidebarNav() {
  return (
    <Suspense fallback={<SidebarNav isCurrent={noneCurrent} />}>
      <CurrentSidebarNav />
    </Suspense>
  );
}

function CurrentSidebarNav() {
  return <SidebarNav isCurrent={useIsCurrent()} />;
}

function SidebarNav({ isCurrent }: { isCurrent: IsCurrent }) {
  const t = useTranslations("AppNav");
  return (
    <nav aria-label={t("label")}>
      <ul className="flex flex-col gap-1">
        {appSections.map(({ key, href }) => {
          const Icon = icons[key];
          return (
            <li key={key}>
              <Link
                href={href}
                aria-current={isCurrent(href) ? "page" : undefined}
                className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground"
              >
                <Icon className="size-4" aria-hidden />
                {t(key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Mobile: a bottom tab bar. Settings lives in the top bar instead. */
export function AppTabBarNav() {
  return (
    <Suspense fallback={<TabBarNav isCurrent={noneCurrent} />}>
      <CurrentTabBarNav />
    </Suspense>
  );
}

function CurrentTabBarNav() {
  return <TabBarNav isCurrent={useIsCurrent()} />;
}

function TabBarNav({ isCurrent }: { isCurrent: IsCurrent }) {
  const t = useTranslations("AppNav");
  return (
    <nav
      aria-label={t("label")}
      className="fixed inset-x-0 bottom-0 z-10 border-t bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="grid grid-cols-6">
        {appSections
          .filter(({ key }) => key !== "settings")
          .map(({ key, href }) => {
            const Icon = icons[key];
            return (
              <li key={key}>
                <Link
                  href={href}
                  aria-current={isCurrent(href) ? "page" : undefined}
                  className="flex flex-col items-center gap-1 px-1 py-2 text-[0.7rem] text-muted-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"
                >
                  <Icon className="size-5" aria-hidden />
                  <span className="max-w-full truncate">{t(key)}</span>
                </Link>
              </li>
            );
          })}
      </ul>
    </nav>
  );
}

export function SettingsLink() {
  return (
    <Suspense fallback={<SettingsIconLink isCurrent={noneCurrent} />}>
      <CurrentSettingsLink />
    </Suspense>
  );
}

function CurrentSettingsLink() {
  return <SettingsIconLink isCurrent={useIsCurrent()} />;
}

function SettingsIconLink({ isCurrent }: { isCurrent: IsCurrent }) {
  const t = useTranslations("AppNav");
  return (
    <Link
      href="/settings"
      aria-label={t("settings")}
      aria-current={isCurrent("/settings") ? "page" : undefined}
      className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:text-foreground"
    >
      <Settings className="size-5" aria-hidden />
    </Link>
  );
}
