import type { CSSProperties } from "react";
import type { Bookmark } from "./bookmarks";
import type { Flow } from "./flow";
import { ticks, type FieldItem } from "./form";
import type { PageRef } from "./pages";
import { FAMILIES, layOut } from "./type";

/** Everything on a page is measured in points from its top left corner, as it looked when the thing was placed. */
export type Box = { x: number; y: number; w: number; h: number };
export type Point = [x: number, y: number];

/** One letter of a font in the PDF. `width` counts in letter heights. */
export type Letter = { /** For the screen. */ char: string; /** For the file. */ code: number; width: number; space: boolean };
/** A font of the PDF, and how its letters look somewhere on a page. */
export type Look = {
  font: string;
  /** How the screen shows the font. */
  css: Pick<CSSProperties, "fontFamily" | "fontWeight" | "fontStyle">;
  /** Its name in the page's own list. */
  name: string;
  /** Bytes for each letter. */
  bytes: number;
  /** Letters of this font seen anywhere in the file. */
  known: ReadonlyMap<string, Letter>;
  size: number;
  /** Width of the letters compared to normal. */
  stretch: number;
  slant: number;
  /** An outline that makes the letters bold. */
  thick: number;
  color: string;
  /** The nearest of our fonts. */
  family: Family;
  bold: boolean;
  italic: boolean;
};
/** A letter in its place, and the part of the text that it stands for. `ours` is a word that the PDF's own font can't write. */
export type Placed = Letter & { /** In points, as `width` is here. */ x: number; /** How far it sits below the baseline, as some shapes of Bangla do. */ drop: number; from: number; to: number; look: Look; ours?: true };
/** A row of the text as it was: its letters, how far it starts from the left, and how far its baseline is below the one before. */
export type Row = { from: number; to: number; x: number; step: number; /** How wide it can be, if that's less than the whole text, such as beside a picture. */ room?: number; /** Its words were changed, so it may end elsewhere now. */ changed?: true };
/** Words that were already on the page, and all that's needed to write them again in their own fonts. */
export type Line = {
  /** The commands that write them, counted in the page's contents. */
  shows: number[];
  text: string;
  /** In the order of the text, as if it all stood on one long row. */
  letters: Placed[];
  rows: Row[];
  /** Of most of the letters. */
  look: Look;
  x: number;
  /** The first baseline. */
  y: number;
  /** Of the column it fills, when it has several rows. */
  width: number;
  /** Width of a space. */
  space: number;
  /** From one row to the next, in letter heights. */
  leading: number;
  align: Align;
  /** How wide it can get before it runs into something, when it has one row. */
  most?: number;
};

export type Align = "left" | "center" | "right" | "justify";
export type Family = "sans" | "calibri" | "serif" | "mono";
export type Mark = "highlight" | "underline" | "strikeout";
export type Shape = "rectangle" | "ellipse" | "line" | "arrow";

export type Base = { id: number; /** The sheet it's on. */ sheet: number; /** How far the sheet was turned when this was placed. */ turn: number; /** A comment for other readers. */ note?: string; /** What's under it will be deleted. */ cover?: true; /** How far it went along with the text around it, so that it comes back to the same place. A mark goes box by box. */ went?: number[]; /** Someone put it where it doesn't go along with any text: on its own page (0), or this many pages after it. */ later?: number };
export type TextItem = Base & {
  kind: "text"; x: number; y: number;
  /** Missing until the visitor sets one: the box is then as wide as its words. */
  width?: number;
  text: string; size: number; color: string; family: Family | "own"; bold: boolean; italic: boolean; align: Align;
  /** From one row to the next, in letter heights. */
  leading?: number;
  line?: Line;
  /** What's under it on the page, and moves down when it gets longer. */
  flow?: Flow;
  /** It was taken elsewhere, so nothing below it moves. */
  away?: boolean;
  /** Where it goes on when its page is full. */
  over?: Over;
};
/** A page and those after it, as if they stood below each other. */
export type Over = { /** From the top of one page to the top of the next. */ pitch: number; /** Where text starts and ends on each. The last one goes for all that follow. */ pages: [top: number, end: number][] };
/** A new picture, or one of the PDF, which has no file until another one takes its place. */
export type ImageItem = Base & Box & { kind: "image"; file?: File; /** How it looks. For one of the PDF, only until the page has been drawn again. */ url?: string; /** Its number on the page, and where it was. */ was?: { n: number; box: Box } };
/** A line or arrow goes from x,y to x+w,y+h, so its w and h can be negative. */
export type ShapeItem = Base & Box & { kind: "shape"; shape: Shape; color: string; fill?: string; thick: number };
export type InkItem = Base & { kind: "ink"; points: Point[]; color: string; thick: number };
export type MarkItem = Base & { kind: "mark"; mark: Mark; boxes: Box[]; color: string; /** The words under it. */ text: string };
export type NoteItem = Base & { kind: "note"; x: number; y: number; color: string };
/** Where a link or bookmark leads: an address, or a page counted from 0. */
export type Goal = { url: string } | { page: number };
/** `from` is its place in the page's own list. A link of the PDF that does something else, such as opening a file, has no goal. */
export type LinkItem = Base & Box & { kind: "link"; goal?: Goal; from?: number };
export type Item = TextItem | ImageItem | ShapeItem | InkItem | MarkItem | NoteItem | FieldItem | LinkItem;

/** A picture that was already in the PDF. The page itself shows it. */
export const isOwn = (item?: Item): item is ImageItem & { was: NonNullable<ImageItem["was"]> } => item?.kind === "image" && !!item.was;
/** What takes the place of a picture of the PDF: nothing, itself somewhere else, or another one. */
export type PictureChange = { n: number; items: ImageItem[] };
/** What happened to these pictures of a page, which `items` can be on. */
export const picturesIn = (changed: number[] = [], items: Item[]): PictureChange[] => changed.map((n) => ({ n, items: items.filter(isOwn).filter(({ was }) => was.n === n) }));

/** A page of the new file. Pages of the PDF appear at most once. */
export type Sheet = PageRef & {
  id: number; turn: number;
  /** Of the page before it's turned here. */
  size: [number, number];
  /** The sheets before it that go on here, and how much higher their things are on this one. Only while they're shown. */
  lifts?: Record<number, number>;
  /** It was added because this sheet is full. */
  added?: number;
};
/** Between two pages on the screen, in points. */
export const GAP = 12;
const liftOf = (item: { sheet?: number }, { lifts }: Sheet) => lifts?.[item.sheet!] ?? 0;
export type Draft = { sheets: Sheet[]; items: Item[]; /** Commands that write text, taken out of each page of the PDF: their number, and how far each moves the next. */ removed: Record<number, [show: number, gap: number][]>; /** The PDF's pictures that were changed or deleted, by their number on each page. Items say where they are now. */ pictures?: Record<number, number[]>; bookmarks?: Bookmark[] };

/** A speech bubble with two lines of writing, 20 points wide and high. */
export const NOTE_SHAPE: Point[] = [[0, 0], [20, 0], [20, 15], [10, 15], [5, 20], [5, 15], [0, 15]];
export const NOTE_LINES: [Point, Point][] = [[[4, 5], [16, 5]], [[4, 10], [12, 10]]];

/** Where the line of an underline or strikeout goes in the box of a run of letters. */
export function markLine(mark: Mark, { x, y, w, h }: Box): { thick: number; ends: [Point, Point] } {
  const at = y + h * (mark === "underline" ? 0.895 : 0.544);
  return { thick: Math.max(0.7, h * 0.06), ends: [[x, at], [x + w, at]] };
}

/** Marks and notes are always saved as comments, which other readers can remove. When annotating, everything is. */
export const isComment = (item: Item, annotating: boolean) => annotating || item.kind === "mark" || item.kind === "note";

/** The size of a page after turning it. */
export const turned = ([w, h]: [number, number], turn: number): [number, number] => (turn % 180 ? [h, w] : [w, h]);

export type Matrix = [number, number, number, number, number, number];
/** Moves things placed on a page of w by h to where they are once the page has been turned clockwise. */
export function turning(turn: number, w: number, h: number): Matrix {
  const by = ((turn % 360) + 360) % 360;
  return by === 90 ? [0, 1, -1, 0, h, 0] : by === 180 ? [-1, 0, 0, -1, w, h] : by === 270 ? [0, -1, 1, 0, 0, w] : [1, 0, 0, 1, 0, 0];
}
export const apply = ([a, b, c, d, e, f]: Matrix, [x, y]: Point): Point => [a * x + c * y + e, b * x + d * y + f];
/** Does what the second one says, then the first. */
export const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];

export const inverse = ([a, b, c, d, e, f]: Matrix): Matrix => {
  const size = a * d - b * c;
  return [d / size, -b / size, -c / size, a / size, (c * f - d * e) / size, (b * e - a * f) / size];
};

export const isStraight = (item: Item) => item.kind === "shape" && (item.shape === "line" || item.shape === "arrow");

export function around(boxes: Box[]): Box {
  const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))];
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y };
}

export function moved<T extends Item>(item: T, dx: number, dy: number): T {
  if (item.kind === "ink") return { ...item, points: item.points.map(([x, y]) => [x + dx, y + dy]) };
  if (item.kind === "mark") return { ...item, boxes: item.boxes.map((box) => ({ ...box, x: box.x + dx, y: box.y + dy })) };
  return { ...item, x: item.x + dx, y: item.y + dy };
}

/** Moves an item as it's seen on its page, which can have been turned since. */
export function movedOn<T extends Item>(item: T, sheet: Sheet, dx: number, dy: number): T {
  const [a, b, c, d] = turning(item.turn - sheet.turn, 0, 0);
  return moved(item, ...apply([a, b, c, d, 0, 0], [dx, dy]));
}

/** The transform that puts an item where it belongs on the page as it's turned now. That can be a page after its own. */
export function placeOf(item: { turn: number; sheet?: number }, sheet: Sheet) {
  const [width, height] = turned(sheet.size, item.turn);
  const lift = liftOf(item, sheet);
  const matrix = lift ? times(turning(sheet.turn, ...sheet.size), times([1, 0, 0, 1, 0, -lift], turning(-item.turn, width, height))) : turning(sheet.turn - item.turn, width, height);
  return { matrix, width, height };
}
/** From a point on the page as it's seen now to where it was when an item was placed. */
export function backTo(item: { turn: number; sheet?: number }, sheet: Sheet, point: Point): Point {
  const [w, h] = turned(sheet.size, sheet.turn);
  const [x, y] = apply(turning(-sheet.turn, w, h), point);
  return apply(turning(item.turn, ...sheet.size), [x, y + liftOf(item, sheet)]);
}

/** The box around an item, as its page is seen now. */
export function seenBox(item: Item, sheet: Sheet): Box {
  const { matrix, width } = placeOf(item, sheet);
  const { x, y, w, h } = boundsOf(item, width);
  return around(([[x, y], [x + w, y + h]] as Point[]).map((point) => apply(matrix, point)).map(([x, y]) => ({ x, y, w: 0, h: 0 })));
}

export type Side = "left" | "center" | "right" | "top" | "middle" | "bottom";
/** Lines things up along one side of the box around all of them, or its middle. */
export function aligned(items: Item[], sheet: Sheet, side: Side) {
  const boxes = items.map((item) => seenBox(item, sheet));
  const all = around(boxes);
  const share = { left: 0, center: 0.5, right: 1, top: 0, middle: 0.5, bottom: 1 }[side];
  const across = side === "left" || side === "center" || side === "right";
  return items.map((item, i) => movedOn(item, sheet, across ? all.x - boxes[i].x + (all.w - boxes[i].w) * share : 0, across ? 0 : all.y - boxes[i].y + (all.h - boxes[i].h) * share));
}

/** The box around an item. `edge` is the width of the page, which limits text without a width of its own. */
export function boundsOf(item: Item, edge: number): Box {
  if (item.kind === "text") {
    const { w, h } = layOut(item, edge);
    return { x: item.x, y: item.y, w, h };
  }
  if (item.kind === "ink") return around(item.points.map(([x, y]) => ({ x, y, w: 0, h: 0 })));
  if (item.kind === "mark") return around(item.boxes);
  if (item.kind === "note") return { x: item.x, y: item.y, w: 20, h: 20 };
  return around([{ x: item.x, y: item.y, w: 0, h: 0 }, { x: item.x + item.w, y: item.y + item.h, w: 0, h: 0 }]);
}

/** Where an item can be pulled: compass directions, or the two ends of a line. */
export type Handle = "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw" | "start" | "end";
export function handlesOf(item: Item): Handle[] {
  if (item.kind === "text") return ["e", "se"];
  if (item.kind === "image" || item.kind === "ink") return ["nw", "ne", "sw", "se"];
  if (item.kind === "field" && ticks(item.type)) return ["se"];
  if (item.kind === "field" || item.kind === "link") return ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  if (item.kind === "shape") return isStraight(item) ? ["start", "end"] : ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  return [];
}

export function resized(item: Item, handle: Handle, dx: number, dy: number, edge: number): Item {
  const LEAST = 4;
  const { x, y, w, h } = boundsOf(item, edge);
  if (item.kind === "text") {
    if (handle === "e") return { ...item, width: Math.max(item.size, w + dx) };
    const size = Math.min(400, Math.max(LEAST, Math.round(item.size * Math.max((w + dx) / w, (h + dy) / h) * 2) / 2));
    return { ...item, size, width: item.width && (item.width * size) / item.size };
  }
  if (item.kind === "shape" && handle === "start") return { ...item, x: item.x + dx, y: item.y + dy, w: item.w - dx, h: item.h - dy };
  if (item.kind === "shape" && handle === "end") return { ...item, w: item.w + dx, h: item.h + dy };
  const [left, top] = [handle.includes("w"), handle.includes("n")];
  let wide = Math.max(LEAST, w + (left ? -dx : handle.includes("e") ? dx : 0));
  let high = Math.max(LEAST, h + (top ? -dy : handle.includes("s") ? dy : 0));
  if (item.kind === "image" || (item.kind === "field" && ticks(item.type))) [wide, high] = wide / w > high / h ? [wide, (wide * h) / w] : [(high * w) / h, high]; // keeps its proportions
  const box = { x: left ? x + w - wide : x, y: top ? y + h - high : y, w: wide, h: high };
  if (item.kind === "ink") return { ...item, points: item.points.map(([a, b]) => [box.x + ((a - x) / (w || 1)) * wide, box.y + ((b - y) / (h || 1)) * high]) };
  return { ...item, ...box } as Item;
}

/** Text that takes the place of words on the page, looking just like them. */
export const fromLine = (line: Line, base: Base): TextItem => ({
  ...base, kind: "text", line, text: line.text, x: line.x, y: line.y - FAMILIES[line.look.family].baseline * line.look.size, width: line.rows.length > 1 ? line.width : undefined,
  size: line.look.size, color: line.look.color, family: "own", bold: line.look.bold, italic: line.look.italic, align: line.align, leading: line.leading,
});

/** A smooth line through the points of a drawing: a start, then curves of two control points and an end. */
export function smooth(points: Point[]) {
  const middle = ([a, b]: Point, [c, d]: Point): Point => [(a + c) / 2, (b + d) / 2];
  const between = ([a, b]: Point, [c, d]: Point): Point => [a + ((c - a) * 2) / 3, b + ((d - b) * 2) / 3];
  const curves: [Point, Point, Point][] = [];
  let from = points[0];
  for (let i = 1; i < points.length; i++) {
    const to = i === points.length - 1 ? points[i] : middle(points[i], points[i + 1]);
    curves.push([between(from, points[i]), between(to, points[i]), to]);
    from = to;
  }
  return { start: points[0], curves };
}

/** The two short strokes of an arrow's head. */
export function arrowHead({ x, y, w, h, thick }: Box & { thick: number }): [Point, Point, Point] {
  const angle = Math.atan2(h, w);
  const length = Math.min(8 + thick * 2.5, Math.hypot(w, h));
  const side = (by: number): Point => [x + w - length * Math.cos(angle + by), y + h - length * Math.sin(angle + by)];
  return [side(0.45), [x + w, y + h], side(-0.45)];
}
