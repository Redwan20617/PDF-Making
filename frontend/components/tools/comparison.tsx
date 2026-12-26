"use client";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type Props = { before: Blob; after: Blob; pages: number; start: number };

/** The same page from two versions of a PDF, with a slider that moves the border between them. */
export function Comparison({ before, after, pages, start }: Props) {
  const [page, setPage] = useState(start);
  const [drawn, setDrawn] = useState<{ page: number; pictures?: string[] }>();
  const [split, setSplit] = useState(50);
  const [zoomed, setZoomed] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  // Keep the middle of the page in view, because that's where the border starts.
  useLayoutEffect(() => {
    if (view.current) view.current.scrollLeft = (view.current.scrollWidth - view.current.clientWidth) / 2;
  }, [zoomed]);

  useEffect(() => {
    let current = true;
    void drawBoth(before, after, page).then(
      (pictures) => current && setDrawn({ page, pictures }),
      () => current && setDrawn({ page }),
    );
    return () => {
      current = false;
    };
  }, [before, after, page]);

  const pictures = drawn?.pictures;
  if (drawn && !pictures) return <p>The comparison couldn&apos;t be drawn. You can still download the file.</p>;
  return (
    <section aria-label="Compare the quality" className="grid w-full gap-3 border-t border-line pt-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium text-ink">Compare the quality</h2>
        <div className="flex items-center">
          {pages > 1 && (
            <>
              <Button variant="ghost" size="icon" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <span aria-live="polite">
                Page {page + 1} of {pages}
              </span>
              <Button variant="ghost" size="icon" aria-label="Next page" disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </>
          )}
          <Button variant="ghost" size="icon" aria-label={zoomed ? "Zoom out" : "Zoom in"} onClick={() => setZoomed(!zoomed)}>
            {zoomed ? <ZoomOut className="size-4" aria-hidden /> : <ZoomIn className="size-4" aria-hidden />}
          </Button>
        </div>
      </div>
      <div ref={view} tabIndex={0} role="group" aria-label="Page, before and after" className="h-[28rem] overflow-auto rounded-control border border-line bg-canvas">
        {pictures && (
          <div className={`relative mx-auto ${zoomed ? "w-[250%]" : "w-full"} ${drawn.page === page ? "" : "opacity-50"}`}>
            <img src={pictures[0]} alt={`Page ${drawn.page + 1} of your original`} className="w-full" />
            <img src={pictures[1]} alt={`Page ${drawn.page + 1} of the new PDF`} className="absolute inset-0 size-full" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
            <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-brand-600" style={{ left: `${split}%` }} />
          </div>
        )}
      </div>
      <label className="grid gap-1">
        <span className="flex justify-between">
          <span>Original</span>
          <span className="sr-only">Move the border between the two versions</span>
          <span>Compressed</span>
        </span>
        <input type="range" min={0} max={100} value={split} onChange={(event) => setSplit(Number(event.target.value))} className="h-11 w-full accent-brand-600" />
      </label>
    </section>
  );
}

async function drawBoth(before: Blob, after: Blob, page: number) {
  const { openForDrawing, drawPage } = await import("@/lib/pdf/preview");
  const pictures: string[] = [];
  for (const file of [before, after]) {
    const { doc, close } = await openForDrawing(file);
    try {
      pictures.push((await drawPage(doc, page, (width) => 1600 / width)).toDataURL());
    } finally {
      close();
    }
  }
  return pictures;
}
