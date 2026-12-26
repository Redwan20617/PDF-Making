"use client";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { boundsOf, turned, type Box, type Draft, type Item, type Sheet } from "@/lib/editor";
import { find } from "@/lib/find";
import type { Editing } from "@/lib/pdf/editing";
import { boxesOf } from "@/lib/pdf/read-page";
import { IconButton } from "./tool-bar";

export type Found = { sheet: number; /** How the page was turned when these boxes were right. */ turn: number; boxes: Box[] };

type Props = { reader: Editing; sheets: Sheet[]; items: Item[]; removed: Draft["removed"]; found: Found[]; at: number; onFound: (found: Found[]) => void; onMove: (to: number) => void; onClose: () => void };

/** Finds words in the PDF and in text that was added. */
export function FindBar({ reader, sheets, items, removed, found, at, onFound, onMove, onClose }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"idle" | "searching" | "done" | "wordless">("idle");
  useEffect(() => field.current?.focus(), []);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setState("idle");
        return onFound([]);
      }
      setState("searching");
      const all: Found[] = [];
      let words = false;
      let shown = performance.now();
      for (const { id, page, size } of sheets) {
        if (page !== null) {
          const text = await reader.read(page).catch(() => undefined);
          if (!current) return;
          const gone = new Set(removed[page]?.map(([show]) => show));
          const cells = text?.cells.filter(({ piece }) => piece === undefined || !gone.has(text.shows[piece] ?? -1)) ?? [];
          words ||= cells.length > 0;
          for (const [first, last] of find(cells, query)) all.push({ sheet: id, turn: 0, boxes: boxesOf(cells.slice(first, last + 1)) });
        }
        for (const item of items) {
          if (item.kind !== "text" || item.sheet !== id) continue;
          words = true;
          // All of it lights up, because the browser places its letters.
          if (find([...item.text].map((char) => ({ text: char })), query).length) all.push({ sheet: id, turn: item.turn, boxes: [boundsOf(item, turned(size, item.turn)[0])] });
        }
        if (all.length && performance.now() - shown > 300) {
          onFound([...all]); // a long file takes seconds, so results show as they come
          shown = performance.now();
        }
      }
      onFound(all);
      setState(words ? "done" : "wordless");
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [reader, sheets, items, removed, query, onFound]);

  const status = state === "searching" ? (found.length ? `${at + 1} of ${found.length}…` : "Searching") : state === "wordless" ? "No text to search" : state === "done" ? (found.length ? `${at + 1} of ${found.length}` : "Not found") : "";
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (found.length) onMove(at + 1);
      }}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
      className="absolute top-2 right-2 left-2 z-20 flex items-center gap-1 rounded-control border border-line bg-surface p-1.5 shadow-raised sm:left-auto sm:w-96"
    >
      <input ref={field} type="search" aria-label="Search this PDF" placeholder="Search this PDF" value={query} onChange={(event) => setQuery(event.target.value)} className="h-10 min-w-0 flex-1 rounded-control px-2 text-base outline-offset-0 sm:text-sm [&::-webkit-search-cancel-button]:hidden" />
      <span role="status" className="shrink-0 px-1 text-sm text-muted tabular-nums">{status}</span>
      <IconButton name="Previous result" icon={ChevronUp} disabled={!found.length} onClick={() => onMove(at - 1)} />
      <IconButton name="Next result" icon={ChevronDown} disabled={!found.length} onClick={() => onMove(at + 1)} />
      <IconButton name="Close search" icon={X} onClick={onClose} />
    </form>
  );
}
