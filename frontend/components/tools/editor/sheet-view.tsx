"use client";
import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { backTo, boundsOf, fromLine, handlesOf, inverse, isOwn, moved, movedOn, placeOf, resized, seenBox, turned, type Box, type Handle, type ImageItem, type InkItem, type Item, type Line, type MarkItem, type NoteItem, type Point, type ShapeItem, type Sheet, type TextItem } from "@/lib/editor";
import { FIELDS, ticks, type FieldItem, type NewField } from "@/lib/form";
import { readable } from "@/lib/links";
import { keyOf, type Editing, type PageParts } from "@/lib/pdf/editing";
import { boxesOf, type Cell } from "@/lib/pdf/read-page";
import { downBy } from "@/lib/flow";
import { cellsNow, placing, plain, type Changes, type Layer } from "@/lib/spread";
import { cssFamily, cursorAt, layOut, nearestTo, retyped, ROW, styleOf } from "@/lib/type";
import type { Found } from "./find-bar";
import { ItemView } from "./item-view";

export type Tool = "select" | "edit" | "text" | "shape" | "draw" | "mark" | "note" | "field" | "link";
/** How new things look. */
export type Looks = {
  text: Pick<TextItem, "size" | "color" | "family" | "bold" | "italic" | "align">;
  shape: Pick<ShapeItem, "shape" | "color" | "fill" | "thick" | "cover">;
  draw: Pick<InkItem, "color" | "thick">;
  mark: Pick<MarkItem, "mark" | "color" | "cover">;
  note: Pick<NoteItem, "color">;
  field?: NewField;
};
export type Actions = {
  nextId: () => number;
  select: (item?: Item) => void;
  /** Selects these. With `more`, next to what's selected on that page, or no longer if it was. `shows` is there for something of the PDF. */
  gather: (found: { item: Item; shows?: [show: number, gap: number][] }[], more: boolean) => void;
  /** Selects something that joins the document only when the visitor changes it: an empty text, or words or a picture of the PDF. */
  hold: (item: TextItem | ImageItem, typing: boolean, shows?: [show: number, gap: number][]) => void;
  add: (item: Item, then?: "select" | "comment") => void;
  change: (item: Item | Item[], key?: string) => void;
  /** Opens a text for typing, or the comment of anything else. */
  open: (item: Item) => void;
  stopTyping: () => void;
};
type Hit = Found & { current: boolean };

type Props = {
  sheet: Sheet;
  place: number;
  items: Item[];
  /** What it shows of the PDF, if that's not just its own page. */
  layers?: Layer[];
  reader: Editing;
  zoom: number;
  tool: Tool;
  looks: Looks;
  selected?: Item;
  /** Two or more selected things. */
  group?: Item[];
  /** Every tap adds to what's selected. Without it, only one thing can be selected at a time. */
  several?: boolean;
  typing: boolean;
  /** Whether it's typed here. A text can be on several pages. */
  writes?: boolean;
  /** Where the text was clicked that's being typed. */
  opened?: RefObject<Point | undefined>;
  hits: Hit[];
  /** Goes up when a font has loaded, because text then has to be placed again. */
  fonts: number;
  on: Actions;
};

export function describe(item: Item) {
  const short = (text: string) => (text.length > 40 ? `${text.slice(0, 40)}…` : text);
  if (item.kind === "text") return `Text: ${short(item.text)}`;
  if (item.cover) return item.kind === "mark" && item.text ? `Covered: ${short(item.text)}` : "Covered area";
  if (item.kind === "mark") return `${{ highlight: "Highlight", underline: "Underline", strikeout: "Strikeout" }[item.mark]}${item.text && `: ${short(item.text)}`}`;
  if (item.kind === "note") return `Note${item.note ? `: ${short(item.note)}` : ""}`;
  if (item.kind === "shape") return { rectangle: "Rectangle", ellipse: "Ellipse", line: "Line", arrow: "Arrow" }[item.shape];
  if (item.kind === "field") return `${FIELDS[item.type].name}: ${item.name}${item.type === "radio" && item.choice ? `, ${item.choice}` : ""}`;
  if (item.kind === "link") return !item.goal ? "Link that does something else" : `Link to ${"url" in item.goal ? short(readable(item.goal.url)) : `page ${item.goal.page + 1}`}`;
  return item.kind === "image" ? "Picture" : "Drawing";
}

/** The letter at a point. While dragging, also the nearest one on the same line. */
function letterAt(cells: Cell[], [x, y]: Point, near: boolean) {
  let [best, distance] = [-1, Infinity];
  cells.forEach(({ box, piece }, i) => {
    if (piece === undefined || y < box.y || y > box.y + box.h) return;
    const away = Math.max(box.x - x, x - box.x - box.w, 0);
    if (away < distance) [best, distance] = [i, away];
  });
  return distance <= (near ? Infinity : 2) ? best : -1;
}

/** Whole words, because a finger can't point at a letter. */
function wordsBetween(cells: Cell[], a: number, b: number) {
  let [first, last] = [Math.min(a, b), Math.max(a, b)];
  const ends = (i: number) => !cells[i] || !cells[i].text.trim();
  while (!ends(first - 1)) first--;
  while (!ends(last + 1)) last++;
  return cells.slice(first, last + 1);
}

/** Whether a page is on the screen, or nearly. */
export function useNear(box: RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: box.current!.closest("[data-scroller]"), rootMargin: "50% 0px" });
    watcher.observe(box.current!);
    return () => watcher.disconnect();
  }, [box]);
  return near;
}

/** Where a paragraph is that isn't changed, or the part of it that's on this page. */
function partOf({ look, rows, shows, x, y, width }: Line, { share, ...changes }: Changes): Box | undefined {
  const place = placing({ share, ...changes });
  let top = y;
  const tops = rows.flatMap(({ step }, i) => {
    top += i ? step : 0;
    // Rows of a page that's divided can be on different ones.
    const by = place("shows", share?.body.bands.find((band) => top > band.y && top < band.y + band.h)?.shows[0] ?? shows[0]);
    return by === undefined ? [] : [top + by - look.size];
  });
  return tops.length ? { x: x - 1, y: tops[0], w: width + 2, h: tops.at(-1)! - tops[0] + look.size * 1.25 } : undefined;
}

type Gesture = { pointer: number; start: Point; from: [x: number, y: number]; moving: boolean; item?: Item; handle?: Handle; shows?: [number, number][]; letter?: number; /** Whose letters those are. */ layer?: Layer; /** Moves all of these. */ group?: Item[]; /** Selects what's in a box. */ boxes?: true };

/** One page: its picture, everything placed on it, and what the pointer does there. */
function PlainSheetView({ sheet, place, items, layers = plain(sheet), reader, zoom, tool, looks, selected, group, several, typing, writes, opened, hits, fonts, on }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture>(undefined);
  const justDragged = useRef(false);
  const wasSelected = useRef(false);
  const near = useNear(box) || !!writes;
  const [live, setLive] = useState<Item>();
  const [lives, setLives] = useState<Item[]>(); // the same, for a group
  const [net, setNet] = useState<Box>(); // around what's going to be selected
  const [texts, setTexts] = useState<ReadonlyMap<number, PageParts>>(new Map());
  const [width, height] = turned(sheet.size, sheet.turn);
  const pages = layers.map(({ page }) => page).join();
  const drags = tool === "shape" || tool === "field" || tool === "link"; // sets the size of something new
  const frees = drags || tool === "draw" || tool === "mark"; // draws right away, even with a finger

  const wantsText = near && pages !== "" && (tool === "edit" || tool === "mark" || hits.length > 0);
  const isRead = layers.every(({ page }) => texts.has(page));
  useEffect(() => {
    if (!wantsText) return;
    let current = true;
    const nothing: PageParts = { cells: [], lines: [], gaps: [], shows: [], hidden: [], pictured: 0, rules: [], pictures: [], looks: [], own: [], below: () => undefined };
    void Promise.all(pages.split(",").map(async (page) => [Number(page), await reader.read(Number(page)).catch(() => nothing)] as const)).then((all) => current && setTexts(new Map(all)));
    return () => void (current = false);
  }, [reader, pages, wantsText]);

  // Measured in the page as it was when something was placed, so that turning a page turns everything on it.
  const pointAt = (event: { clientX: number; clientY: number }, item: { turn: number; sheet?: number } = sheet): Point => {
    const area = svg.current!.getBoundingClientRect();
    return backTo({ turn: item.turn, sheet: item.sheet }, sheet, [((event.clientX - area.left) / area.width) * width, ((event.clientY - area.top) / area.height) * height]);
  };
  const base = () => ({ id: on.nextId(), sheet: sheet.id, turn: sheet.turn });
  const edge = (item: Item) => placeOf(item, sheet).width;

  const parts = tool === "edit" ? layers.flatMap((layer) => (texts.has(layer.page) ? [{ ...layer, text: texts.get(layer.page)! }] : [])) : [];
  const lines = parts.flatMap(({ sheet, changes, text }) => text.lines.flatMap((line) => {
    const [first] = line.shows;
    const box = changes.removed?.some(([show]) => show === first) || (selected?.kind === "text" && selected.sheet === sheet && selected.line?.shows[0] === first) ? undefined : partOf(line, changes);
    return box ? [{ line, box, sheet, text, changes }] : [];
  }));
  const look = lookOf(layers);
  const [drawn, setDrawn] = useState(look); // which pictures the page shows, and where
  const untouched = parts.flatMap(({ sheet, changes, text }, at) => text.own.flatMap(({ n, box }): ImageItem[] => {
    const by = changes.pictures?.some((one) => one.n === n) || [selected, ...(group ?? [])].some((one) => isOwn(one) && one.sheet === sheet && one.was.n === n) ? undefined : placing(changes)("pictures", n);
    return by === undefined ? [] : [{ id: -1 - n - at * 1e5, sheet, turn: 0, kind: "image", ...box, y: box.y + by, was: { n, box } }];
  }));
  // Pictures of the PDF are below everything that was added. Of those, small ones are on top, or a large one would keep people from choosing them.
  const all = [...[...untouched, ...items.filter(isOwn)].sort((a, b) => b.w * b.h - a.w * a.h), ...items.filter((item) => !isOwn(item))];

  /** How a picture of the PDF looks on the page now. That's what moves with the pointer, and stays there until the page has been drawn again. */
  function snapshot(item: ImageItem) {
    const { x, y, w, h } = item;
    const page = box.current!.querySelector("canvas");
    if (!page) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(page.width / width, 1000 / Math.max(w, h));
    [canvas.width, canvas.height] = [Math.ceil(w * scale), Math.ceil(h * scale)];
    const context = canvas.getContext("2d")!;
    context.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    context.transform(...inverse(placeOf(item, sheet).matrix));
    context.drawImage(page, 0, 0, width, height);
    return canvas.toDataURL("image/webp");
  }
  const openLine = ({ line, sheet, text, changes: { pushes = [] } }: (typeof lines)[number]) => {
    const down = downBy(pushes, "shows", line.shows[0]);
    return { item: { ...moved(fromLine(line, { ...base(), sheet, turn: 0 }), 0, down), went: down ? [down] : undefined, flow: text.below(line) }, shows: line.shows.map((show): [number, number] => [show, text.gaps[show]]) };
  };
  const openPicture = (item: ImageItem) => ({ item: { ...item, id: on.nextId() }, shows: [] });
  const targetOf = (target: EventTarget): { item?: Item; handle?: Handle; shows?: [number, number][] } => {
    const find = (name: string) => (target as Element).closest(`[data-${name}]`)?.getAttribute(`data-${name}`);
    const line = find("line");
    const handle = find("handle") as Handle | undefined;
    const item = handle ? selected : all.find(({ id }) => String(id) === find("item"));
    if (isOwn(item)) {
      const seen = { ...item, url: drawn === look ? snapshot(item) : item.url };
      return item.id < 0 ? openPicture(seen) : { item: seen, handle };
    }
    if (line === undefined || line === null) return { item, handle };
    return openLine(lines[Number(line)]);
  };

  const stop = () => {
    setLive(undefined);
    setLives(undefined);
    setNet(undefined);
  };
  const adds = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => several || (several === false && (event.shiftKey || event.ctrlKey || event.metaKey));

  function onPointerDown(event: PointerEvent) {
    if (!event.isPrimary) {
      gesture.current = undefined; // a second finger means zooming
      return stop();
    }
    if (event.button) return;
    justDragged.current = false;
    const start = { pointer: event.pointerId, from: [event.clientX, event.clientY] as [number, number], moving: false };
    if (drags || tool === "draw") {
      const point = pointAt(event);
      const spot = { ...base(), x: point[0], y: point[1], w: 0, h: 0 };
      const item: Item = tool === "draw" ? { ...base(), kind: "ink", points: [point], ...looks.draw } : tool === "field" ? { ...spot, ...looks.field! } : tool === "link" ? { ...spot, kind: "link" } : { ...spot, kind: "shape", ...looks.shape };
      gesture.current = { ...start, start: point, item };
      if (tool === "draw") setLive(item);
    } else if (tool === "mark") {
      gesture.current = { ...start, start: pointAt(event, { turn: 0 }), item: { ...base(), turn: 0, kind: "mark", boxes: [], text: "", ...looks.mark } };
    } else {
      const { item, handle, shows } = targetOf(event.target);
      wasSelected.current = !!item && item.id === selected?.id;
      const together = group?.some(({ id }) => id === item?.id);
      const finger = event.pointerType === "touch";
      const fills = isOwn(item) && item.w * item.h > width * height * 0.8; // a picture behind everything, which nobody means to move when they miss a word
      if (together) gesture.current = { ...start, start: pointAt(event), group };
      // A finger scrolls the page unless it starts on something that's already selected.
      else if (item && item.kind !== "mark" && (wasSelected.current || (!finger && !fills && !adds(event)))) gesture.current = { ...start, start: pointAt(event, item), item, handle, shows };
      else if (finger ? several : several !== undefined && (!item || fills)) gesture.current = { ...start, start: pointAt(event), boxes: true };
      return;
    }
    event.preventDefault();
    svg.current!.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent) {
    const now = gesture.current;
    if (!now || event.pointerId !== now.pointer) return;
    if (!now.moving && Math.hypot(event.clientX - now.from[0], event.clientY - now.from[1]) < 3) return;
    const { item } = now;
    if (!now.moving) {
      now.moving = true;
      svg.current!.setPointerCapture(event.pointerId);
      if (now.group) now.group = now.group.filter(({ kind }) => kind !== "mark").map((one) => (isOwn(one) && drawn === look ? { ...one, url: snapshot(one) } : one)); // marks belong to their words
      else if (now.shows) on.hold(item as TextItem | ImageItem, false, now.shows);
      else if (item && !frees) on.select(item);
    }
    const [x, y] = pointAt(event, item);
    const [dx, dy] = [x - now.start[0], y - now.start[1]];
    if (now.group) return setLives(now.group.map((one) => movedOn(one, sheet, dx, dy)));
    if (now.boxes) return setNet({ x: Math.min(x, now.start[0]), y: Math.min(y, now.start[1]), w: Math.abs(dx), h: Math.abs(dy) });
    if (!item) return;
    if (item.kind === "ink" && tool === "draw") {
      const points = (event.nativeEvent.getCoalescedEvents?.() ?? []).map((part) => pointAt(part, item));
      for (const point of points.length ? points : [[x, y] as Point]) {
        const last = item.points.at(-1)!;
        if (Math.hypot(point[0] - last[0], point[1] - last[1]) * zoom > 1.5) item.points.push(point);
      }
      setLive({ ...item, points: [...item.points] });
    } else if (item.kind === "mark") {
      if (!isRead) return; // its words are still being read
      const cellsOf = ({ page, changes }: Layer) => cellsNow(texts.get(page)!.cells, texts.get(page)!.shows, changes);
      const at = ([x, y]: Point, { sheet: one }: Layer): Point => [x, y + (sheet.lifts?.[one] ?? 0)];
      now.letter ??= letterAt(cellsOf((now.layer = layers.find((layer) => letterAt(cellsOf(layer), at(now.start, layer), false) >= 0) ?? layers[0])), at(now.start, now.layer), false);
      if (now.letter >= 0) {
        const cells = cellsOf(now.layer!);
        const to = letterAt(cells, at([x, y], now.layer!), true);
        if (to < 0) return;
        const words = wordsBetween(cells, now.letter, to);
        // They belong to the page that the words were on, and go along with them.
        setLive({ ...item, sheet: now.layer!.sheet, mark: words.some((cell) => cell.turned) ? "highlight" : item.mark, boxes: boxesOf(words), text: words.map((cell) => cell.text).join("").trim() });
      } else setLive({ ...item, mark: "highlight", boxes: [{ x: Math.min(x, now.start[0]), y: Math.min(y, now.start[1]), w: Math.abs(dx), h: Math.abs(dy) }] });
    } else if (tool === "shape" && item.kind === "shape") {
      const straight = item.shape === "line" || item.shape === "arrow";
      const [w, h] = !event.shiftKey ? [dx, dy] : straight ? (Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]) : [dx, Math.sign(dy || 1) * Math.abs(dx)];
      setLive({ ...item, w, h });
    } else if (tool === "field" && item.kind === "field") {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      setLive({ ...item, w: ticks(item.type) ? Math.sign(dx || 1) * side : dx, h: ticks(item.type) ? Math.sign(dy || 1) * side : dy });
    } else if (tool === "link" && item.kind === "link") setLive({ ...item, w: dx, h: dy });
    else setLive(now.handle ? resized(item, now.handle, dx, dy, edge(item)) : moved(item, dx, dy));
  }

  function onPointerUp(event: PointerEvent) {
    const now = gesture.current;
    if (!now || event.pointerId !== now.pointer) return;
    gesture.current = undefined;
    stop();
    justDragged.current = now.moving || drags; // the click that follows would let go of what was just placed
    if (event.type === "pointercancel") return;
    if (now.group) return void (lives && on.change(lives));
    if (now.boxes) {
      if (!net) return;
      const inside = ({ x, y, w, h }: Box) => x >= net.x && y >= net.y && x + w <= net.x + net.w && y + h <= net.y + net.h;
      const found = [...all.filter(reachable).map((one) => (one.id < 0 ? openPicture(one as ImageItem) : { item: one })), ...lines.map(openLine)].filter(({ item }) => inside(seenBox(item, sheet)));
      // Only things that belong to the same page can be lined up or moved together.
      const count = (one: number) => found.filter(({ item }) => item.sheet === one).length;
      const home = Math.max(...found.map(({ item }) => count(item.sheet)));
      return on.gather(found.filter(({ item }) => count(item.sheet) === home), adds(event));
    }
    const { item, start: [x, y] } = now;
    if (tool === "draw" && live) on.add(live);
    else if (tool === "mark") {
      if (live?.kind === "mark" && live.boxes.some(({ w, h }) => w > 2 && h > 2)) on.add(live);
    } else if (tool === "shape" && item?.kind === "shape") {
      const drawn = live?.kind === "shape" && Math.hypot(live.w, live.h) > 4 ? live : undefined;
      const straight = item.shape === "line" || item.shape === "arrow";
      const whole = drawn ?? { ...item, x: x - 60, y: straight ? y : y - 40, w: 120, h: straight ? 0 : 80 }; // a tap
      on.add(straight ? whole : { ...whole, ...boundsOf(whole, 0) }, "select");
    } else if (tool === "field" && item?.kind === "field") {
      const drawn = live?.kind === "field" && Math.min(Math.abs(live.w), Math.abs(live.h)) > 4 ? { ...live, ...boundsOf(live, 0) } : undefined;
      on.add(drawn ?? field(item, x, y), "select");
    } else if (tool === "link" && item?.kind === "link") {
      const drawn = live?.kind === "link" && Math.min(Math.abs(live.w), Math.abs(live.h)) > 4 ? { ...live, ...boundsOf(live, 0) } : undefined;
      on.add(drawn ?? inside(item, [120, 18], x - 60, y - 9), "comment");
    } else if (now.moving && live) on.change(live);
  }

  function onClick(event: MouseEvent) {
    if (justDragged.current) return void (justDragged.current = false);
    if (tool === "text") {
      const [x, y] = pointAt(event);
      return addText(x, y - (looks.text.size * ROW) / 2);
    }
    if (tool === "note") {
      const [x, y] = pointAt(event);
      return on.add({ ...base(), kind: "note", x: x - 10, y: y - 10, ...looks.note }, "comment");
    }
    if (tool !== "select" && tool !== "edit") return;
    const { item, shows } = targetOf(event.target);
    if (opened) opened.current = event.detail && item ? pointAt(event, item) : undefined; // not with the keyboard
    if (item && adds(event)) return on.gather([{ item, shows }], true);
    if (shows) on.hold(item as TextItem | ImageItem, item!.kind === "text", shows);
    else if (item && (wasSelected.current || (tool === "edit" && item.kind === "text"))) on.open(item);
    else on.select(item);
  }

  /** Something of this size, moved a bit if it would stick out of the page. */
  const inside = <T extends Item>(item: T, [w, h]: [number, number], x: number, y: number): T => ({ ...item, w, h, x: Math.max(0, Math.min(width - w, x)), y: Math.max(0, Math.min(height - h, y)) });
  /** A field of the usual size at a point. */
  function field(item: FieldItem, x: number, y: number) {
    const { size } = FIELDS[item.type];
    return inside(item, size, ticks(item.type) ? x - size[0] / 2 : x, y - size[1] / 2);
  }
  const addText = (x: number, y: number) => on.hold({ ...base(), kind: "text", x, y, text: "", ...looks.text }, true);

  /** Everything can be placed without a mouse: it starts in the middle of the page. */
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.target !== event.currentTarget) return;
    event.preventDefault();
    const [x, y] = [width / 2, height / 2];
    if (tool === "text") addText(x - 60, y);
    else if (tool === "note") on.add({ ...base(), kind: "note", x, y, ...looks.note }, "comment");
    else if (tool === "field") on.add(field({ ...base(), x: 0, y: 0, w: 0, h: 0, ...looks.field! }, x - 60, y), "select");
    else if (tool === "link") on.add({ ...base(), kind: "link", x: x - 60, y: y - 9, w: 120, h: 18 }, "comment");
    else if (tool === "shape") on.add({ ...base(), kind: "shape", x: x - 60, y: y - 40, w: 120, h: looks.shape.shape === "line" || looks.shape.shape === "arrow" ? 0 : 80, ...looks.shape }, "select");
  }

  const moving = (item: Item) => (live?.id === item.id ? live : lives?.find(({ id }) => id === item.id));
  const reachable = (item: Item) => tool === "select" || (tool === "edit" && (item.kind === "text" || item.kind === "image"));
  const shown = selected && live?.id === selected.id ? live : selected;
  return (
    <div ref={box} data-sheet={sheet.id} className={`relative mx-auto bg-white shadow-raised ${writes ? "z-10" : ""}`} style={{ width: width * zoom, height: height * zoom }}> {/* what's typed can go on over the next page */}
      {near && layers.length > 0 && <Picture {...{ reader, sheet, layers, zoom, width }} onDrawn={setDrawn} />}
      {near && (
        <svg
          ref={svg}
          viewBox={`0 0 ${width} ${height}`}
          tabIndex={0}
          role="group"
          aria-label={`Page ${place}`}
          aria-busy={wantsText && !isRead}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClick={onClick}
          onKeyDown={onKeyDown}
          className={`absolute inset-0 size-full overflow-hidden select-none focus:not-focus-visible:outline-none ${{ select: "", edit: "", text: "cursor-text", shape: "cursor-crosshair", draw: "cursor-crosshair", mark: "cursor-text", note: "cursor-copy", field: "cursor-crosshair", link: "cursor-crosshair" }[tool]} aria-busy:cursor-progress`}
          style={{ touchAction: frees || several ? "none" : "pan-x pan-y" }}
        >
          {hits.map((hit, i) => (
            <g key={i} transform={`matrix(${placeOf(hit, sheet).matrix})`} className={hit.current ? "fill-accent-600/45" : "fill-accent-600/20"} data-hit>
              {hit.boxes.map((part, n) => (
                <rect key={n} x={part.x} y={part.y} width={part.w} height={part.h} />
              ))}
            </g>
          ))}
          {all.map((item) => (
            <g
              key={item.id}
              data-item={item.id}
              tabIndex={tool === "select" || item.id < 0 ? 0 : undefined}
              role="button"
              aria-label={item.id < 0 ? `Change: ${describe(item)}` : describe(item)}
              onKeyDown={item.id < 0 || several ? pressed : undefined}
              aria-pressed={item.id === selected?.id || !!group?.includes(item)}
              onFocus={(event) => event.target.matches(":focus-visible") && tool === "select" && !several && item.id !== selected?.id && !group?.includes(item) && on.select(item)} // with the keyboard: a click selects by itself
              className={`outline-none ${!reachable(item) ? "pointer-events-none" : tool === "edit" && item.kind === "text" ? "cursor-text" : "cursor-move"}`}
              style={{ touchAction: item.id === selected?.id || group?.includes(item) ? "none" : undefined }}
            >
              {reachable(item) && <Reach item={item} sheet={sheet} zoom={zoom} />}
              {(!isOwn(item) || moving(item) || drawn !== look) && <ItemView item={moving(item) ?? item} sheet={sheet} fonts={fonts} clear={isOwn(item) ? !!moving(item) : item.cover && item.id === selected?.id} />}
            </g>
          ))}
          {live && !items.some(({ id }) => id === live.id) && <ItemView item={live} sheet={sheet} clear={live.cover} />}
          {lines.length > 0 && (
            <g>
              {lines.map(({ line, box, sheet: home }, i) => (
                <rect
                  key={`${home} ${line.shows[0]}`}
                  data-line={i}
                  role="button"
                  tabIndex={0}
                  aria-label={`Change: ${line.text}`}
                  onKeyDown={pressed}
                  transform={`matrix(${placeOf({ turn: 0, sheet: home }, sheet).matrix})`}
                  x={box.x}
                  y={box.y}
                  width={box.w}
                  height={box.h}
                  vectorEffect="non-scaling-stroke"
                  className="cursor-text fill-brand-600/5 stroke-brand-600/35 hover:fill-brand-600/15 hover:stroke-brand-600"
                />
              ))}
            </g>
          )}
          {group?.map((item) => <Frame key={item.id} item={moving(item) ?? item} sheet={sheet} zoom={zoom} plain />)}
          {net && <rect x={net.x} y={net.y} width={net.w} height={net.h} vectorEffect="non-scaling-stroke" className="fill-brand-600/10 stroke-brand-600" data-net />}
          {shown && !typing && (tool === "select" || tool === "edit") && <Frame item={shown} sheet={sheet} zoom={zoom} />}
        </svg>
      )}
      {writes && opened && selected?.kind === "text" && <TextField key={selected.id} item={selected} sheet={sheet} zoom={zoom} pointAt={pointAt} opened={opened} on={on} />}
    </div>
  );
}

const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((one, i) => one === b[i]);
/** Drawn again only when something on this very page changes, because a document can have hundreds. */
export const SheetView = memo(PlainSheetView, (before, now) =>
  (Object.keys(now) as (keyof Props)[]).every((key) => (key === "items" || key === "hits" || key === "group" ? same(before[key] ?? [], now[key] ?? []) : key === "layers" ? keyOf(before.layers ?? []) === keyOf(now.layers ?? []) : before[key] === now[key])),
);

/** Makes Enter do what a click does, on something of the PDF and when several things are being selected. */
function pressed(event: KeyboardEvent) {
  if (event.key !== "Enter") return;
  event.preventDefault(); // or the text that opens gets a new line
  event.stopPropagation(); // or it would also open what's selected already
  event.currentTarget.dispatchEvent(new window.MouseEvent("click", { bubbles: true, shiftKey: event.shiftKey }));
}

type PictureProps = { reader: Editing; sheet: Sheet; layers?: Layer[]; zoom: number; width: number; /** Tells which pictures it shows now. */ onDrawn?: (look: string) => void };
/** Which pictures of the PDF a page shows, and where. */
const lookOf = (layers: Layer[]) => keyOf(layers.map(({ changes: { pictures }, ...layer }) => ({ ...layer, changes: { pictures } })));
/** The page itself. The old picture stays, stretched, until the new one is ready. */
export function Picture({ reader, sheet, layers = plain(sheet), zoom, width, onDrawn }: PictureProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [look, key] = [lookOf(layers), keyOf(layers)];
  const shown = useRef({ zoom, look });
  const { id, turn } = sheet;
  useEffect(() => {
    let current = true;
    // While someone is zooming, or moves a picture with the keyboard, wait for them to stop.
    const wait = shown.current.zoom !== zoom ? 150 : shown.current.look !== look ? 80 : 0;
    const timer = setTimeout(() => {
      reader.draw(sheet, width * zoom * Math.min(devicePixelRatio, 3), layers).then(
        (canvas) => {
          if (!current) return;
          canvas.className = "size-full";
          canvas.setAttribute("aria-hidden", "true");
          holder.current?.replaceChildren(canvas);
          shown.current = { zoom, look };
          onDrawn?.(look);
        },
        () => undefined, // an empty page is still a place to work
      );
    }, wait);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // `key` stands for `layers`, `id` and `turn` for `sheet`.
  }, [reader, id, key, turn, zoom, width]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={holder} className="absolute inset-0" />;
}

/** An unseen area that makes thin things easy to hit. Around a picture of the PDF, it's an outline until it's opened. */
function Reach({ item, sheet, zoom }: { item: Item; sheet: Sheet; zoom: number }) {
  const { matrix, width } = placeOf(item, sheet);
  const { x, y, w, h } = boundsOf(item, width);
  const more = Math.max(0, (24 / zoom - Math.min(w, h)) / 2);
  const hollow = item.kind === "shape" && !item.fill && Math.min(w, h) * zoom > 48;
  if (item.id < 0) return <rect transform={`matrix(${matrix})`} x={x} y={y} width={w} height={h} vectorEffect="non-scaling-stroke" className="fill-transparent stroke-brand-600/35 hover:stroke-brand-600" />;
  return <rect transform={`matrix(${matrix})`} x={x - more} y={y - more} width={w + more * 2} height={h + more * 2} fill="none" stroke="transparent" strokeWidth={hollow ? 16 / zoom : 0} pointerEvents={hollow ? "stroke" : "all"} />;
}

const CURSORS: Record<Handle, string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", start: "move", end: "move" };

/** The outline and handles of what's selected. They keep their size on the screen at any zoom. */
function Frame({ item, sheet, zoom, plain }: { item: Item; sheet: Sheet; zoom: number; /** Without handles. */ plain?: boolean }) {
  const { matrix, width } = placeOf(item, sheet);
  const tight = boundsOf(item, width);
  const box = item.kind === "field" && ticks(item.type);
  const [wide, high] = [tight.w * zoom, tight.h * zoom];
  // So that the handles don't cover the words, or all of a small box.
  const [gap, over] = item.kind === "text" ? [5 / zoom, 0] : box ? [Math.max(0, 40 - wide) / 2 / zoom, Math.max(0, 40 - high) / 2 / zoom] : [0, 0];
  const [x, y, w, h] = [tight.x - gap, tight.y - over, tight.w + gap * 2, tight.h + over * 2];
  // A low field has no room for all of them.
  const handles = (plain ? [] : handlesOf(item)).filter((handle) => (item.kind !== "field" && item.kind !== "link") || box || (handle.length === 2 ? wide > 60 && high > 40 : handle === "n" || handle === "s" ? wide > 60 : high > 60 || (high <= 40 && wide > 20)));
  const straight = item.kind === "shape" && (item.shape === "line" || item.shape === "arrow");
  const placeOfHandle = (handle: Handle): Point =>
    item.kind === "shape" && (handle === "start" || handle === "end")
      ? handle === "start" ? [item.x, item.y] : [item.x + item.w, item.y + item.h]
      : [x + (handle.includes("w") ? 0 : handle.includes("e") ? w : w / 2), y + (handle.includes("n") ? 0 : handle.includes("s") ? h : h / 2)];
  return (
    <g transform={`matrix(${matrix})`} data-item={item.id}>
      {!straight && <rect x={x} y={y} width={w} height={h} fill="transparent" pointerEvents={isOwn(item) ? "none" : undefined} className="cursor-move stroke-brand-600" strokeWidth={1.5 / zoom} style={{ touchAction: "none" }} />} {/* words over a picture of the PDF can still be chosen */}
      {handles.map((handle) => {
        const [cx, cy] = placeOfHandle(handle);
        return (
          <g key={handle} data-handle={handle} style={{ cursor: CURSORS[handle], touchAction: "none" }}>
            <circle cx={cx} cy={cy} r={16 / zoom} fill="transparent" />
            <circle cx={cx} cy={cy} r={5.5 / zoom} className="fill-white stroke-brand-600" strokeWidth={1.5 / zoom} />
          </g>
        );
      })}
    </g>
  );
}

type FieldProps = { item: TextItem; sheet: Sheet; zoom: number; /** Where something on the screen is on the page. */ pointAt: (event: { clientX: number; clientY: number }, item: TextItem) => Point; opened: RefObject<Point | undefined>; on: Actions };

/**
 * Where words are typed. The field itself can't be seen, because it can't use the PDF's own font or its rows: the page shows the words, and the cursor is drawn here.
 * It still takes everything that's typed or pasted, on any keyboard, and tells screen readers about it.
 */
function TextField({ item, sheet, zoom, pointAt, opened, on }: FieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const pointer = useRef("");
  const column = useRef<number>(undefined); // where the cursor wants to be while it goes up or down
  const { matrix, width } = placeOf(item, sheet);
  const layout = layOut(item, width);
  const { w, h, similar, rows } = layout;
  const { family, bold, italic } = styleOf(item);
  const { size, leading = ROW } = item;
  const grow = Math.max(1, 16 / similar); // phones zoom in on fields with letters smaller than 16 pixels
  const [range, setRange] = useState({ from: item.text.length, to: item.text.length, back: false });
  const at = Math.min(item.text.length, range.back ? range.from : range.to);

  const read = () => {
    const { selectionStart: from, selectionEnd: to, selectionDirection } = field.current!;
    setRange((now) => (now.from === from && now.to === to && now.back === (selectionDirection === "backward") ? now : { from, to, back: selectionDirection === "backward" }));
  };
  const choose = (from: number, to = from) => {
    field.current!.setSelectionRange(Math.min(from, to), Math.max(from, to), to < from ? "backward" : "forward");
    read();
  };
  /** The end of the chosen part that stays when it gets longer or shorter. */
  const fixed = () => (field.current!.selectionDirection === "backward" ? field.current!.selectionEnd : field.current!.selectionStart);
  const under = (event: { clientX: number; clientY: number }) => {
    const [x, y] = pointAt(event, item);
    return nearestTo(item, layout, x - item.x, y - item.y);
  };

  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    const [x, y] = opened.current ?? [];
    choose(x === undefined ? item.text.length : nearestTo(item, layout, x - item.x, y! - item.y));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => field.current?.focus({ preventScroll: true }), [item.family]); // the list of fonts took it
  useEffect(() => void cursor.current?.scrollIntoView({ block: "nearest", inline: "nearest" }), [at, item.text]);

  function onKeyDown(event: KeyboardEvent) {
    const up = event.key === "ArrowUp";
    if (event.ctrlKey || event.metaKey || event.altKey || !/^(Arrow(Up|Down)|Home|End)$/.test(event.key)) return void (column.current = undefined);
    event.preventDefault();
    const now = cursorAt(item, layout, at);
    const next = up ? now.row - 1 : now.row + 1;
    let to = nearestTo(item, layout, event.key === "Home" ? -1e6 : 1e6, 0, now.row);
    if (up || event.key === "ArrowDown") {
      column.current ??= now.x;
      to = next < 0 ? 0 : next === rows.length ? item.text.length : nearestTo(item, layout, column.current, 0, next);
    }
    choose(event.shiftKey ? fixed() : to, to);
  }
  function onMouseDown(event: MouseEvent) {
    if (pointer.current === "touch" || event.button) return;
    event.preventDefault(); // the field would put the cursor where its own letters are
    column.current = undefined;
    const to = under(event);
    if (event.detail === 1) return choose(event.shiftKey ? fixed() : to, to);
    const word = [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(item.text)].findLast(({ index }) => index <= to);
    choose(event.detail === 2 && word ? word.index : 0, event.detail === 2 && word ? word.index + word.segment.length : item.text.length);
  }

  const place = cursorAt(item, layout, at);
  const top = (row: number) => rows[row].y - size * 0.95;
  return (
    <div className="pointer-events-none absolute top-0 left-0 size-0" style={{ transform: `scale(${zoom}) matrix(${matrix})`, transformOrigin: "0 0" }}>
      <div className="absolute" style={{ left: item.x, top: item.y }}>
        {range.to > range.from &&
          rows.map(({ from, to, x, runs }, row) => {
            const [first, last] = [Math.max(from, range.from), Math.min(to, range.to)];
            if (first >= last && !(from === to && range.from <= from && range.to > from)) return null; // an empty row between others is chosen too
            const left = cursorAt(item, layout, first).x;
            const right = last < to ? cursorAt(item, layout, last).x : runs.reduce((most, run) => Math.max(most, run.x + run.width), x);
            return <span key={row} className="absolute bg-brand-600/25" style={{ left, top: top(row), width: Math.max(size * 0.2, right - left), height: size * 1.25 }} />;
          })}
        <span ref={cursor} key={`${at} ${item.text.length}`} className="absolute animate-[blink_1.1s_step-end_infinite] bg-ink" style={{ left: place.x - 0.6 / zoom, top: top(place.row), width: 1.5 / zoom, height: size * 1.25 }} />
      </div>
      <textarea
        ref={field}
        aria-label="Text"
        value={item.text}
        onChange={(event) => {
          on.change(retyped(item, event.target.value), `text ${item.id}`);
          read();
        }}
        onSelect={read}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          pointer.current = event.pointerType;
          if (event.pointerType !== "touch") event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (event.buttons === 1 && event.currentTarget.hasPointerCapture(event.pointerId) && event.pointerType !== "touch" && Math.hypot(event.movementX, event.movementY)) choose(fixed(), under(event));
        }}
        onMouseDown={onMouseDown}
        onClick={(event) => pointer.current === "touch" && range.from === range.to && choose(under(event))}
        onBlur={(event) => {
          const away = event.relatedTarget?.closest("[data-looks]") || document.activeElement === event.target; // to the toolbar, or to another window
          if (!away) on.stopTyping();
        }}
        spellCheck={false}
        autoCapitalize="off"
        className="pointer-events-auto absolute resize-none overflow-hidden bg-transparent p-0 whitespace-pre-wrap text-transparent caret-transparent outline-2 outline-offset-2 outline-brand-600 forced-color-adjust-none selection:bg-transparent"
        style={{
          left: item.x, top: item.y, width: (item.width ?? w + similar * 0.7) * grow, height: h * grow, transform: `scale(${1 / grow})`, transformOrigin: "0 0",
          fontSize: similar * grow, lineHeight: `${leading * size * grow}px`, fontFamily: cssFamily(family), fontWeight: bold ? 700 : 400, fontStyle: italic ? "italic" : "normal", textAlign: item.align, overflowWrap: "anywhere",
        }}
      />
    </div>
  );
}
