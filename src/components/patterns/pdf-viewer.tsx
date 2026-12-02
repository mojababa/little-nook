"use client";

import { Download, Minus, Plus, Scan } from "lucide-react";
import { useTranslations } from "next-intl";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";

const zoomLevels = [1, 1.5, 2, 3];

/**
 * The most pixels one page's canvas gets: iOS Safari leaves larger
 * canvases blank, so sharpness gives way first when zoomed in.
 */
const maxCanvasPixels = 16_000_000;

/**
 * Shows a PDF in the page with PDF.js, as browsers on phones (Android's
 * especially) won't show one inline. Its pages are stacked to fit the
 * screen's width, and drawn as they scroll into view; zooming in scrolls
 * sideways.
 */
export function PdfViewer({
  src,
  downloadHref,
}: {
  /** Where the PDF is: our own file route, which redirects to storage. */
  src: string;
  downloadHref: string;
}) {
  const t = useTranslations("Patterns.viewer");
  const tFiles = useTranslations("Patterns.files");
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  /** Height over width of the first page, for pages not yet drawn. */
  const [aspect, setAspect] = useState(Math.SQRT2);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [width, setWidth] = useState(0);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      // Left before PDF.js arrived: don't start loading the file.
      if (cancelled) return;
      pdfjs.GlobalWorkerOptions.workerSrc ||= new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).toString();
      const task = pdfjs.getDocument({ url: src });
      destroy = () => task.destroy();
      const loaded = await task.promise;
      const first = (await loaded.getPage(1)).getViewport({ scale: 1 });
      if (cancelled) return;
      setAspect(first.height / first.width);
      setPdf(loaded);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [src]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const pageWidth = width * zoomLevels[zoom];

  return (
    <div className="flex flex-col gap-3">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-background py-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("zoomOut")}
          disabled={zoom === 0}
          onClick={() => setZoom((level) => Math.max(0, level - 1))}
        >
          <Minus aria-hidden />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("zoomIn")}
          disabled={zoom === zoomLevels.length - 1}
          onClick={() =>
            setZoom((level) => Math.min(zoomLevels.length - 1, level + 1))
          }
        >
          <Plus aria-hidden />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("fitWidth")}
          disabled={zoom === 0}
          onClick={() => setZoom(0)}
        >
          <Scan aria-hidden />
        </Button>
        {pdf && (
          <span className="text-sm text-muted-foreground">
            {t("pages", { count: pdf.numPages })}
          </span>
        )}
        <a
          href={downloadHref}
          className={buttonVariants({
            variant: "outline",
            className: "ml-auto",
          })}
        >
          <Download aria-hidden />
          {tFiles("download")}
        </a>
      </div>
      <div ref={frame} className="overflow-x-auto">
        {failed ? (
          <p role="alert" className="text-muted-foreground">
            {t("failed")}
          </p>
        ) : !pdf ? (
          <p className="text-muted-foreground">{t("loading")}</p>
        ) : (
          pageWidth > 0 && (
            <div className="flex w-max flex-col gap-3">
              {Array.from({ length: pdf.numPages }, (_, index) => (
                <PdfPage
                  key={index}
                  pdf={pdf}
                  number={index + 1}
                  width={pageWidth}
                  aspect={aspect}
                  label={t("page", { number: index + 1, count: pdf.numPages })}
                />
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}

/**
 * One page, `width` pixels wide, drawn while it is on or near the screen
 * and cleared once it is well away.
 */
function PdfPage({
  pdf,
  number,
  width,
  aspect,
  label,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  width: number;
  aspect: number;
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [height, setHeight] = useState<number>();

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry.isIntersecting),
      { rootMargin: "150% 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!near || !element) return;
    let task: RenderTask | undefined;
    let cancelled = false;
    (async () => {
      const page = await pdf.getPage(number);
      const scale = width / page.getViewport({ scale: 1 }).width;
      const cssViewport = page.getViewport({ scale });
      const pixelRatio = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(maxCanvasPixels / (cssViewport.width * cssViewport.height)),
      );
      const viewport = page.getViewport({ scale: scale * pixelRatio });
      if (cancelled) return;
      element.width = Math.floor(viewport.width);
      element.height = Math.floor(viewport.height);
      setHeight(cssViewport.height);
      task = page.render({ canvas: element, viewport });
      await task.promise;
    })().catch(() => {
      // Cancelled by a newer zoom or by leaving the page: nothing to do.
    });
    return () => {
      cancelled = true;
      task?.cancel();
      // Let go of the drawing: phones only have memory for a few pages'.
      element.width = 0;
      element.height = 0;
    };
  }, [pdf, number, width, near]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      className="rounded-sm border bg-white shadow-sm"
      style={{ width, height: height ?? width * aspect }}
    />
  );
}
