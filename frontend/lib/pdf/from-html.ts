import { PDFDocument, PDFName, type PDFImage, type PDFPage } from "@cantoo/pdf-lib";
import type { Bookmark } from "@/lib/bookmarks";
import type { LinkItem } from "@/lib/editor";
import { readPage, type Mark, type Reading } from "@/lib/page-reader";
import { savePdf, type WorkOptions } from "./document";
import { n, rgb } from "./edit";
import { PdfError } from "./error";
import { PAGE_SIZES } from "./from-images";
import { saveNavigation } from "./navigation";
import { frame } from "./page-text";
import { nameFor } from "./stamp";
import { openTypesetter } from "./typeset";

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
/** Decides where pages end, so that no row of text or picture is cut in two. */
export function cutPages({ height, whole, breaks, heads }: Pick<Reading, "height" | "whole" | "breaks" | "heads">, room: number): Sheet[] {
  const parts = whole.filter(({ top, bottom }) => bottom > top && bottom - top < room).sort((a, b) => a.top - b.top);
  const forced = breaks.filter((at) => at > 0 && at < height - 1).sort((a, b) => a - b);
  const sheets: Sheet[] = [];
  /** The lowest place above `end` that cuts nothing. */
  const above = (end: number, from: number, some: typeof parts) => {
    for (let at = end; at > from; ) {
      const cut = some.filter(({ top, bottom }) => top < at - 0.5 && bottom > at + 0.5);
      if (!cut.length) return at;
      at = Math.min(...cut.map(({ top }) => top));
    }
    return from;
  };
  let from = 0;
  while (from < height - 0.5) {
    const head = heads.find(({ top, bottom, end }) => bottom <= from + 0.5 && end > from + 0.5 && bottom - top < room / 3);
    const space = room - (head ? head.bottom - head.top : 0);
    const stop = forced.find((at) => at > from + 0.5);
    let to = from + space;
    if (stop && stop <= to) to = stop;
    else if (to < height) {
      const near = parts.filter(({ top, bottom }) => bottom > from && top < to + 1);
      const best = above(to, from, near);
      const firm = above(to, from, near.filter(({ soft }) => !soft));
      to = best > from + space * 0.65 ? best : firm > from + space * 0.05 ? firm : to;
    }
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
  const type = await openTypesetter(doc);
  const images = new Map<string, Promise<PDFImage>>();
  const faded = new Map<string, ReturnType<typeof doc.context.register>>();
  let pictured = false;

  for (const [i, { from, to, head }] of sheets.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: i, steps: sheets.length, label: `Writing page ${i + 1} of ${sheets.length}` });
    await new Promise((resolve) => setTimeout(resolve)); // lets the page show that, and lets someone cancel
    const page = doc.addPage([width, height]);
    let commands = reading.background ? `${rgb(reading.background).join(" ")} rg 0 0 ${n(width)} ${n(height)} re f\n` : "";
    const down = head ? head.bottom - head.top : 0;
    const part = async (from: number, to: number, down: number) => {
      const middle = ({ y, h }: Mark) => y + h / 2;
      const here = reading.marks.filter((mark) => (mark.kind === "text" ? middle(mark) >= from && middle(mark) < to : mark.y < to - 0.2 && mark.y + mark.h > from + 0.2));
      const x = (at: number) => margin + at * scale;
      const y = (at: number) => height - margin - (at - from + down) * scale;
      const box = ({ x: left, y: top, w, h }: { x: number; y: number; w: number; h: number }) => [x(left), y(top + h), w * scale, h * scale] as const;
      for (const mark of here) {
        const over = mark.kind !== "text" && (mark.y < from - 0.2 || mark.y + mark.h > to + 0.2); // goes on on another page
        const edges = [...(mark.clip ? [box(mark.clip)] : []), ...(over ? [box({ x: -margin / scale, y: from, w: width / scale, h: to - from })] : [])];
        const drawn = await draw(page, mark, box, x, y);
        commands += edges.length ? `q ${edges.map((edge) => `${edge.map(n).join(" ")} re W n`).join(" ")}\n${drawn}Q\n` : drawn;
      }
    };
    if (head) await part(head.top, head.bottom, 0);
    await part(from, to, down);
    page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(commands)));
  }

  async function draw(page: PDFPage, mark: Mark, box: (mark: Mark) => readonly [number, number, number, number], x: (at: number) => number, y: (at: number) => number) {
    const see = mark.alpha < 0.99 ? mark.alpha.toFixed(2) : undefined;
    if (see && !faded.has(see)) faded.set(see, doc.context.register(doc.context.obj({ Type: "ExtGState", ca: Number(see), CA: Number(see) })));
    const through = (drawn: string) => (see ? `q ${nameFor(page, "ExtGState", faded.get(see)!)} gs ${drawn}Q\n` : drawn);
    const [left, low, w, h] = box(mark);
    if (mark.kind === "picture") {
      if (!images.has(mark.key)) images.set(mark.key, embed(doc, mark.src, mark.source, Math.max(w, h)));
      return through(`q ${[w, 0, 0, h, left, low].map(n).join(" ")} cm ${nameFor(page, "XObject", (await images.get(mark.key)!).ref)} Do Q\n`);
    }
    const color = rgb(mark.color).join(" ");
    const round = mark.kind !== "text" ? mark.round * scale : 0;
    const shape = round > 0.3 ? frame(left, low, w, h, round) : `${[left, low, w, h].map(n).join(" ")} re`;
    if (mark.kind === "box") return through(`${color} rg ${shape} f\n`);
    if (mark.kind === "stroke") return through(`${color} RG ${n(mark.thick * scale)} w ${mark.dash ? `[${n(mark.dash * scale)}] 0 d ` : ""}${shape} S${mark.dash ? " [] 0 d" : ""}\n`);
    const drawn = await type.write(mark.text, { ...mark.style, color: mark.color }, mark.size * scale, x(mark.x), y(mark.base), (kind, ref) => nameFor(page, kind, ref), mark.spacing * scale);
    pictured ||= / Do Q$/m.test(drawn);
    return through(`${color} rg\n${drawn}`);
  }

  await type.finish();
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
  return { blob: linked.blob, pages, /** Some letters aren't in our fonts, so they were drawn as pictures. */ pictured, missing: reading.missing };
}

/** Puts a picture in the PDF. A photo goes in as it is, anything else as the browser shows it. */
async function embed(doc: PDFDocument, src: string, source: Mark & { kind: "picture" } extends { source: infer S } ? S : never, most: number) {
  const [, kind, data] = /^data:image\/(png|jpe?g)[^,]*;base64,(.*)$/i.exec(src) ?? [];
  if (kind) {
    try {
      const bytes = Uint8Array.from(atob(decodeURIComponent(data)), (letter) => letter.charCodeAt(0));
      if (/png/i.test(kind)) return await doc.embedPng(bytes);
      if (!new TextDecoder("latin1").decode(bytes.subarray(0, 200)).includes("Exif")) return await doc.embedJpg(bytes); // that note can say how to turn it
    } catch {
      // It isn't what it says. The browser could open it, so its drawing is used.
    }
  }
  const image = source as HTMLImageElement;
  const grow = Math.min(3 * (most / 0.75) / Math.max(image.naturalWidth, image.naturalHeight), src.startsWith("data:image/svg") ? Infinity : 1, 4000 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(image.naturalWidth * grow)), height: Math.max(1, Math.round(image.naturalHeight * grow)) });
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data: dots } = context.getImageData(0, 0, canvas.width, canvas.height);
  let clear = /svg|gif/.test(src.slice(0, 20));
  for (let i = 3; i < dots.length && !clear; i += 4) clear = dots[i] < 255;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, clear ? "image/png" : "image/jpeg", 0.9));
  if (!blob) throw new Error("The picture couldn't be made.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return clear ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}
