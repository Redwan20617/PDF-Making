import { PDFHexString, PDFName, PDFOperator, PDFString, type PDFDocument, type PDFOperatorNames, type PDFPage } from "@cantoo/pdf-lib";
import { apply, arrowHead, isComment, isStraight, markLine, NOTE_LINES, NOTE_SHAPE, smooth, type Draft, type InkItem, type Item, type Point, type ShapeItem, type TextItem } from "@/lib/editor";
import { textPicture } from "@/lib/picture";
import { cssFamily, isSimple, layOut, loadFonts, styleOf } from "@/lib/type";
import { arrange } from "./arrange";
import { readContents, withoutShows, writeContents } from "./content";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { embedPhoto } from "./from-images";
import { drawOver, nameFor, viewOf } from "./stamp";
import { hex, openTypesetter } from "./typeset";

const n = (value: number) => String(Math.round(value * 1000) / 1000);
const rgb = (color: string) => [1, 3, 5].map((at) => n(parseInt(color.slice(at, at + 2), 16) / 255));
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

async function writeText(doc: PDFDocument, page: PDFPage, item: TextItem, width: number, height: number, type: Writer) {
  await loadFonts(item);
  const { rows, size, own } = layOut(item, width);
  const color = rgb(item.color).join(" ");
  let result = `${color} rg\n`;
  for (const { x: left, y: down, text, letters } of rows) {
    const [x, y] = [item.x + left, height - item.y - down];
    if (own && letters) {
      let pen = 0;
      let low = 0;
      // Bangla shapes can't say what they spell, so each such word is stored next to them, for readers that search or copy.
      const words = [...text.matchAll(/\S+/g)].filter(([word]) => !isSimple(word));
      const told = new Set<RegExpExecArray>();
      let open: RegExpExecArray | undefined;
      const codes = letters.map(({ code, x: at, width: wide, drop = 0, from }) => {
        const word = words.find(({ 0: { length }, index }) => from >= index && from < index + length);
        let mark = "";
        if (word !== open) {
          mark = `] TJ ${open ? "EMC " : ""}${word ? `/Span <</ActualText <feff${told.has(word) ? "" : hex(word[0])}>>> BDC ` : ""}[`;
          if (word) told.add(word);
          open = word;
        }
        const height = n(-drop * size);
        const shift = height === n(-low * size) ? "" : `] TJ ${height} Ts [`;
        low = drop;
        const back = Math.round((pen - at) * 10000) / 10; // counted from where the last one really ended, so that rounding doesn't add up
        pen += wide - back / 1000;
        return `${mark}${shift}${back || ""}<${code.toString(16).padStart(own.bytes * 2, "0")}>`;
      });
      const bold = own.thick ? `${color} RG ${n((own.thick * size) / own.size)} w 2 Tr ` : "";
      result += `BT ${bold}${PDFName.of(own.name)} ${n(size)} Tf ${[own.stretch, 0, own.slant, 1, x, y].map(n).join(" ")} Tm [${codes.join("")}] TJ${open ? " EMC" : ""}${low ? " 0 Ts" : ""} ET\n`;
    } else if (text.trim()) {
      const style = styleOf(item);
      const written = await type.write(text.trimEnd(), style, size, x, y, (font) => nameFor(page, "Font", font));
      result += written ?? (await rowPicture(text.trimEnd(), x, y));
    }
  }
  return result;

  /** For letters that our fonts don't have, such as emoji. The browser draws them with the device's own. */
  async function rowPicture(text: string, x: number, y: number) {
    const scale = 6;
    const style = styleOf(item);
    const picture = await textPicture(text, size * scale, item.color, `${item.italic ? "italic " : ""}${item.bold ? 700 : 400}`, cssFamily(style.family));
    const image = await doc.embedPng(picture.png);
    return `q ${[picture.width / scale, 0, 0, picture.height / scale, x, y - picture.descent / scale].map(n).join(" ")} cm ${nameFor(page, "XObject", image.ref)} Do Q\n`;
  }
}

const corners = (points: Point[]) => [Math.min(...points.map(([x]) => x)), Math.min(...points.map(([, y]) => y)), Math.max(...points.map(([x]) => x)), Math.max(...points.map(([, y]) => y))];

/** Adds a standard PDF comment, which other readers can show, answer and remove. */
function addComment(page: PDFPage, item: Item, by: number) {
  const { context } = page.doc;
  const { height, matrix } = viewOf(page, by);
  const up = ([x, y]: Point): Point => [x, height - y];
  const color = rgb(item.kind === "text" || item.kind === "image" ? "#000000" : item.color);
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

type Job = { page: PDFPage; items: Item[]; /** How far the page still has to be turned to look as it did when an item was placed. */ by: (item: Item) => number };

/** Puts everything on its page: first what becomes part of the page, then the comments. */
async function decorate(doc: PDFDocument, jobs: Job[], annotating: boolean, onPage: () => void) {
  const type = await openTypesetter(doc.context);
  const photos = new Map<File, ReturnType<typeof embedPhoto>>();
  for (const { page, items, by } of jobs) {
    onPage();
    for (const item of items.filter((one) => !isComment(one, annotating))) {
      const { width, height } = viewOf(page, by(item));
      let look = "";
      if (item.kind === "text") look = await writeText(doc, page, item, width, height, type);
      else if (item.kind === "image") {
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
export async function editPdf(file: File, { sheets, items, removed }: Draft, annotating: boolean, { signal, onProgress }: WorkOptions = {}) {
  const used = sheets.filter(({ id, page }) => items.some((item) => item.sheet === id) || (page !== null && removed[page]?.length));
  const steps = used.length + 2;
  let step = 0;
  const report = (label: string) => {
    signal?.throwIfAborted();
    onProgress?.({ step: step++, steps, label });
  };
  report(`Reading ${file.name}`);
  const source = await openPdf(file);
  for (const { page } of used) {
    if (page === null || !removed[page]?.length) continue;
    const sheet = source.getPage(page);
    writeContents(sheet, withoutShows(readContents(sheet), source.context, new Map(removed[page])));
  }
  const onPage = () => report(`Writing changes ${Math.min(step, used.length)} of ${used.length}`);
  const itemsOn = (id: number) => items.filter((item) => item.sheet === id);
  const written = used.filter(({ page }) => page !== null);
  await decorate(source, written.map(({ id, page }) => ({ page: source.getPage(page!), items: itemsOn(id), by: (item) => item.turn })), annotating, onPage);

  const { doc, leftovers } = await arrange(source, sheets);
  const blank = sheets.flatMap(({ id, page, turn }, index) => (page === null && itemsOn(id).length ? [{ page: doc.getPage(index), items: itemsOn(id), by: (item: Item) => item.turn - turn }] : []));
  if (blank.length) await decorate(doc, blank, annotating, onPage);
  report("Writing and checking the new PDF");
  return { ...(await savePdf(doc, signal)), leftovers };
}
