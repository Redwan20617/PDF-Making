import { PDFOperator, type PDFDocument, type PDFOperatorNames, type PDFPage } from "@cantoo/pdf-lib";
import type { TextItem } from "@/lib/editor";
import { layOut, loadFonts } from "@/lib/type";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { n, rgb, writeText } from "./edit";
import { drawOver, MARGIN, middleOf, viewOf, type Place } from "./stamp";
import { openTypesetter } from "./typeset";

type Writer = Awaited<ReturnType<typeof openTypesetter>>;
const textItem = (look: Pick<TextItem, "text" | "size" | "color"> & Partial<TextItem>): TextItem => ({ kind: "text", id: 0, sheet: 0, turn: 0, x: 0, y: 0, family: "sans", bold: false, italic: false, align: "left", ...look });

/** Draws something on each of these pages, then puts the letters it used in the file. */
async function onPages(file: File, pages: number[], look: (page: PDFPage, index: number, type: Writer, doc: PDFDocument) => Promise<string>, { signal, onProgress }: WorkOptions) {
  const doc = await openPdf(file);
  const type = await openTypesetter(doc);
  for (const [order, index] of pages.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: order, steps: pages.length, label: `Writing on page ${order + 1} of ${pages.length}` });
    const page = doc.getPage(index);
    const marks = await look(page, index, type, doc);
    if (marks) drawOver(page, () => [PDFOperator.of(marks.trimEnd() as PDFOperatorNames)]);
  }
  await type.finish();
  return savePdf(doc, signal);
}

export type Slots = [left: string, center: string, right: string];
export type HeaderOptions = {
  /** Counted from 0. */
  pages: number[];
  textOn: (page: number) => { header: Slots; footer: Slots };
  size: number;
  color: string;
  /** Points between the text and the edges of the page. */
  gap: number;
};

/** Writes at the top and bottom of pages. Long text goes on in a new row, away from the edge. */
export const addHeaderFooter = (file: File, { pages, textOn, size, color, gap }: HeaderOptions, options: WorkOptions = {}) =>
  onPages(file, pages, async (page, index, type) => {
    const { width, height } = viewOf(page);
    const { header, footer } = textOn(index);
    let marks = "";
    for (const slots of [header, footer]) {
      const parts = slots.filter(Boolean).length === 1 ? 1 : slots[1] ? 3 : 2;
      const room = Math.max(size * 2, (width - gap * 2 - (parts - 1) * size) / parts);
      for (const [i, text] of slots.entries()) {
        if (!text) continue;
        const align = (["left", "center", "right"] as const)[i];
        const item = textItem({ text, size, color, align, width: room, x: [gap, (width - room) / 2, width - gap - room][i], y: gap });
        await loadFonts(item);
        if (slots === footer) item.y = height - gap - layOut(item, width).h;
        marks += await writeText(page, item, width, height, type);
      }
    }
    return marks;
  }, options);

export type StampOptions = {
  /** Counted from 0. */
  pages: number[];
  text: string;
  /** A smaller second row, such as a name or a date. */
  below: string;
  color: string;
  /** Letter height in points. A stamp too wide for a page gets smaller. */
  size: number;
  /** Degrees, counterclockwise. */
  angle: number;
  /** A corner or side, or where its middle goes, in parts of the page's width and height from the top left. */
  place: Place | [x: number, y: number];
};

/** Puts words in a frame on pages, like a rubber stamp. */
export const addStamp = (file: File, { pages, text, below, color, size, angle, place }: StampOptions, options: WorkOptions = {}) =>
  onPages(file, pages, async (page, _, type) => {
    const { width, height } = viewOf(page);
    const rows = [textItem({ text, size, color, bold: true }), ...(below ? [textItem({ text: below, size: size * 0.45, color })] : [])];
    let [wide, high] = [0, size * 0.25];
    for (const item of rows) {
      await loadFonts(item);
      const { w, h } = layOut(item, Infinity);
      [item.x, item.y] = [-w / 2, high];
      wide = Math.max(wide, w + size);
      high += h;
    }
    high += size * (below ? 0.35 : 0.25);

    const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
    const [across, up] = [wide * Math.abs(cos) + high * Math.abs(sin), wide * Math.abs(sin) + high * Math.abs(cos)];
    const scale = Math.min(1, Math.max(0.1, Math.min((width - MARGIN * 2) / across, (height - MARGIN * 2) / up)));
    const [w, h] = [across * scale, up * scale];
    const within = (value: number, half: number, all: number) => Math.max(half, Math.min(all - half, value));
    const [x, y] = typeof place === "string" ? middleOf(place, width, height, w, h) : [within(place[0] * width, w / 2, width), within((1 - place[1]) * height, h / 2, height)];

    // From here on, 0,0 is the middle of the top of the stamp.
    const [a, b] = [cos * scale, sin * scale];
    let marks = `${[a, b, -b, a, x - (b * high) / 2, y + (a * high) / 2].map(n).join(" ")} cm ${rgb(color).join(" ")} RG ${n(size * 0.09)} w ${frame(-wide / 2, -high, wide, high, size * 0.3)} S\n`;
    for (const item of rows) marks += await writeText(page, item, Infinity, 0, type);
    return marks;
  }, options);

/** A box with round corners. */
export function frame(x: number, y: number, w: number, h: number, r: number) {
  const k = r * 0.4477; // makes a curve look like part of a circle
  const at = (...points: number[]) => points.map(n).join(" ");
  const [right, top] = [x + w, y + h];
  return `${at(x + r, y)} m ${at(right - r, y)} l ${at(right - k, y, right, y + k, right, y + r)} c ${at(right, top - r)} l ${at(right, top - k, right - k, top, right - r, top)} c ${at(x + r, top)} l ${at(x + k, top, x, top - k, x, top - r)} c ${at(x, y + r)} l ${at(x, y + k, x + k, y, x + r, y)} c h`;
}
