import {
  clip, concatTransformationMatrix, endPath, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFStream, PDFString, popGraphicsState, pushGraphicsState, rectangle,
  type PDFDocument, type PDFObject, type PDFPage,
} from "@cantoo/pdf-lib";
import { apply } from "@/lib/editor";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { viewOf } from "./stamp";

export type PageSizeOptions = {
  /** Counted from 0. */
  pages: number[];
  /** Points. The short side first. */
  size: [number, number];
  /** `same`: wide pages stay wide, and tall ones tall. */
  way: "same" | "tall" | "wide";
  /** `fit`: as large as fits. `keep`: the size it has, in the middle. */
  contents: "fit" | "keep";
};
/** How a page's contents move: scaled by `s`, then moved by `x` and `y`. */
type Move = { s: number; x: number; y: number };

const name = PDFName.of;
const numbers = (list: PDFArray) => list.asArray().map((_, i) => list.lookup(i));

/** Puts pages on paper of another size. Text stays text, and links, notes and form fields move along. */
export async function resizePages(file: File, { pages, size: [short, long], way, contents }: PageSizeOptions, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Changing the pages and checking the new PDF" });
  const moves = new Map<PDFRef, Move>();
  for (const index of pages) {
    const page = doc.getPage(index);
    const { width, height } = viewOf(page);
    const wide = way === "same" ? width > height : way === "wide";
    const paper: [number, number] = wide ? [long, short] : [short, long];
    const unit = page.node.lookupMaybe(name("UserUnit"), PDFNumber)?.asNumber() ?? 1; // very large pages count in larger units
    const s = contents === "keep" ? unit : Math.min(paper[0] / width, paper[1] / height);
    moves.set(page.ref, movePage(page, page.getRotation().angle % 180 ? [paper[1], paper[0]] : paper, s));
  }
  moveTargets(doc, moves);
  return savePdf(doc, signal);
}

/** `width` and `height` are those of the page as it's stored, before it's turned for reading. */
function movePage(page: PDFPage, [width, height]: [number, number], s: number): Move {
  const { node, doc } = page;
  const { context } = doc;
  const seen = viewOf(page);
  const corners = [apply(seen.matrix, [0, 0]), apply(seen.matrix, [seen.width, seen.height])];
  const [left, bottom] = [0, 1].map((i) => Math.min(corners[0][i], corners[1][i]));
  const [w, h] = page.getRotation().angle % 180 ? [seen.height, seen.width] : [seen.width, seen.height];
  const move = { s, x: (width - w * s) / 2 - left * s, y: (height - h * s) / 2 - bottom * s };

  // What was cropped away before must not show up in the new margins.
  const start = context.contentStream([pushGraphicsState(), concatTransformationMatrix(s, 0, 0, s, move.x, move.y), rectangle(left, bottom, w, h), clip(), endPath()]);
  const old = node.Contents();
  const own = old instanceof PDFArray ? old.asArray() : old ? [node.get(name("Contents"))!] : [];
  node.set(name("Contents"), context.obj([context.register(start), ...own, context.register(context.contentStream([popGraphicsState()]))]));
  page.setMediaBox(0, 0, width, height);
  page.setCropBox(0, 0, width, height);
  for (const key of ["BleedBox", "TrimBox", "ArtBox", "UserUnit"]) node.delete(name(key));

  // Patterns are measured from the corner of the page, whatever its contents do. Other pages can share them.
  const resources = node.Resources();
  const patterns = resources?.lookupMaybe(name("Pattern"), PDFDict);
  if (resources && patterns) {
    const own = resources.clone(context);
    const list = patterns.clone(context);
    for (const key of patterns.keys()) {
      const pattern = patterns.lookup(key);
      const copy = pattern instanceof PDFStream || pattern instanceof PDFDict ? pattern.clone(context) : undefined;
      if (!copy) continue;
      const dict = copy instanceof PDFStream ? copy.dict : copy;
      const known = dict.lookupMaybe(name("Matrix"), PDFArray);
      const [a, b, c, d, e, f] = known ? numbers(known).map((value) => (value as PDFNumber).asNumber()) : [1, 0, 0, 1, 0, 0];
      dict.set(name("Matrix"), context.obj([a * s, b * s, c * s, d * s, e * s + move.x, f * s + move.y]));
      list.set(key, context.register(copy));
    }
    own.set(name("Pattern"), list);
    node.set(name("Resources"), own);
  }
  for (const entry of node.Annots()?.asArray() ?? []) {
    const annotation = context.lookup(entry);
    if (annotation instanceof PDFDict) moveAnnotation(annotation, move);
  }
  return move;
}

/** Links, notes and form fields. Readers fit their pictures into the new boxes by themselves. */
function moveAnnotation(annotation: PDFDict, { s, x, y }: Move) {
  const each = (list: PDFObject | undefined, change: (value: number, index: number) => number) => {
    if (!(list instanceof PDFArray)) return;
    numbers(list).forEach((value, i) => {
      if (value instanceof PDFNumber) list.set(i, PDFNumber.of(change(value.asNumber(), i)));
      else each(value, change); // InkList is a list of lists
    });
  };
  for (const key of ["Rect", "QuadPoints", "Vertices", "L", "CL", "InkList"]) each(annotation.lookup(name(key)), (value, i) => value * s + (i % 2 ? y : x));
  each(annotation.lookup(name("RD")), (value) => value * s);
  const style = annotation.lookup(name("BS"));
  const width = style instanceof PDFDict ? style.lookup(name("W")) : undefined;
  if (width instanceof PDFNumber) (style as PDFDict).set(name("W"), PDFNumber.of(width.asNumber() * s));
  const look = annotation.lookup(name("DA")); // for text that's typed later
  if (look instanceof PDFString || look instanceof PDFHexString) annotation.set(name("DA"), PDFString.of(look.decodeText().replace(/([\d.]+)(\s+Tf)/, (_, points, rest) => `${+(points * s).toFixed(3)}${rest}`)));
}

/** Bookmarks and links name a place on a page. Wherever they're stored, they look the same: the page, then how to show it. */
function moveTargets({ context }: PDFDocument, moves: Map<PDFRef, Move>) {
  const queue = context.enumerateIndirectObjects().map(([, object]) => object);
  while (queue.length) {
    const object = queue.pop();
    if (object instanceof PDFStream) queue.push(object.dict);
    else if (object instanceof PDFDict) queue.push(...object.values());
    else if (object instanceof PDFArray) {
      const [page, how] = [object.size() > 1 ? object.get(0) : undefined, object.size() > 1 ? object.lookup(1) : undefined];
      const move = page instanceof PDFRef && how instanceof PDFName ? moves.get(page) : undefined;
      if (!move) {
        queue.push(...object.asArray());
        continue;
      }
      const sides = { XYZ: "xy", FitH: "y", FitBH: "y", FitV: "x", FitBV: "x", FitR: "xyxy" }[(how as PDFName).decodeText()] ?? "";
      for (const [i, side] of [...sides].entries()) {
        const value = object.size() > i + 2 ? object.lookup(i + 2) : undefined; // null means: as it is
        if (value instanceof PDFNumber) object.set(i + 2, PDFNumber.of(value.asNumber() * move.s + move[side as "x" | "y"]));
      }
    }
  }
}
