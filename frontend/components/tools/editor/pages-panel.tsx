"use client";
import { ArrowDown, ArrowUp, FilePlus, RotateCw, Trash2 } from "lucide-react";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { SortableArea, useSortableItem } from "@/components/ui/sortable";
import { isOwn, picturesIn, turned, type Item, type Sheet } from "@/lib/editor";
import { pushesOn } from "@/lib/flow";
import type { Editing } from "@/lib/pdf/editing";
import { ItemView } from "./item-view";
import { Picture } from "./sheet-view";
import { IconButton } from "./tool-bar";

type Removed = [show: number, gap: number][];
type Props = {
  sheets: Sheet[];
  current: number;
  reader: Editing;
  itemsOn: (sheet: Sheet) => Item[];
  removedOn: (sheet: Sheet) => Removed | undefined;
  picturesOn: (sheet: Sheet) => number[] | undefined;
  onGo: (id: number) => void;
  onMove: (from: number, to: number) => void;
  onTurn: () => void;
  onAdd: () => void;
  onDelete: () => void;
  /** Only shows the pages. */
  fixed?: boolean;
  children?: ReactNode;
};

/** The pages in small, with everything on them. The buttons work on the page that's open. */
export function PagesPanel({ sheets, current, reader, itemsOn, removedOn, picturesOn, onGo, onMove, onTurn, onAdd, onDelete, fixed, children }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const at = sheets.findIndex(({ id }) => id === current);
  useEffect(() => void list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }), [current]);
  return (
    <>
      <div role="group" aria-label="Page actions" hidden={fixed} className="flex shrink-0 flex-wrap justify-center border-b border-line p-1">
        <IconButton name="Rotate page" icon={RotateCw} className="lg:size-8" onClick={onTurn} />
        <IconButton name="Move page up" icon={ArrowUp} className="lg:size-8" disabled={at < 1} onClick={() => onMove(at, at - 1)} />
        <IconButton name="Move page down" icon={ArrowDown} className="lg:size-8" disabled={at === sheets.length - 1} onClick={() => onMove(at, at + 1)} />
        <IconButton name="Add blank page" icon={FilePlus} className="lg:size-8" onClick={onAdd} />
        <IconButton name="Delete page" icon={Trash2} className="lg:size-8" disabled={sheets.length === 1} onClick={onDelete} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {children}
        <SortableArea ids={sheets.map(({ id }) => id)} layout="grid" onMove={onMove}>
          <ol ref={list} aria-label="Pages" className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-1">
            {sheets.map((sheet, index) => (
              <Thumb key={sheet.id} sheet={sheet} place={index + 1} current={sheet.id === current} reader={reader} items={itemsOn(sheet)} removed={removedOn(sheet)} pictures={picturesOn(sheet)} fixed={fixed} onGo={onGo} />
            ))}
          </ol>
        </SortableArea>
      </div>
    </>
  );
}

const WIDE = 104;
type ThumbProps = { sheet: Sheet; place: number; current: boolean; reader: Editing; items: Item[]; removed?: Removed; pictures?: number[]; fixed?: boolean; onGo: (id: number) => void };

const Thumb = memo(
  function Thumb({ sheet, place, current, reader, items, removed, pictures, fixed, onGo }: ThumbProps) {
    const { handle, ref, style } = useSortableItem(sheet.id, fixed);
    const box = useRef<HTMLSpanElement>(null);
    const [near, setNear] = useState(false);
    useEffect(() => {
      const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "300px" });
      watcher.observe(box.current!);
      return () => watcher.disconnect();
    }, []);
    const [width, height] = turned(sheet.size, sheet.turn);
    const zoom = WIDE / Math.max(width, height);
    return (
      <li ref={ref} style={style}>
        <button
          type="button"
          {...handle}
          aria-label={`Go to page ${place}`}
          aria-current={current || undefined}
          onClick={() => onGo(sheet.id)}
          className="grid w-full cursor-grab touch-manipulation justify-items-center gap-1 rounded-control p-1.5 text-xs text-muted select-none [-webkit-touch-callout:none] hover:bg-brand-50 aria-[current]:bg-brand-100 aria-[current]:font-medium aria-[current]:text-brand-700"
        >
          <span ref={box} className="grid size-26 place-items-center">
            <span className="pointer-events-none relative block bg-white ring-1 ring-line" style={{ width: width * zoom, height: height * zoom }}>
              {near && sheet.page !== null && <Picture reader={reader} page={sheet.page} removed={removed} pictures={picturesIn(pictures, items)} pushes={pushesOn(items)} zoom={zoom} turn={sheet.turn} width={width} />}
              {near && (
                <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 size-full" aria-hidden>
                  {items.filter((item) => !isOwn(item)).map((item) => (
                    <ItemView key={item.id} item={item} sheet={sheet} />
                  ))}
                </svg>
              )}
            </span>
          </span>
          {place}
        </button>
      </li>
    );
  },
  (a, b) => a.sheet === b.sheet && a.place === b.place && a.current === b.current && a.removed === b.removed && a.pictures === b.pictures && a.onGo === b.onGo && a.items.length === b.items.length && a.items.every((item, i) => item === b.items[i]),
);
