import type { Bookmark } from "./bookmarks";
import { ticks, type FieldItem } from "./form";
import type { PageRef } from "./pages";
import { FAMILIES, layOut } from "./type";

/** Everything on a page is measured in points from its top left corner, as it looked when the thing was placed. */
export type Box = { x: number; y: number; w: number; h: number };
export type Point = [x: number, y: number];

/** One letter of a font in the PDF. `x`, `width` and `drop` count in letter heights. */
export type Letter = { /** For the screen. */ char: string; /** For the file. */ code: number; x: number; width: number; /** How far it sits below the baseline, as some shapes of Bangla do. */ drop?: number; space: boolean };
/** A letter in a line, and the part of its text that it stands for. */
export type Placed = Letter & { from: number; to: number };
/** Words that were already on the page, and all that's needed to write them again in their own font. */
export type Line = {
  /** The commands that write them, counted in the page's contents. */
  shows: number[];
  text: string;
  letters: Placed[];
  x: number;
  /** The baseline. */
  y: number;
  size: number;
  /** Width of the letters compared to normal. */
  stretch: number;
  slant: number;
  /** An outline that makes the letters bold. */
  thick: number;
  width: number;
  /** Width of a space, in letter heights. */
  space: number;
  color: string;
  /** The font's name on the screen, and in the page's own list. */
  font: string;
  name: string;
  /** Bytes for each letter. */
  bytes: number;
  /** Letters of this font seen anywhere in the file. */
  known: ReadonlyMap<string, Letter>;
  /** The nearest of our fonts. */
  family: Family;
  bold: boolean;
  italic: boolean;
};

export type Family = "sans" | "calibri" | "serif" | "mono";
export type Mark = "highlight" | "underline" | "strikeout";
export type Shape = "rectangle" | "ellipse" | "line" | "arrow";

export type Base = { id: number; /** The sheet it's on. */ sheet: number; /** How far the sheet was turned when this was placed. */ turn: number; /** A comment for other readers. */ note?: string; /** What's under it will be deleted. */ cover?: true };
export type TextItem = Base & {
  kind: "text"; x: number; y: number;
  /** Missing until the visitor sets one: the box is then as wide as its words. */
  width?: number;
  text: string; size: number; color: string; family: Family | "own"; bold: boolean; italic: boolean; align: "left" | "center" | "right";
  line?: Line;
};
export type ImageItem = Base & Box & { kind: "image"; file: File; url: string };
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
export type Kind = Item["kind"];

/** A page of the new file. Pages of the PDF appear at most once. */
export type Sheet = PageRef & { id: number; turn: number; /** Of the page before it's turned here. */ size: [number, number] };
export type Draft = { sheets: Sheet[]; items: Item[]; /** Commands that write text, taken out of each page of the PDF: their number, and how far each moves the next. */ removed: Record<number, [show: number, gap: number][]>; bookmarks?: Bookmark[] };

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
  ...base, kind: "text", line, text: line.text, x: line.x, y: line.y - FAMILIES[line.family].baseline * line.size,
  size: line.size, color: line.color, family: "own", bold: line.bold, italic: line.italic, align: "left",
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
