"use client";

import { cn } from "cn";
import { ExternalLink, PanelRight, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";

export type ViewedLink = {
  id: string;
  url: string;
  /** The link's label, or its site when it has none. */
  title: string;
  /** Where it plays beside the pattern; undefined when it can't. */
  embed?: string;
};

/**
 * A pattern (`children`) with its links. Every link opens in a new tab; on
 * wide screens, a video can also play in a panel beside the pattern, so it
 * can be followed while reading.
 */
export function PatternViewer({
  links,
  children,
}: {
  links: ViewedLink[];
  children: React.ReactNode;
}) {
  const t = useTranslations("Patterns.pattern");
  const [playing, setPlaying] = useState<ViewedLink>();

  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        playing && "lg:grid lg:grid-cols-2 lg:items-start lg:gap-8",
      )}
    >
      <div className="flex max-w-2xl flex-col gap-6">
        {children}
        {links.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold tracking-tight">
              {t("links")}
            </h2>
            <ul className="flex flex-col gap-2">
              {links.map((link) => (
                <li
                  key={link.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3"
                >
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-w-0 items-center gap-2 font-medium underline-offset-4 hover:underline"
                  >
                    <ExternalLink aria-hidden className="size-4 shrink-0" />
                    <span className="truncate">{link.title}</span>
                    <span className="sr-only">{t("opensInNewTab")}</span>
                  </a>
                  {link.embed && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      // Only wide screens have room beside the pattern.
                      className="hidden lg:inline-flex"
                      aria-pressed={playing?.id === link.id}
                      onClick={() => setPlaying(link)}
                    >
                      <PanelRight aria-hidden />
                      {t("watchBeside")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {playing && (
        <aside
          aria-label={playing.title}
          className="sticky top-6 hidden flex-col gap-2 lg:flex"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-medium">
              {playing.title}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("closeVideo")}
              onClick={() => setPlaying(undefined)}
            >
              <X aria-hidden />
            </Button>
          </div>
          <iframe
            key={playing.id}
            src={playing.embed}
            title={playing.title}
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            // YouTube refuses to play embeds that send no referrer.
            referrerPolicy="strict-origin-when-cross-origin"
            className="aspect-video w-full rounded-lg border"
          />
        </aside>
      )}
    </div>
  );
}
