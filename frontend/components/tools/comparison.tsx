"use client";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Props = {
  title?: string;
  /** Leave out to look at only the new version. */
  before?: Blob;
  after: Blob;
  pages: number;
  start?: number;
  /** Which page of `before` belongs to a page of `after`. The same one when left out. */
  match?: (page: number) => number;
  /** What the new version is called: under the slider, and to people who can't see it. */
  name?: string;
  alt?: string;
  /** Text to read next to each page. */
  beside?: (page: number) => ReactNode;
};

/** The same page from two versions of a document, with a slider that moves the border between them. */
export function Comparison({ title = "Compare the quality", before, after, pages, start = 0, match = (page) => page, name = "Compressed", alt = "the new PDF", beside }: Props) {
  const [page, setPage] = useState(start);
  const [drawn, setDrawn] = useState<{ page: number; pictures?: string[] }>();
  const [split, setSplit] = useState(50);
  const [zoomed, setZoomed] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  // Keep the middle of the page in view, because that's where the border starts.
  useLayoutEffect(() => {
    if (view.current) view.current.scrollLeft = (view.current.scrollWidth - view.current.clientWidth) / 2;
  }, [zoomed]);

  const original = match(page);
  useEffect(() => {
    let current = true;
    void draw([...(before ? [{ file: before, page: original }] : []), { file: after, page }]).then(
      (pictures) => current && setDrawn({ page, pictures }),
      () => current && setDrawn({ page }),
    );
    return () => {
      current = false;
    };
  }, [before, after, page, original]);

  const pictures = drawn?.pictures;
  if (drawn && !pictures) return <p>The pages couldn&apos;t be drawn. You can still download the file.</p>;
  return (
    <section aria-label={title} className="grid w-full gap-3 border-t border-line pt-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium text-ink">{title}</h2>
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
      <div className={beside && "grid gap-3 md:grid-cols-2"}>
        <div ref={view} tabIndex={0} role="group" aria-label={before ? "Page, before and after" : "Page"} className="h-[28rem] overflow-auto rounded-control border border-line bg-canvas">
          {pictures && (
            <div className={`relative mx-auto ${zoomed ? "w-[250%]" : "w-full"} ${drawn.page === page ? "" : "opacity-50"}`}>
              {before && <img src={pictures[0]} alt={`Page ${match(drawn.page) + 1} of your original`} className="w-full" />}
              <img
                src={pictures.at(-1)}
                alt={`Page ${drawn.page + 1} of ${alt}`}
                className={before ? "absolute inset-0 size-full object-contain" : "w-full"}
                style={before && { clipPath: `inset(0 0 0 ${split}%)` }}
              />
              {before && <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-brand-600" style={{ left: `${split}%` }} />}
            </div>
          )}
        </div>
        {beside && (
          <div tabIndex={0} role="group" aria-label={`Text of page ${page + 1}`} className="max-h-[28rem] min-h-32 overflow-auto rounded-control border border-line p-4 text-base leading-relaxed break-words whitespace-pre-wrap text-ink [unicode-bidi:plaintext]">
            {beside(page)}
          </div>
        )}
      </div>
      {before && (
        <label className="grid gap-1">
          <span className="flex justify-between">
            <span>Original</span>
            <span className="sr-only">Move the border between the two versions</span>
            <span>{name}</span>
          </span>
          <input type="range" min={0} max={100} value={split} onChange={(event) => setSplit(Number(event.target.value))} className="h-11 w-full accent-brand-600" />
        </label>
      )}
    </section>
  );
}

async function draw(wanted: { file: Blob; page: number }[]) {
  const { openForDrawing, drawPage } = await import("@/lib/pdf/preview");
  const pictures: string[] = [];
  for (const { file, page } of wanted) {
    const { doc, close } = await openForDrawing(file);
    try {
      pictures.push((await drawPage(doc, page, (width) => 1600 / width)).toDataURL());
    } finally {
      close();
    }
  }
  return pictures;
}
