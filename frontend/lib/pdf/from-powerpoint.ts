import { PDFDocument, type PDFPage } from "@cantoo/pdf-lib";
import type { Bookmark } from "@/lib/bookmarks";
import type { LinkItem } from "@/lib/editor";
import { addressOf } from "@/lib/links";
import { endsOf, type Part } from "@/lib/office-outlines";
import { readPage, type Mark, type Reading } from "@/lib/page-reader";
import { openPowerPoint, type At, type Fill, type Item, type Line, type Tip, type Words } from "@/lib/powerpoint";
import { lit } from "@/lib/word-shapes";
import { savePdf, type WorkOptions } from "./document";
import { n, rgb } from "./edit";
import { fitTabs } from "./from-word";
import { saveNavigation } from "./navigation";
import { openPainter } from "./paint";
import { nameFor } from "./stamp";

const POINT = 0.75; // in one CSS pixel
const EDGE = 60; // free space around each text while the browser lays it out, for letters that stick out
const RIGHT = Math.PI / 180;

/** The commands for a path. */
const path = (d: string) => d.replace(/([MLCZ])([^MLCZ]*)/g, (_, kind, at) => `${at} ${{ M: "m", L: "l", C: "c", Z: "h" }[kind as "M"]}\n`);

/** Makes a PDF from a PowerPoint file (PPTX), with a page for each slide. Shapes stay sharp at any size, and text stays text. */
export async function powerPointToPdf(file: File, name: string, work: WorkOptions = {}) {
  const { signal, onProgress } = work;
  let last = 0;
  const pause = async () => {
    if (performance.now() - last > 40) await new Promise((resolve) => setTimeout(resolve)); // lets the page show the progress, and lets someone cancel
    last = performance.now();
    signal?.throwIfAborted();
  };
  onProgress?.({ label: "Reading the file" });
  await pause();
  const deck = await openPowerPoint(file);
  for (let i = 0; i < deck.count; i++) {
    deck.next();
    await pause();
  }
  const { width, height, slides } = deck;

  onProgress?.({ label: "Laying out the slides" });
  await pause();
  // The browser lays out all texts, one below the other. Then their heights are known.
  const texts = slides.flatMap(({ items }) => items.flatMap(({ words }) => (words ? [words] : [])));
  const reading = texts.length
    ? await readPage(
        `<!doctype html><html><head><style>${deck.css}</style></head><body>${texts.map(({ html, w, over }, i) => `<div id="text:${i}" class="zone" style="width:${n(w + over * 2)}pt;padding:${EDGE}pt ${over}pt">${html}</div>`).join("")}<div id="text:${texts.length}"></div></body></html>`,
        Math.ceil(Math.max(...texts.map(({ w, over }) => w + over * 2)) / POINT) + 1,
        1000,
        signal,
        (page) => fitTabs(page, 72 / POINT),
      )
    : undefined;
  /** What belongs to each text. */
  const laid = new Map(texts.map((words, i) => [words, { from: reading!.places.get(`text:${i}`)!, to: reading!.places.get(`text:${i + 1}`)!, marks: [] as Mark[], links: [] as Reading["links"] }]));
  const zones = [...laid.values()];
  const zoneAt = ({ y, h }: { y: number; h: number }) => {
    let [low, high] = [0, zones.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (zones[middle].from <= y + h / 2) low = middle;
      else high = middle - 1;
    }
    return zones[low];
  };
  for (const mark of reading?.marks ?? []) zoneAt(mark).marks.push(mark);
  for (const one of reading?.links ?? []) zoneAt(one).links.push(one);

  const doc = await PDFDocument.create();
  const { context } = doc;
  const painter = await openPainter(doc);
  const pictures = new Set<string>(); // that the browser can't open
  const links: Omit<LinkItem, "id">[] = [];
  const link = (sheet: number, to: string, at: { x: number; y: number; w: number; h: number }) => {
    const slide = /^#slide:(\d+)$/.exec(to)?.[1];
    const url = slide ? undefined : addressOf(to);
    if (slide || url) links.push({ kind: "link", sheet, turn: 0, ...at, goal: slide ? { page: Number(slide) } : { url: url! } });
  };

  for (const [i, { back, items }] of slides.entries()) {
    onProgress?.({ step: i, steps: slides.length, label: `Writing page ${i + 1} of ${slides.length}` });
    await pause();
    const page = doc.addPage([width, height]);
    const whole: At = { x: width / 2, y: height / 2, w: width, h: height, turn: 0, flip: [false, false] };
    let commands = back ? `q ${matrixOf(whole, height)} cm\n${await paint(page, { d: `M0 0L${width} 0L${width} ${height}L0 ${height}Z` }, back, whole)}Q\n` : "";
    for (const item of items) {
      if (item.fills.length || item.line) commands += await shape(page, item);
      if (item.words) commands += await write(page, i + 1, item.words);
      if (item.to) link(i + 1, item.to, cornersOf(item));
    }
    painter.put(page, commands);
  }
  await painter.finish();
  doc.setTitle(deck.title || slides.find(({ title }) => title)?.title || name);
  const { blob, pages } = await savePdf(doc, signal);
  const bookmarks = slides.flatMap(({ title }, page): Bookmark[] => (title ? [{ id: page + 1, title, level: 0, page }] : []));
  const linked = links.length || bookmarks.length ? await saveNavigation(new File([blob], `${name}.pdf`), { links: links.map((one, i) => ({ id: i + 1, ...one })), bookmarks }, { signal }) : { blob };
  const { missing } = deck;
  return { blob: linked.blob, pages, pictured: painter.pictured, fonts: deck.fonts, missing: { ...missing, pictures: missing.pictures + pictures.size } };

  async function shape(page: PDFPage, item: Item) {
    const { w, h, fills, line } = item;
    const parts: Part[] = item.shape?.parts ?? [{ d: `M0 0L${n(w)} 0L${n(w)} ${n(h)}L0 ${n(h)}Z` }];
    let commands = `q ${matrixOf(item, height)} cm\n`;
    for (const part of parts) {
      if (part.fill !== false) for (const fill of fills) commands += await paint(page, part, fill, item);
      if (line && part.line !== false) commands += stroke(page, part.d, line);
    }
    return `${commands}Q\n`;
  }

  /** Fills a path. */
  async function paint(page: PDFPage, { d, fill: shade }: Part, fill: Fill, { w, h }: At) {
    const by = shade || 0;
    if (fill.kind === "color") return `q ${painter.see(page, fill.alpha)}${rgb(lit(fill.color, by)).join(" ")} rg\n${path(d)}f* Q\n`;
    if (fill.kind === "gradient") {
      const { angle, scaled, middle, stops } = fill;
      const [cos, sin] = [Math.cos((angle ?? 0) * RIGHT), Math.sin((angle ?? 0) * RIGHT)];
      const long = Math.hypot(h * cos, w * sin) || 1;
      const [x, y] = scaled ? [(h * cos) / long, (w * sin) / long] : [cos, sin];
      const half = (Math.abs(w * x) + Math.abs(h * y)) / 2;
      const [cx, cy] = [middle[0] * w, middle[1] * h];
      // shortcut: gradients that follow a rectangle or the shape are round, draw them as they are when someone misses it
      const coords = angle === undefined ? [cx, cy, 0, cx, cy, Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy))] : [w / 2 - x * half, h / 2 - y * half, w / 2 + x * half, h / 2 + y * half];
      const ramp = (of: (stop: (typeof stops)[number]) => number[], space: string) => {
        const at = stops.map((stop, i) => stop.at + i * 1e-5); // two at one place make a sharp edge
        const functions = stops.slice(1).map((stop, i) => context.obj({ FunctionType: 2, Domain: [0, 1], N: 1, C0: of(stops[i]), C1: of(stop) }));
        const [from, to] = [at[0], at.at(-1)!];
        return context.obj({
          ShadingType: angle === undefined ? 3 : 2, ColorSpace: space, Extend: [true, true],
          Coords: angle === undefined ? [cx, cy, coords[5] * from, cx, cy, coords[5] * to] : [0, 1].map((end) => [0, 1].map((side) => coords[side] + (coords[side + 2] - coords[side]) * (end ? to : from))).flat(),
          Domain: [from, to],
          Function: { FunctionType: 3, Domain: [from, to], Functions: functions, Bounds: at.slice(1, -1), Encode: functions.flatMap(() => [0, 1]) },
        });
      };
      const colors = context.register(ramp(({ color }) => rgb(lit(color, by)).map(Number), "DeviceRGB"));
      let see = painter.see(page, stops[0].alpha);
      if (stops.some(({ alpha }) => alpha !== stops[0].alpha)) {
        const mask = context.register(ramp(({ alpha }) => [alpha], "DeviceGray"));
        const group = context.register(context.flateStream("/Mask sh", { Type: "XObject", Subtype: "Form", BBox: [-4 * w - 99, -4 * h - 99, 5 * w + 99, 5 * h + 99], Group: { S: "Transparency", CS: "DeviceGray" }, Resources: { Shading: { Mask: mask } } }));
        see = `${nameFor(page, "ExtGState", context.register(context.obj({ Type: "ExtGState", SMask: { Type: "Mask", S: "Luminosity", G: group } })))} gs `;
      }
      return `q ${path(d)}W* n ${see}${nameFor(page, "Shading", colors)} sh Q\n`;
    }
    const { src, alpha, room, tile } = fill;
    const image = await painter.image(page, src, Math.max(w * room[2], h * room[3]));
    if (!image) return pictures.add(src), "";
    const { name } = image;
    let [wide, high] = [w * room[2], h * room[3]];
    let spots = [[w * room[0], h * room[1]]];
    if (tile) {
      [wide, high] = [image.width * POINT * tile[0], image.height * POINT * tile[1]];
      const [across, down] = [Math.ceil(w / wide), Math.ceil(h / high)];
      if (across * down > 2000 || !(across * down)) [wide, high, spots] = [w, h, [[0, 0]]];
      else spots = Array.from({ length: across * down }, (_, i) => [(i % across) * wide, Math.floor(i / across) * high]);
    }
    return `q ${path(d)}W* n ${painter.see(page, alpha)}${spots.map(([x, y]) => `q ${[wide, 0, 0, -high, x, y + high].map(n).join(" ")} cm ${name} Do Q\n`).join("")}Q\n`;
  }

  function stroke(page: PDFPage, d: string, { color, alpha, thick, dash, cap, join, tips }: Line) {
    const ends = tips.some(Boolean) ? endsOf(d) : undefined;
    const size = Math.max(2, thick);
    const ink = rgb(color).join(" ");
    let commands = "";
    for (const [i, tip] of tips.entries()) {
      const end = i ? ends?.end : ends?.start;
      if (!tip || !end) continue;
      commands += `q ${rotation(-end.way)} ${n(end.x)} ${n(end.y)} cm\n${tipOf(tip, size)}Q\n`;
      // The line ends inside its tip, or a thick one would look out in front of it.
      if (!/^(oval|diamond|arrow)$/.test(tip.kind)) d = shorter(d, i === 1, tip.long * size * 0.6);
    }
    const dashes = dash.length ? `[${dash.map((part) => n(Math.max(0.01, part * Math.max(thick, 0.5)))).join(" ")}] 0 d ` : "";
    return `q ${painter.see(page, alpha)}${ink} RG ${ink} rg ${n(thick)} w ${cap} J ${join} j ${dashes}\n${path(d)}S\n${dash.length ? "[] 0 d\n" : ""}${commands}Q\n`;
  }

  /** Puts a text on its slide. */
  async function write(page: PDFPage, sheet: number, words: Words) {
    const { from, to, marks, links } = laid.get(words)!;
    const { x, y, w, h, turn, anchor, over } = words;
    const spare = h - ((to - from) * POINT - EDGE * 2);
    const [left, top] = [x - w / 2 - over, y - h / 2 + spare * (anchor === "ctr" ? 0.5 : anchor === "b" ? 1 : 0) - EDGE];
    const drawn = await painter.part(page, marks, { from, to, left, top, scale: POINT });
    for (const one of links) {
      const [wide, high] = [one.w * POINT, one.h * POINT];
      const [dx, dy] = [left + one.x * POINT + wide / 2 - x, top + (one.y - from) * POINT + high / 2 - y];
      const [cos, sin] = [Math.cos(turn * RIGHT), Math.sin(turn * RIGHT)];
      link(sheet, one.to, cornersOf({ x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos, w: wide, h: high, turn }));
    }
    if (Math.abs(turn % 360) < 0.01) return drawn;
    const [cos, sin] = [Math.cos(turn * RIGHT), Math.sin(turn * RIGHT)];
    const [px, py] = [x, height - y];
    return `q ${rotation(turn)} ${n(px - px * cos - py * sin)} ${n(py + px * sin - py * cos)} cm\n${drawn}Q\n`;
  }
}

/** The first four numbers of a matrix that turns things clockwise. */
const rotation = (turn: number) => {
  const [cos, sin] = [Math.cos(turn * RIGHT), Math.sin(turn * RIGHT)];
  return [cos, -sin, sin, cos].map((value) => value.toFixed(5)).join(" ");
};
/** Takes a place in a box, from its top left, to a page `height` high. */
function matrixOf({ x, y, w, h, turn, flip }: At, height: number) {
  const [cos, sin] = [Math.cos(turn * RIGHT), Math.sin(turn * RIGHT)];
  const [across, down] = flip.map((one) => (one ? -1 : 1));
  const [a, b, c, d] = [cos * across, -sin * across, -sin * down, -cos * down];
  return [...[a, b, c, d].map((value) => value.toFixed(5)), n(x - (a * w + c * h) / 2), n(height - y - (b * w + d * h) / 2)].join(" ");
}
/** The upright box around a turned one. */
function cornersOf({ x, y, w, h, turn }: Pick<At, "x" | "y" | "w" | "h" | "turn">) {
  const [cos, sin] = [Math.abs(Math.cos(turn * RIGHT)), Math.abs(Math.sin(turn * RIGHT))];
  const [wide, high] = [w * cos + h * sin, w * sin + h * cos];
  return { x: x - wide / 2, y: y - high / 2, w: wide, h: high };
}

/** The end of a line that points to the right, with its point at 0,0. */
function tipOf({ kind, wide, long }: Tip, size: number) {
  const [l, half] = [long * size, (wide * size) / 2];
  if (kind === "oval") return `${path(`M${-l / 2} 0C${-l / 2} ${-half * 1.33} ${l / 2} ${-half * 1.33} ${l / 2} 0C${l / 2} ${half * 1.33} ${-l / 2} ${half * 1.33} ${-l / 2} 0Z`)}f\n`;
  if (kind === "diamond") return `${path(`M${-l / 2} 0L0 ${-half}L${l / 2} 0L0 ${half}Z`)}f\n`;
  if (kind === "arrow") return `${path(`M${-l} ${-half}L0 0L${-l} ${half}`)}S\n`;
  return `${path(kind === "stealth" ? `M0 0L${-l} ${-half}L${-l * 0.6} 0L${-l} ${half}Z` : `M0 0L${-l} ${-half}L${-l} ${half}Z`)}f\n`;
}
/** A line whose start or end is moved back. */
function shorter(d: string, atEnd: boolean, by: number) {
  const points = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)];
  const [end, next] = atEnd ? [points.at(-1)!, points.at(-2)!] : [points[0], points[1]];
  const [x, y, a, b] = [end[1], end[2], next[1], next[2]].map(Number);
  const long = Math.hypot(a - x, b - y);
  if (long <= by) return d;
  return `${d.slice(0, end.index)}${n(x + ((a - x) * by) / long)} ${n(y + ((b - y) * by) / long)}${d.slice(end.index + end[0].length)}`;
}
