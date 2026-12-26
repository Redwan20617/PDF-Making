import type { Box, Item } from "./editor";
import { find } from "./find";
import type { Cell, PageText } from "./pdf/read-page";

type Spot = { sheet: number; boxes: Box[] };

/** A little larger, because parts of letters stick out of the space that a font sets aside for them. */
export const padded = ({ x, y, w, h }: Box): Box => {
  const by = Math.min(3, Math.max(1, Math.min(w, h) * 0.1));
  return { x: x - by, y: y - by, w: w + by * 2, h: h + by * 2 };
};

/** The black boxes on each sheet. */
export function coversOf(items: Item[]) {
  const covers = new Map<number, Box[]>();
  for (const item of items) if (item.kind === "mark" || item.kind === "shape") covers.set(item.sheet, [...(covers.get(item.sheet) ?? []), ...(item.kind === "mark" ? item.boxes : [item])]);
  return covers;
}

/** Whether something is under the black boxes, or nearly all of it. */
export function isCovered({ sheet, boxes }: Spot, covers: Map<number, Box[]>) {
  const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return boxes.every((box) => covers.get(sheet)?.some((cover) => shared(box, cover) > box.w * box.h * 0.8));
}

const LETTER = /[\p{L}\p{M}\p{N}]/u;
/** Where words that are covered somewhere stand on a page, each as its first and last letter. Not as a part of longer words. */
export function repeatsOn({ cells }: Pick<PageText, "cells">, items: Item[]) {
  const words = new Set(items.flatMap((item) => (item.cover && item.kind === "mark" ? [item.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "")] : [])));
  const inWord = (cell?: Cell) => !!cell && LETTER.test(cell.text);
  return [...words].flatMap((word) => (word.length < 3 ? [] : find(cells, word).filter(([first, last]) => !inWord(cells[first - 1]) && !inWord(cells[last + 1]))));
}
