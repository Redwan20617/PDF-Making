import {
  beginText, concatTransformationMatrix, drawObject, endText, moveText, PDFArray, PDFDict, PDFName, popGraphicsState, pushGraphicsState,
  setFontAndSize, setGraphicsState, showText, StandardFonts, type PDFOperator, type PDFPage, type PDFRef,
} from "@cantoo/pdf-lib";
import type { Matrix } from "@/lib/editor";
import { textPicture } from "@/lib/picture";
import { openPdf, savePdf, type WorkOptions } from "./document";

export type Place = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right" | "center";
export const MARGIN = 28; // points, about 1 cm

/**
 * The name for a font, picture or setting in the list a page uses. Many pages often share one list, so an entry that's
 * already there is used again. Copying the list to every page can make a long PDF 20 times larger.
 */
export function nameFor(page: PDFPage, kind: "Font" | "XObject" | "ExtGState", ref: PDFRef) {
  const { node, doc } = page;
  const branch = (parent: PDFDict, key: PDFName) => {
    if (!parent.lookupMaybe(key, PDFDict)) parent.set(key, doc.context.obj({}));
    return parent.lookup(key, PDFDict);
  };
  const list = branch(node.Resources() ?? branch(node, PDFName.of("Resources")), PDFName.of(kind));
  const known = list.entries().find(([, value]) => value === ref);
  if (known) return known[0];
  const name = list.uniqueKey("Mark");
  list.set(name, ref);
  return name;
}

/** A page as the visitor sees it, after any cropping and rotation. The matrix takes a point from there, with 0,0 at the bottom left, to the page's own measures. */
export function viewOf(page: PDFPage, by = 0) {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const left = Math.max(media.x, crop.x);
  const bottom = Math.max(media.y, crop.y);
  const right = Math.min(media.x + media.width, crop.x + crop.width);
  const top = Math.min(media.y + media.height, crop.y + crop.height);
  const turn = (((page.getRotation().angle + by) % 360) + 360) % 360;
  const matrix = {
    0: [1, 0, 0, 1, left, bottom],
    90: [0, 1, -1, 0, right, bottom],
    180: [-1, 0, 0, -1, right, top],
    270: [0, -1, 1, 0, left, top],
  }[turn as 0 | 90 | 180 | 270] as Matrix;
  const [width, height] = turn % 180 ? [top - bottom, right - left] : [right - left, top - bottom];
  return { width, height, matrix };
}

/** Draws over a page the way the visitor sees it, or would after turning it `by` more degrees. */
export function drawOver(page: PDFPage, draw: (width: number, height: number) => PDFOperator[], by = 0) {
  const { width, height, matrix } = viewOf(page, by);
  const marks = draw(width, height);

  // The page's own contents may be shared with other pages, so they're put in a new list, not changed.
  const { node, doc } = page;
  const { context } = doc;
  const contents = node.Contents();
  const own = contents instanceof PDFArray ? contents.asArray() : contents ? [node.get(PDFName.of("Contents"))!] : [];
  const over = context.register(context.contentStream([pushGraphicsState(), concatTransformationMatrix(...matrix), ...marks, popGraphicsState()]));
  node.set(PDFName.of("Contents"), context.obj([context.getPushGraphicsStateContentStream(), ...own, context.getPopGraphicsStateContentStream(), over]));
}

export const drawPicture = (name: PDFName, matrix: Matrix) => [
  pushGraphicsState(),
  concatTransformationMatrix(...matrix),
  drawObject(name),
  popGraphicsState(),
];

/** The middle of a box of w by h, set at `place` on a page of width by height. */
export function middleOf(place: Place, width: number, height: number, w: number, h: number) {
  const x = place.endsWith("left") ? MARGIN + w / 2 : place.endsWith("right") ? width - MARGIN - w / 2 : width / 2;
  const y = place.startsWith("top") ? height - MARGIN - h / 2 : place.startsWith("bottom") ? MARGIN + h / 2 : height / 2;
  return [x, y];
}

export type WatermarkOptions = {
  /** Counted from 0. */
  pages: number[];
  png: Uint8Array;
  place: Place | "repeat";
  /** Share of the page the mark may fill, from 0 to 1. */
  size: number;
  /** Degrees, counterclockwise. */
  angle: number;
  opacity: number;
};

export async function addWatermark(file: File, { pages, png, place, size, angle, opacity }: WatermarkOptions, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const image = await doc.embedPng(png);
  const see = doc.context.register(doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity }));
  const ratio = image.height / image.width;
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Adding the watermark and checking the new PDF" });

  for (const index of pages) {
    const page = doc.getPage(index);
    drawOver(page, (width, height) => {
      // The largest size at which the turned mark still fits its share of the page.
      const w = size * Math.min(width / (Math.abs(cos) + ratio * Math.abs(sin)), height / (Math.abs(sin) + ratio * Math.abs(cos)));
      const h = w * ratio;
      const boxWidth = w * Math.abs(cos) + h * Math.abs(sin);
      const boxHeight = w * Math.abs(sin) + h * Math.abs(cos);

      const middles: number[][] = [];
      if (place === "repeat") {
        const gap = Math.min(width, height) * 0.12;
        const across = Math.ceil(width / 2 / (boxWidth + gap));
        const down = Math.ceil(height / 2 / (boxHeight + gap));
        for (let i = -across; i <= across; i++) for (let j = -down; j <= down; j++) middles.push([width / 2 + i * (boxWidth + gap), height / 2 + j * (boxHeight + gap)]);
      } else middles.push(middleOf(place, width, height, boxWidth, boxHeight));

      const picture = nameFor(page, "XObject", image.ref);
      return [
        setGraphicsState(nameFor(page, "ExtGState", see)),
        ...middles.flatMap(([x, y]) => drawPicture(picture, [w * cos, w * sin, -h * sin, h * cos, x - (w * cos - h * sin) / 2, y - (w * sin + h * cos) / 2])),
      ];
    });
  }
  return savePdf(doc, signal);
}

export const NUMBER_STYLES = {
  plain: { en: (n: string) => n, bn: (n: string) => n },
  total: { en: (n: string, all: string) => `${n} / ${all}`, bn: (n: string, all: string) => `${n} / ${all}` },
  page: { en: (n: string) => `Page ${n}`, bn: (n: string) => `পৃষ্ঠা ${n}` },
  pageTotal: { en: (n: string, all: string) => `Page ${n} of ${all}`, bn: (n: string, all: string) => `পৃষ্ঠা ${n} / ${all}` },
};
export type NumberOptions = {
  /** Counted from 0. They're numbered in this order. */
  pages: number[];
  start: number;
  /** The last number, when it isn't simply start + pages. */
  total?: number;
  style: keyof typeof NUMBER_STYLES;
  language: "en" | "bn";
  place: Place;
  /** Text height in points. */
  size: number;
};

export async function addPageNumbers(file: File, { pages, start, total = start + pages.length - 1, style, language, place, size }: NumberOptions, { signal, onProgress }: WorkOptions = {}) {
  const doc = await openPdf(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const digits = (n: number) => n.toLocaleString(language === "bn" ? "bn-BD" : "en-US", { useGrouping: false });

  for (const [order, index] of pages.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: order, steps: pages.length, label: `Numbering page ${order + 1} of ${pages.length}` });
    const label = NUMBER_STYLES[style][language](digits(start + order), digits(total));
    const page = doc.getPage(index);
    if (language === "en") {
      const wide = font.widthOfTextAtSize(label, size);
      drawOver(page, (width, height) => {
        const [x, y] = middleOf(place, width, height, wide, size);
        return [beginText(), setFontAndSize(nameFor(page, "Font", font.ref), size), moveText(x - wide / 2, y - size * 0.35), showText(font.encodeText(label)), endText()];
      });
    } else {
      const scale = 8; // 576 dots per inch, as sharp as text on paper
      const picture = await textPicture(label, size * scale);
      const image = await doc.embedPng(picture.png);
      drawOver(page, (width, height) => {
        const [w, h] = [picture.width / scale, picture.height / scale];
        const [x, y] = middleOf(place, width, height, w, size);
        return drawPicture(nameFor(page, "XObject", image.ref), [w, 0, 0, h, x - w / 2, y - size * 0.35 - picture.descent / scale]);
      });
      await image.embed(); // now rather than all at once when saving, which would freeze the page
    }
  }
  return savePdf(doc, signal);
}
