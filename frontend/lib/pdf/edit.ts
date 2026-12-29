import { PDFDict, PDFHexString, PDFName, PDFOperator, PDFString, type PDFDocument, type PDFOperatorNames, type PDFPage, type PDFRef } from "@cantoo/pdf-lib";
import type { Bodies } from "@/lib/body";
import { apply, arrowHead, isComment, isOwn, isStraight, markLine, movedOn, NOTE_LINES, NOTE_SHAPE, smooth, type Draft, type InkItem, type Item, type Point, type ShapeItem, type Sheet, type TextItem } from "@/lib/editor";
import { itemsOf, layersOf, spread } from "@/lib/spread";
import { isSimple, layOut, loadFonts } from "@/lib/type";
import { arrange, orderPages } from "./arrange";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { embedPhoto } from "./from-images";
import { addPageLike, changeContents } from "./page-pictures";
import { drawOver, nameFor, viewOf } from "./stamp";
import { hex, openTypesetter } from "./typeset";

export const n = (value: number) => String(Math.round(value * 1000) / 1000);
export const rgb = (color: string) => [1, 3, 5].map((at) => n(parseInt(color.slice(at, at + 2), 16) / 255));
const line = (points: Point[]) => points.map(([x, y], i) => `${n(x)} ${n(y)} ${i ? "l" : "m"}`).join(" ");

/** Drawing commands for a shape or a drawing. `up` turns a distance from the top of the page into one from the bottom. */
function outline(item: ShapeItem | InkItem, up: (point: Point) => Point) {
  if (item.kind === "ink") {
    const { start, curves } = smooth(item.points);
    const path = curves.map((points) => `${points.map((point) => up(point).map(n).join(" ")).join(" ")} c`).join(" ");
    return `${rgb(item.color).join(" ")} RG ${n(item.thick)} w 1 J 1 j ${line([up(start)])} ${path || line([up(start)]).replace("m", "l")} S\n`;
  }
  const { x, y, w, h, shape, color, fill, thick } = item;
  const pen = `${rgb(color).join(" ")} RG ${n(thick)} w`;
  if (isStraight(item)) {
    const head = shape === "arrow" ? ` ${line(arrowHead(item).map(up))}` : "";
    return `${pen} 1 J 1 j ${line([[x, y], [x + w, y + h]].map((point) => up(point as Point)))}${head} S\n`;
  }
  const paint = fill ? (thick ? "B" : "f") : "S";
  const start = `${fill ? `${rgb(fill).join(" ")} rg ` : ""}${pen}`;
  const [left, bottom] = up([x, y + h]);
  if (shape === "rectangle") return `${start} ${[left, bottom, w, h].map(n).join(" ")} re ${paint}\n`;
  const [cx, cy, rx, ry] = [left + w / 2, bottom + h / 2, w / 2, h / 2];
  const k = 0.5522847; // makes four curves look like an ellipse
  const curve = (...at: number[]) => `${at.map((part, i) => n(i % 2 ? cy + part * ry : cx + part * rx)).join(" ")} c`;
  return `${start} ${line([[cx + rx, cy]])} ${curve(1, k, k, 1, 0, 1)} ${curve(-k, 1, -1, k, -1, 0)} ${curve(-1, -k, -k, -1, 0, -1)} ${curve(k, -1, 1, -k, 1, 0)} h ${paint}\n`;
}

type Writer = Awaited<ReturnType<typeof openTypesetter>>;

/** The commands that write a text on a page of this width and height. One that goes on here from a page before it is `lift` higher on this one, and has its fonts there. */
export async function writeText(page: PDFPage, item: TextItem, width: number, height: number, type: Writer, before = page, lift = 0) {
  await loadFonts(item);
  const fontOf = (name: PDFName) => (before === page ? name : nameFor(page, "Font", before.node.Resources()!.lookup(PDFName.of("Font"), PDFDict).get(name) as PDFRef));
  let result = "";
  for (const { y: down, runs } of layOut(item, width).rows) {
    const y = height - item.y - down + lift;
    if (item.over && (y < 0 || y > height)) continue;
    for (const { x: left, text, from, to, size, color: ink, style, own, letters } of runs) {
      const [x, color] = [item.x + left, rgb(ink).join(" ")];
      if (!own) {
        result += `${color} rg\n${await type.write(text.trimEnd(), { ...style, color: ink }, size, x, y, (kind, ref) => nameFor(page, kind, ref))}`;
        continue;
      }
      const unit = size * own.stretch;
      let pen = 0; // in letter heights, as in the file
      let low = 0;
      // Bangla shapes can't say what they spell, so each such word is stored next to them, for readers that search or copy.
      const words = [...item.text.slice(from, to).matchAll(/\S+/g)].filter(([word]) => !isSimple(word));
      const told = new Set<RegExpExecArray>();
      let open: RegExpExecArray | undefined;
      const codes = letters.map(({ code, x: at, width: wide, drop, from: start }) => {
        const word = words.find(({ 0: { length }, index }) => start >= from + index && start < from + index + length);
        let mark = "";
        if (word !== open) {
          mark = `] TJ ${open ? "EMC " : ""}${word ? `/Span <</ActualText <feff${told.has(word) ? "" : hex(word[0])}>>> BDC ` : ""}[`;
          if (word) told.add(word);
          open = word;
        }
        const shift = n(-drop) === n(-low) ? "" : `] TJ ${n(-drop)} Ts [`;
        low = drop;
        const back = Math.round((pen - (at - left) / unit) * 10000) / 10; // counted from where the last one really ended, so that rounding doesn't add up
        pen += wide / unit - back / 1000;
        return `${mark}${shift}${back || ""}<${code.toString(16).padStart(own.bytes * 2, "0")}>`;
      });
      const bold = own.thick ? `${color} RG ${n((own.thick * size) / own.size)} w 2 Tr ` : "";
      result += `${color} rg\nBT ${bold}${fontOf(PDFName.of(own.name))} ${n(size)} Tf ${[own.stretch, 0, own.slant, 1, x, y].map(n).join(" ")} Tm [${codes.join("")}] TJ${open ? " EMC" : ""}${low ? " 0 Ts" : ""}${bold && " 0 Tr"} ET\n`;
    }
  }
  return result;
}

const corners = (points: Point[]) => [Math.min(...points.map(([x]) => x)), Math.min(...points.map(([, y]) => y)), Math.max(...points.map(([x]) => x)), Math.max(...points.map(([, y]) => y))];

/** Adds a standard PDF comment, which other readers can show, answer and remove. */
function addComment(page: PDFPage, item: Item, by: number) {
  const { context } = page.doc;
  const { height, matrix } = viewOf(page, by);
  const up = ([x, y]: Point): Point => [x, height - y];
  const color = rgb("color" in item ? item.color : "#000000");
  let points: Point[] = [];
  let look = "";
  let comment = context.obj({});
  let edge = 1;

  if (item.kind === "note") {
    const place = ([x, y]: Point) => up([item.x + x, item.y + y]);
    points = NOTE_SHAPE.map(place);
    look = `${color.join(" ")} rg 0.2 0.2 0.2 RG 1 w 1 j ${line(points)} b ${NOTE_LINES.map((ends) => line(ends.map(place))).join(" ")} S\n`;
    comment = context.obj({ Subtype: "Text", Name: "Comment" });
  } else if (item.kind === "mark") {
    const quads = item.boxes.map(({ x, y, w, h }) => ([[x, y], [x + w, y], [x, y + h], [x + w, y + h]] as Point[]).map(up));
    points = quads.flat();
    if (item.mark === "highlight") look = `/Blend gs ${color.join(" ")} rg ${item.boxes.map(({ x, y, w, h }) => `${[...up([x, y + h]), w, h].map(n).join(" ")} re`).join(" ")} f\n`;
    else look = item.boxes.map((box) => `${color.join(" ")} RG ${n(markLine(item.mark, box).thick)} w ${line(markLine(item.mark, box).ends.map(up))} S\n`).join("");
    comment = context.obj({ Subtype: { highlight: "Highlight", underline: "Underline", strikeout: "StrikeOut" }[item.mark], QuadPoints: quads.flat().flatMap((point) => apply(matrix, point)) });
  } else if (item.kind === "ink") {
    points = item.points.map(up);
    look = outline(item, up);
    edge = item.thick;
    comment = context.obj({ Subtype: "Ink", InkList: [points.flatMap((point) => apply(matrix, point))], BS: { W: item.thick } });
  } else if (item.kind === "shape") {
    const ends = [[item.x, item.y], [item.x + item.w, item.y + item.h]].map((point) => up(point as Point));
    points = item.shape === "arrow" ? [...ends, ...arrowHead(item).map(up)] : ends;
    look = outline(item, up);
    edge = item.thick;
    comment = isStraight(item)
      ? context.obj({ Subtype: "Line", L: ends.flatMap((point) => apply(matrix, point)), LE: ["None", item.shape === "arrow" ? "OpenArrow" : "None"], BS: { W: item.thick } })
      : context.obj({ Subtype: item.shape === "ellipse" ? "Circle" : "Square", IC: item.fill ? rgb(item.fill).map(Number) : [], BS: { W: item.thick } });
  }

  const [left, bottom, right, top] = corners(points);
  const box = [left - edge, bottom - edge, right + edge, top + edge];
  const spread = ([[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]] as Point[]).map((point) => apply(matrix, point));
  const appearance = context.register(
    context.flateStream(look, { Type: "XObject", Subtype: "Form", BBox: box, Matrix: matrix, Resources: { ExtGState: { Blend: { Type: "ExtGState", BM: "Multiply" } } } }),
  );
  for (const [key, value] of context.obj({ Type: "Annot", Rect: corners(spread), F: 4, C: color.map(Number), P: page.ref, AP: { N: appearance } }).entries()) comment.set(key, value);
  comment.set(PDFName.of("M"), PDFString.fromDate(new Date()));
  comment.set(PDFName.of("NM"), PDFString.of(crypto.randomUUID()));
  if (item.note) comment.set(PDFName.of("Contents"), PDFHexString.fromText(item.note));
  // Not with addAnnot, which also rewrites the page's contents.
  const all = page.node.Annots() ?? context.obj([]);
  page.node.set(PDFName.Annots, all);
  all.push(context.register(comment));
}

type Job = { page: PDFPage; sheet: Sheet; items: Item[]; /** The page that an item belongs to, if that's another one. */ home?: (item: Item) => PDFPage | undefined; /** How far the page still has to be turned to look as it did when an item was placed. */ by: (item: Item) => number };
/** Something of a page before this one, as this one shows it. Only the words that are marked here stay marked. */
function lifted(item: Item, { lifts, size }: Sheet): Item {
  const lift = lifts?.[item.sheet] ?? 0;
  const one = lift && item.kind !== "text" ? movedOn(item, { id: 0, page: 0, turn: 0, size }, 0, -lift) : item;
  const boxes = one.kind === "mark" ? one.boxes.filter(({ y, h }) => y + h / 2 > 0 && y + h / 2 < size[1]) : [];
  return one.kind === "mark" && boxes.length ? { ...one, boxes } : one;
}

/** Puts everything on its page: first what becomes part of the page, then the comments. */
async function decorate(doc: PDFDocument, jobs: Job[], annotating: boolean, onPage: () => void) {
  const type = await openTypesetter(doc);
  const photos = new Map<File, ReturnType<typeof embedPhoto>>();
  for (const { page, sheet, items: all, home, by } of jobs) {
    onPage();
    const items = all.map((item) => lifted(item, sheet));
    for (const item of items.filter((one) => !isComment(one, annotating))) {
      const { width, height } = viewOf(page, by(item));
      let look = "";
      if (item.kind === "text") look = await writeText(page, item, width, height, type, home?.(item), sheet.lifts?.[item.sheet]);
      else if (item.kind === "image" && item.file && !isOwn(item)) {
        if (!photos.has(item.file)) photos.set(item.file, embedPhoto(doc, item.file));
        const { ref, place } = await photos.get(item.file)!;
        const [a, b, c, d, e, f] = place(item.w, item.h);
        look = `${[a, b, c, d, e + item.x, f + height - item.y - item.h].map(n).join(" ")} cm ${nameFor(page, "XObject", ref)} Do\n`;
      } else if (item.kind === "shape" || item.kind === "ink") look = outline(item, ([x, y]) => [x, height - y]);
      if (look) drawOver(page, () => [PDFOperator.of(look.trimEnd() as PDFOperatorNames)], by(item));
    }
    for (const item of items) if (isComment(item, annotating)) addComment(page, item, by(item));
  }
  await type.finish();
}

/** Saves everything done in the editor. `annotating` makes every addition a comment that can be removed again. */
export async function editPdf(file: File, { bodies = new Map(), ...draft }: Draft & { bodies?: Bodies }, annotating: boolean, { signal, onProgress }: WorkOptions = {}) {
  const spreads = spread(draft, bodies);
  const lists = itemsOf(spreads, draft.items);
  const used = spreads.sheets.map((sheet) => ({ sheet, items: lists.get(sheet.id) ?? [], layers: layersOf(sheet, spreads, draft).filter(({ changes: { removed, pictures, pushes, share } }) => removed?.length || pictures?.length || pushes?.length || share) })).filter(({ items, layers }) => items.length || layers.length);
  const steps = used.length + 2;
  let step = 0;
  const report = (label: string) => {
    signal?.throwIfAborted();
    onProgress?.({ step: step++, steps, label });
  };
  report(`Reading ${file.name}`);
  const source = await openPdf(file);
  // Pages for what no longer fits become part of the file first, so that it still counts as the same document.
  if (spreads.sheets.some(({ added }) => added)) orderPages(source, source.getPages());
  const plan = spreads.sheets.map((sheet) => {
    if (!sheet.added) return sheet;
    addPageLike(source, source.getPage(spreads.sheets.find(({ id }) => id === sheet.added)!.page!));
    return { ...sheet, page: source.getPageCount() - 1 };
  });
  const pageOf = new Map(plan.flatMap(({ id, page }) => (page === null ? [] : [[id, source.getPage(page)]])));

  // From the last page to the first, because what goes on to another page has to be there still when that one gets it.
  for (const { sheet, layers } of used.toReversed()) {
    for (const { page, changes } of layers) await changeContents(source.getPage(page), changes, pageOf.get(sheet.id));
  }
  const onPage = () => report(`Writing changes ${Math.min(step, used.length)} of ${used.length}`);
  const written = used.flatMap(({ sheet, items }) => (pageOf.has(sheet.id) ? [{ page: pageOf.get(sheet.id)!, sheet, items, home: ({ sheet }: Item) => pageOf.get(sheet), by: (item: Item) => item.turn }] : []));
  await decorate(source, written, annotating, onPage);

  const { doc, leftovers } = await arrange(source, plan);
  const blank = used.flatMap(({ sheet, items }) => (pageOf.has(sheet.id) ? [] : [{ page: doc.getPage(plan.indexOf(sheet)), sheet, items, by: (item: Item) => item.turn - sheet.turn }]));
  if (blank.length) await decorate(doc, blank, annotating, onPage);
  report("Writing and checking the new PDF");
  if (Object.values(draft.pictures ?? {}).some((list) => list.length)) await dropUnused(doc); // deleted pictures leave the file
  return { ...(await savePdf(doc, signal)), leftovers };
}
