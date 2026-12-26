import { around, type Box } from "./editor";
import type { Cell } from "./pdf/read-page";

export type Words = { text: string; box: Box };

/** Puts letters together that stand side by side. */
export function wordsIn(cells: Cell[]): Words[] {
  const found: Words[] = [];
  let open = false; // the next letter may join the last words
  let space = false;
  const dot = (i: number) => cells[i]?.text === "." || cells[i]?.text === "·";
  cells.forEach(({ text, box, piece, turned }, i) => {
    if (piece === undefined || !text.trim()) return void (space = true);
    // Blanks and boxes that are written with letters.
    if (turned || /^[_…‗\u25a0-\u25ff\u2610-\u2612\u274f-\u2752\ue000-\uf8ff]+$/.test(text) || (dot(i) && (dot(i - 1) || dot(i + 1)))) return void (open = false);
    const last = found.at(-1);
    const level = last && Math.min(last.box.y + last.box.h, box.y + box.h) - Math.max(last.box.y, box.y) > Math.min(last.box.h, box.h) * 0.5;
    const gap = last ? box.x - last.box.x - last.box.w : 0;
    if (last && open && level && gap < box.h && gap > -box.h) {
      last.text += (space ? " " : "") + text;
      last.box = around([last.box, box]);
    } else found.push({ text, box });
    [open, space] = [true, false];
  });
  return found.filter(({ text }) => /[\p{L}\p{N}]/u.test(text));
}

const clean = (text: string) => text.replace(/\s+/g, " ").replace(/^[\s*•▪-]+|[\s:：*।,;(-]+$/gu, "").replace(/^\(?[\d০-৯]{1,2}[.)।]\s*(?=\D)/, "").slice(0, 80);

export type Taken = Box & { /** A box or circle to tick. */ ticks: boolean };

/** The words that tell what to fill in at a place: for a box to tick those after it, otherwise those before or above it. `others` are the page's other places. */
export function labelFor(box: Box, words: Words[], ticks: boolean, others: Taken[] = []): string | undefined {
  let [best, least] = [undefined as string | undefined, Infinity];
  for (const { text, box: at } of words) {
    const middle = at.y + at.h / 2;
    const level = (one: Box) => middle > one.y - 2 && middle < one.y + one.h + 2;
    const [before, after, above] = [box.x - at.x - at.w, at.x - box.x - box.w, box.y - at.y - at.h];
    const over = at.x < box.x + box.w * 0.6 && at.x + at.w > box.x - 4;
    const inside = !ticks && level(box) && over && at.x >= box.x - 4;
    const cost =
      inside ? 0
      : ticks && level(box) && after > -3 && after < 40 ? after
      : level(box) && before > -4 && before < (box.h > 40 ? 60 : 260) ? before * 0.35 + (ticks ? 60 : 0)
      : over && above > -4 && above < 26 ? Math.max(0, above) * 2 + (ticks ? 90 : 15)
      : Infinity;
    if (cost >= least || !clean(text)) continue;
    // Words after another box to tick belong to that one, and so do words with another field in between.
    const elsewhere = others.some((one) => {
      if (!level(one) || (one.x === box.x && one.y === box.y)) return false;
      const gap = at.x - one.x - one.w;
      return (one.ticks && gap > -3 && gap < 25) || (before > 0 && one.x > at.x + at.w / 2 && one.x + one.w < box.x + 1);
    });
    if (!elsewhere) [best, least] = [clean(text), cost];
  }
  return best;
}

/** A field's own name made readable: "first_name[0]" becomes "first name". */
export const tidyName = (name: string) => name.split(".").at(-1)!.replace(/\[\d+\]$/, "").replace(/([\p{Ll}])(\p{Lu})/gu, "$1 $2").replace(/[_-]+/g, " ").trim() || name;
