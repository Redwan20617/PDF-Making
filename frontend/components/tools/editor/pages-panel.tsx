"use client";
import { ArrowDown, ArrowUp, FilePlus, RotateCw, Trash2 } from "lucide-react";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { SortableArea, useSortableItem } from "@/components/ui/sortable";
import { isOwn, turned, type Item, type Sheet } from "@/lib/editor";
import { keyOf, type Editing } from "@/lib/pdf/editing";
import type { Layer } from "@/lib/spread";
import { ItemView } from "./item-view";
import { Picture } from "./sheet-view";
import { IconButton } from "./tool-bar";

type Props = {
  sheets: Sheet[];
  current: number;
  reader: Editing;
  itemsOn: (sheet: Sheet) => Item[];
  layersOn: (sheet: Sheet) => Layer[];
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
export function PagesPanel({ sheets, current, reader, itemsOn, layersOn, onGo, onMove, onTurn, onAdd, onDelete, fixed, children }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const at = sheets.findIndex(({ id }) => id === current);
  const added = !!sheets[at]?.added; // it goes along with the page before it, and is gone when nothing's left on it
  useEffect(() => void list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }), [current]);
  return (
    <>
      <div role="group" aria-label="Page actions" hidden={fixed} className="flex shrink-0 flex-wrap justify-center border-b border-line p-1">
        <IconButton name="Rotate page" icon={RotateCw} className="lg:size-8" disabled={added} onClick={onTurn} />
        <IconButton name="Move page up" icon={ArrowUp} className="lg:size-8" disabled={added || at < 1} onClick={() => onMove(at, at - 1)} />
        <IconButton name="Move page down" icon={ArrowDown} className="lg:size-8" disabled={added || at === sheets.length - 1} onClick={() => onMove(at, at + 1)} />
        <IconButton name="Add blank page" icon={FilePlus} className="lg:size-8" onClick={onAdd} />
        <IconButton name="Delete page" icon={Trash2} className="lg:size-8" disabled={added || sheets.length === 1} onClick={onDelete} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {children}
        <SortableArea ids={sheets.map(({ id }) => id)} layout="grid" onMove={onMove}>
          <ol ref={list} aria-label="Pages" className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-1">
            {sheets.map((sheet, index) => (
              <Thumb key={sheet.id} sheet={sheet} place={index + 1} current={sheet.id === current} reader={reader} items={itemsOn(sheet)} layers={layersOn(sheet)} fixed={fixed || !!sheet.added} onGo={onGo} />
            ))}
          </ol>
        </SortableArea>
      </div>
    </>
  );
}

const WIDE = 104;
type ThumbProps = { sheet: Sheet; place: number; current: boolean; reader: Editing; items: Item[]; layers: Layer[]; fixed?: boolean; onGo: (id: number) => void };

const Thumb = memo(
  function Thumb({ sheet, place, current, reader, items, layers, fixed, onGo }: ThumbProps) {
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
              {near && layers.length > 0 && <Picture reader={reader} sheet={sheet} layers={layers} zoom={zoom} width={width} />}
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
  (a, b) => a.sheet === b.sheet && a.place === b.place && a.current === b.current && keyOf(a.layers) === keyOf(b.layers) && a.onGo === b.onGo && a.items.length === b.items.length && a.items.every((item, i) => item === b.items[i]),
);
