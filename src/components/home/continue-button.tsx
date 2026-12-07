"use client";

import { Bookmark } from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import { bookmarkHref } from "@/components/projects/bookmark-link";
import { buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { ContinuePoint } from "@/server/home/home";

/**
 * Continue: straight to the bookmark when there is one, or a choice of
 * them when there are several. Nothing without any.
 */
export function ContinueButton({ bookmarks }: { bookmarks: ContinuePoint[] }) {
  const t = useTranslations("Home");
  const [open, setOpen] = useState(false);
  const label = (
    <>
      <Bookmark aria-hidden className="fill-current" />
      {t("continue")}
    </>
  );
  const style = buttonVariants({ size: "lg", className: "self-start px-4" });

  if (bookmarks.length === 0) return null;
  if (bookmarks.length === 1) {
    const [only] = bookmarks;
    return (
      <Link href={bookmarkHref(only.projectId, only.partId)} className={style}>
        {label}
      </Link>
    );
  }
  return (
    // Closed on the way out: Home is kept as it was while hidden, and comes
    // back with it.
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={style}>{label}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("continueTitle")}</DialogTitle>
          <DialogDescription>{t("continueIntro")}</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2">
          {bookmarks.map((point) => (
            <li key={point.partId}>
              <ContinueLink point={point} onClick={() => setOpen(false)} />
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** A bookmark to continue from: its project, its part, and where in it. */
function ContinueLink({
  point,
  onClick,
}: {
  point: ContinuePoint;
  onClick: () => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const part =
    point.instance === null
      ? point.partName
      : t("Projects.project.instance", {
          name: point.partName,
          number: point.instance,
        });
  const { row, stitch } = point.bookmark;
  return (
    <Link
      href={bookmarkHref(point.projectId, point.partId)}
      onClick={onClick}
      className="flex flex-col rounded-lg border px-3 py-2 hover:bg-muted"
    >
      <span className="font-medium break-words">
        {t("Home.part", { project: point.projectName, part })}
      </span>
      <span className="text-sm text-muted-foreground">
        {stitch === null
          ? t("Home.afterRow", { row: format.number(row + 1) })
          : t("Home.atStitch", {
              row: format.number(row + 1),
              stitch: format.number(stitch + 1),
            })}
      </span>
    </Link>
  );
}
