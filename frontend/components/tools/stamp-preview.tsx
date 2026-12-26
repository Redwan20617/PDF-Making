"use client";
import { useEffect, useRef, useState } from "react";

type Props = {
  file: File;
  /** The page to show, counted from 0. */
  page: number;
  /** Changes whenever the result would look different. */
  version: string;
  /** Runs the tool on a file that holds only that page. */
  stamp: (onePage: File) => Promise<{ blob: Blob }>;
};

/** Shows the real result on one page. It uses the tool itself, so the preview can't differ from the download. */
export function StampPreview({ file, page, version, stamp }: Props) {
  const [picture, setPicture] = useState<string>();
  const [failed, setFailed] = useState(false);
  const single = useRef<{ page: number; file: File }>(undefined);
  const latest = useRef(stamp);
  useEffect(() => void (latest.current = stamp));

  useEffect(() => {
    let current = true;
    async function draw() {
      if (single.current?.page !== page) {
        const { arrangePages } = await import("@/lib/pdf/arrange");
        single.current = { page, file: new File([(await arrangePages(file, [{ page }])).blob], file.name) };
      }
      const { blob } = await latest.current(single.current.file);
      const { drawFirstPage } = await import("@/lib/pdf/preview");
      const next = current ? await drawFirstPage(blob, 560) : undefined;
      if (!current) return;
      setPicture(next);
      setFailed(false);
    }
    const timer = setTimeout(() => draw().catch(() => current && setFailed(true)), 150); // wait for typing to pause
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [file, page, version]);

  return (
    <figure className="order-first grid content-start justify-items-center gap-2 md:order-none">
      <div className="grid min-h-64 w-full place-items-center rounded-control border border-line bg-canvas p-3">
        {picture && !failed ? (
          <img src={picture} alt={`Preview of page ${page + 1}`} className="max-h-64 max-w-full md:max-h-96 border border-line" />
        ) : (
          <p className="text-sm text-muted">{failed ? "The preview couldn't be drawn." : "Preparing the preview"}</p>
        )}
      </div>
      <figcaption className="text-sm text-muted">Preview of page {page + 1}</figcaption>
    </figure>
  );
}
