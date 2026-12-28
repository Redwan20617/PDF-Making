"use client";
import { Check, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/field";
import { digits } from "@/lib/bangla";
import { formatRanges, parseRanges } from "@/lib/pages";
import type { Thumbnails } from "@/lib/pdf/preview";

export const GRID = "grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] sm:gap-3";

const TONES = {
  plain: "border-line bg-surface",
  brand: "border-brand-600 bg-brand-50 ring-1 ring-brand-600",
  danger: "border-danger-700 bg-danger-50 ring-1 ring-danger-700 [&_img]:opacity-40",
};
export type Tone = keyof typeof TONES;
export const tileClass = (tone: Tone) =>
  `relative grid w-full content-start gap-1.5 rounded-control border p-1.5 text-center text-sm transition-colors duration-150 select-none ${TONES[tone]}`;

/** Opens a file for drawing only when one of its pages comes into view. */
export function openLater(file: File): Thumbnails {
  let opened: Promise<Thumbnails> | undefined;
  return {
    get: async (index) => {
      opened ??= import("@/lib/pdf/preview").then(({ openThumbnails }) => openThumbnails(file));
      return (await opened.catch(() => undefined))?.get(index);
    },
    close() {
      void opened?.then(({ close }) => close(), () => undefined);
      opened = undefined;
    },
  };
}

/** A page's picture. It's drawn when it comes near the screen, so long documents open quickly. */
export function PagePicture({ page, turn = 0, thumbnails }: { page: number; turn?: number; thumbnails?: Thumbnails }) {
  const box = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!thumbnails) return;
    let current = true;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        watcher.disconnect();
        void thumbnails.get(page).then((picture) => current && setSrc(picture));
      },
      { rootMargin: "300px" },
    );
    watcher.observe(box.current!);
    return () => {
      current = false;
      watcher.disconnect();
    };
  }, [page, thumbnails]);

  return (
    <span ref={box} className="relative aspect-square overflow-hidden rounded bg-canvas">
      {src && (
        <img
          src={src}
          alt=""
          className="pointer-events-none absolute inset-0 m-auto max-h-full max-w-full border border-line transition-transform duration-200 ease-out motion-reduce:transition-none"
          style={{ transform: turn ? `rotate(${turn}deg)` : undefined }}
        />
      )}
    </span>
  );
}

type GridProps = {
  count: number;
  thumbnails?: Thumbnails;
  look: (page: number) => { tone: Tone; note?: string; turn?: number };
  /** Leave out to show the pages without letting the visitor pick them. */
  onToggle?: (page: number) => void;
};

/** Every page of a document in its original order. */
export function PageGrid({ count, thumbnails, look, onToggle }: GridProps) {
  return (
    <ol aria-label="Pages" className={GRID}>
      {Array.from({ length: count }, (_, page) => {
        const { tone, note, turn } = look(page);
        const Mark = tone === "danger" ? Trash2 : Check;
        const content = (
          <>
            <PagePicture page={page} turn={turn} thumbnails={thumbnails} />
            <span className="truncate">
              {page + 1}
              {note && <span className="text-brand-700"> · {note}</span>}
            </span>
          </>
        );
        return (
          <li key={page}>
            {onToggle ? (
              <button type="button" aria-label={`Page ${page + 1}`} aria-pressed={tone !== "plain"} onClick={() => onToggle(page)} className={tileClass(tone)}>
                {content}
                {tone !== "plain" && (
                  <span className={`absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full text-white ${tone === "danger" ? "bg-danger-700" : "bg-brand-600"}`}>
                    <Mark className="size-3.5" aria-hidden />
                  </span>
                )}
              </button>
            ) : (
              <div className={tileClass(tone)}>{content}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Pages chosen by typing "1-3, 5" or by clicking. The typed text is the one source of truth. */
export function usePageChoice(count: number, start = "") {
  return pageChoice(count, ...useState(start));
}

export function pageChoice(count: number, text: string, setText: (text: string) => void) {
  const { groups, error } = parseRanges(text, count);
  const pages = [...new Set(groups.flat())];
  const chosen = new Set(pages);
  return {
    text,
    setText,
    error,
    /** In the order typed. */
    pages,
    has: (page: number) => chosen.has(page),
    toggle: (page: number) => setText(formatRanges(chosen.has(page) ? pages.filter((other) => other !== page) : [...pages, page])),
  };
}

export const PagesField = ({ label, hint, choice }: { label: string; hint: string; choice: ReturnType<typeof pageChoice> }) => (
  <Input label={label} hint={hint} error={choice.error} value={choice.text} onChange={(event) => choice.setText(event.target.value)} placeholder={digits("1-3, 5")} autoComplete="off" />
);
