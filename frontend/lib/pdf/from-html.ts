import { PDFDocument } from "@cantoo/pdf-lib";
import type { Bookmark } from "@/lib/bookmarks";
import type { LinkItem } from "@/lib/editor";
import { readPage, type Reading } from "@/lib/page-reader";
import { savePdf, type WorkOptions } from "./document";
import { n, rgb } from "./edit";
import { PdfError } from "./error";
import { PAGE_SIZES } from "./from-images";
import { saveNavigation } from "./navigation";
import { openPainter } from "./paint";

export type HtmlOptions = {
  /** Used when the page has no title. */
  name: string;
  paper: "a4" | "letter";
  wide: boolean;
  /** Points around the contents. */
  margin: number;
};
const POINT = 0.75; // in one CSS pixel

type Sheet = { from: number; to: number; /** Rows of a table that stand at its top again. */ head?: { top: number; bottom: number } };
/** Finds where pages and columns can end, so that no row of text or picture is cut in two. */
export function openCutter({ whole, breaks, heads }: Pick<Reading, "whole" | "breaks" | "heads">) {
  const parts = whole.filter(({ top, bottom }) => bottom > top).sort((a, b) => a.top - b.top);
  const tallest = parts.reduce((most, { top, bottom }) => Math.max(most, bottom - top), 0);
  const forced = [...breaks].sort((a, b) => a - b);
  /** The lowest place above `end` that cuts nothing. */
  const above = (end: number, from: number, some: typeof parts) => {
    for (let at = end; at > from; ) {
      const cut = some.filter(({ top, bottom }) => top < at - 0.1 && bottom > at + 0.1);
      if (!cut.length) return at;
      at = Math.min(...cut.map(({ top }) => top));
    }
    return from;
  };
  /** Which of `parts` could be between two heights. */
  const near = (from: number, to: number) => {
    let [low, high] = [0, parts.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (parts[middle].top < from - tallest) low = middle + 1;
      else high = middle;
    }
    const some: typeof parts = [];
    for (let i = low; i < parts.length && parts[i].top < to; i++) if (parts[i].bottom > from) some.push(parts[i]);
    return some;
  };
  return {
    isBreak: (y: number) => forced.some((at) => Math.abs(at - y) < 0.5),
    /** The rows of a table that stand above `from` again, because the table goes on there. */
    headAt: (from: number, room: number) => heads.find(({ top, bottom, end }) => bottom <= from + 0.5 && end > from + 0.5 && bottom - top < room / 3),
    /** Where to end what starts at `from` and has `space`. `room` is a whole page: what's taller can't stay in one piece. If the page isn't empty, the end can be the start: nothing fits. */
    end(from: number, space: number, height: number, room: number, empty = true) {
      const stop = forced.find((at) => at > from + 0.5 && at < height - 1);
      const to = from + space;
      if (stop && stop <= to) return stop;
      if (to >= height) return to;
      const some = near(from, to + 1).filter(({ top, bottom }) => bottom - top < room);
      const best = above(to, from, some);
      const firm = above(to, from, some.filter(({ soft }) => !soft));
      return best > from + space * 0.65 || (best > from && !empty) ? best : firm > from + space * 0.05 ? firm : empty ? to : from;
    },
  };
}
/** Decides where the pages of a web page end. */
function cutPages(reading: Reading, room: number): Sheet[] {
  const cutter = openCutter(reading);
  const sheets: Sheet[] = [];
  let from = 0;
  while (from < reading.height - 0.5) {
    const head = cutter.headAt(from, room);
    const to = cutter.end(from, room - (head ? head.bottom - head.top : 0), reading.height, room);
    sheets.push({ from, to, head });
    from = to;
  }
  return sheets.length ? sheets : [{ from: 0, to: room }];
}

/** Makes a PDF from a web page. The words are real text, with links and bookmarks. */
export async function htmlToPdf(html: string, { name, paper, wide, margin }: HtmlOptions, work: WorkOptions = {}) {
  const { signal, onProgress } = work;
  onProgress?.({ label: "Opening the page" });
  const [width, height] = wide ? [PAGE_SIZES[paper][1], PAGE_SIZES[paper][0]] : PAGE_SIZES[paper];
  const reading = await readPage(html, Math.floor((width - margin * 2) / POINT), Math.floor((height - margin * 2) / POINT), signal);
  if (!reading.marks.length) throw new PdfError("There's nothing to see in this file. Pages that are built by a program while they load are often stored empty. In your browser, save the page as “Webpage, Single File” and use that file.");

  const scale = (width - margin * 2) / reading.width;
  const room = (height - margin * 2) / scale;
  const sheets = cutPages(reading, room);
  const doc = await PDFDocument.create();
  const painter = await openPainter(doc);

  for (const [i, { from, to, head }] of sheets.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: i, steps: sheets.length, label: `Writing page ${i + 1} of ${sheets.length}` });
    await new Promise((resolve) => setTimeout(resolve)); // lets the page show that, and lets someone cancel
    const page = doc.addPage([width, height]);
    let commands = reading.background ? `${rgb(reading.background).join(" ")} rg 0 0 ${n(width)} ${n(height)} re f\n` : "";
    const down = head ? (head.bottom - head.top) * scale : 0;
    if (head) commands += await painter.part(page, reading.marks, { from: head.top, to: head.bottom, left: margin, top: margin, scale });
    commands += await painter.part(page, reading.marks, { from, to, left: margin, top: margin + down, scale });
    painter.put(page, commands);
  }

  await painter.finish();
  const title = reading.title || name;
  doc.setTitle(title);
  const { blob, pages } = await savePdf(doc, signal);

  /** The page and the place on it where something of the web page went. */
  const placeOf = (at: number) => {
    const i = Math.max(0, sheets.findLastIndex(({ from }) => from <= at + 0.5));
    return { page: i, y: margin + (at - sheets[i].from + (sheets[i].head ? sheets[i].head!.bottom - sheets[i].head!.top : 0)) * scale };
  };
  const links = reading.links.flatMap(({ x, y, w, h, to }, i): LinkItem[] => {
    const target = to.startsWith("#") ? reading.places.get(decodeURIComponent(to.slice(1))) : undefined;
    if (to.startsWith("#") && target === undefined) return [];
    const place = placeOf(y + h / 2);
    return [{ id: i + 1, kind: "link", sheet: place.page + 1, turn: 0, x: margin + x * scale, y: place.y - (h * scale) / 2, w: w * scale, h: h * scale, goal: target === undefined ? { url: to } : { page: placeOf(target).page } }];
  });
  let level = -1;
  const bookmarks = reading.headings.map((one, i): Bookmark => ({ id: i + 1, title: one.title, level: (level = Math.min(one.level, level + 1)), page: placeOf(one.y).page }));
  const linked = links.length || bookmarks.length ? await saveNavigation(new File([blob], `${name}.pdf`), { links, bookmarks }, { signal }) : { blob };
  return { blob: linked.blob, pages, pictured: painter.pictured, missing: reading.missing };
}
