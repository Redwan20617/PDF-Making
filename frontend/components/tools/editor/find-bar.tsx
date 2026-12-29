"use client";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Bodies } from "@/lib/body";
import { seenBox, type Box, type Draft, type Sheet } from "@/lib/editor";
import { find } from "@/lib/find";
import type { Editing } from "@/lib/pdf/editing";
import { namePages } from "@/lib/pages";
import { boxesOf, type Cell } from "@/lib/pdf/read-page";
import { cellsNow, itemsOf, layersOf, spread } from "@/lib/spread";
import type { StageState } from "./stage";
import { IconButton } from "./tool-bar";

export type Found = { text: string; sheet: number; /** How the page was turned when these boxes were right. */ turn: number; boxes: Box[] };

/** Whether someone is searching, what they found, and which of the results they're at. */
export function useFind(show: StageState["show"]) {
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<Found[]>([]);
  const [hit, setHit] = useState(0);
  const showHit = useCallback((all: Found[], index: number) => {
    const one = all[index];
    if (!one) return;
    show(one, [one.boxes[0].x, one.boxes[0].y]);
    setHit(index);
  }, [show]);
  const lastFound = useRef(0);
  const onFound = useCallback((all: Found[]) => {
    setFound(all);
    // Starts at the page that's open, but stays put when only the page changed.
    if (all.length && !lastFound.current) showHit(all, 0);
    else setHit((now) => Math.min(now, Math.max(0, all.length - 1)));
    lastFound.current = all.length;
  }, [showHit]);
  const onClose = () => {
    setFinding(false);
    setFound([]);
    lastFound.current = 0;
  };
  const hitsOn = useMemo(() => {
    const lists = new Map<number, (Found & { current: boolean })[]>();
    found.forEach((one, i) => lists.set(one.sheet, [...(lists.get(one.sheet) ?? []), { ...one, current: i === hit }]));
    const none: (Found & { current: boolean })[] = [];
    return ({ id }: Sheet) => lists.get(id) ?? none;
  }, [found, hit]);
  return { finding, setFinding, hitsOn, bar: { found, at: hit, onFound, onMove: (to: number) => showHit(found, (to + found.length) % found.length), onClose } };
}

type Props = Pick<Draft, "sheets" | "items" | "removed" | "pictures"> & { reader: Editing; /** For text that goes on from one page to the next. */ bodies?: Bodies; found: Found[]; at: number; onFound: (found: Found[]) => void; onMove: (to: number) => void; onClose: () => void; /** What can be done with the results. */ children?: ReactNode };

const NOTHING_KNOWN: Bodies = new Map();
/** Finds words in the PDF and in text that was added. */
export function FindBar({ reader, sheets, items, removed, pictures, bodies = NOTHING_KNOWN, found, at, onFound, onMove, onClose, children }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"idle" | "searching" | "done" | "wordless">("idle");
  const [unclear, setUnclear] = useState<number[]>([]); // pages that may hold words that weren't found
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
      const missed: number[] = [];
      let words = false;
      let shown = performance.now();
      const draft = { sheets, items, removed, pictures };
      const spreads = spread(draft, bodies);
      const lists = itemsOf(spreads, items);
      for (const [index, sheet] of spreads.sheets.entries()) {
        const { id, turn } = sheet;
        for (const { sheet: home, page, changes } of layersOf(sheet, spreads, draft)) {
          const text = await reader.read(page).catch(() => undefined);
          if (!current) return;
          if ((!text || text.unclear) && !missed.includes(index)) missed.push(index);
          const cells = text ? cellsNow(text.cells, text.shows, changes) : [];
          words ||= cells.length > 0;
          const lift = sheet.lifts?.[home] ?? 0;
          for (const [first, last] of find(cells, query)) {
            const { text, boxes } = wordsAt(cells.slice(first, last + 1));
            all.push({ text, sheet: id, turn: 0, boxes: boxes.map((box) => ({ ...box, y: box.y - lift })) });
          }
        }
        for (const item of lists.get(id) ?? []) {
          if (item.kind !== "text") continue;
          words = true;
          // All of it lights up, because the browser places its letters.
          if (find([...item.text].map((char) => ({ text: char })), query).length) all.push({ text: item.text, sheet: id, turn, boxes: [seenBox(item, sheet)] });
        }
        if (all.length && performance.now() - shown > 300) {
          onFound([...all]); // a long file takes seconds, so results show as they come
          shown = performance.now();
        }
      }
      onFound(all);
      setUnclear(missed);
      setState(words ? "done" : "wordless");
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [reader, sheets, items, removed, pictures, bodies, query, onFound]);

  const status = state === "searching" ? (found.length ? `${at + 1} of ${found.length}…` : "Searching") : state === "wordless" ? "No text to search" : state === "done" ? (found.length ? `${at + 1} of ${found.length}` : "Not found") : "";
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (found.length) onMove(at + 1);
      }}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
      className="absolute top-2 right-2 left-2 z-20 flex flex-wrap items-center gap-1 rounded-control border border-line bg-surface p-1.5 shadow-raised sm:left-auto sm:w-96"
    >
      <input ref={field} type="search" aria-label="Search this PDF" placeholder="Search this PDF" value={query} onChange={(event) => setQuery(event.target.value)} className="h-10 min-w-0 flex-1 rounded-control px-2 text-base outline-offset-0 sm:text-sm [&::-webkit-search-cancel-button]:hidden" />
      <span role="status" className="shrink-0 px-1 text-sm text-muted tabular-nums">{status}</span>
      <IconButton name="Previous result" icon={ChevronUp} disabled={!found.length} onClick={() => onMove(at - 1)} />
      <IconButton name="Next result" icon={ChevronDown} disabled={!found.length} onClick={() => onMove(at + 1)} />
      <IconButton name="Close search" icon={X} onClick={onClose} />
      {state === "done" && unclear.length > 0 && <p className="basis-full px-2 pb-1 text-sm text-pretty text-muted">{missedPages(unclear)}</p>}
      {children}
    </form>
  );
}

export const wordsAt = (cells: Cell[]) => ({ text: cells.map(({ text }) => text).join("").trim(), boxes: boxesOf(cells) });
export const missedPages = (pages: number[]) => `Search can't read all words on ${namePages(pages)}. Look there yourself.`;
