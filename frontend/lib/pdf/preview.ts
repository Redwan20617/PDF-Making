import type { PDFDocumentProxy, PDFWorker } from "pdfjs-dist";
import type { DocumentInitParameters, RenderParameters } from "pdfjs-dist/types/src/display/api";
import { BASE_PATH } from "@/lib/site";
import { refuseOldBrowser } from "./error";

/** Phones can't make a larger canvas, and some return an empty picture instead of an error. */
export const MOST_PIXELS = 16_000_000;

let worker: PDFWorker | undefined; // shared, because starting one per file makes long lists slow

/** Opens a PDF for drawing. Browser only. Call close() when done, or its memory is kept. */
export async function openForDrawing(file: Blob, password?: string, options?: Pick<DocumentInitParameters, "maxImageSize">) {
  refuseOldBrowser();
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = `${BASE_PATH}/pdfjs/pdf.worker.min.mjs`;
  worker ??= new pdfjs.PDFWorker();
  const task = pdfjs.getDocument({
    worker,
    data: await file.arrayBuffer(),
    password,
    wasmUrl: `${BASE_PATH}/pdfjs/wasm/`,
    cMapUrl: `${BASE_PATH}/pdfjs/cmaps/`,
    standardFontDataUrl: `${BASE_PATH}/pdfjs/standard_fonts/`,
    iccUrl: `${BASE_PATH}/pdfjs/iccs/`,
    ...options,
  });
  try {
    return { doc: await task.promise, close: () => void task.destroy() };
  } catch (error) {
    void task.destroy();
    throw error;
  }
}

/** Draws one page, counted from 0. `scaleFor` gets the page's size in points and returns the scale to draw at. `turn` is added to the page's own rotation, and `more` goes to PDF.js. */
export async function drawPage(doc: PDFDocumentProxy, index: number, scaleFor: (width: number, height: number) => number, turn = 0, more?: Partial<RenderParameters>) {
  const page = await doc.getPage(index + 1);
  const rotation = (page.rotate + turn) % 360;
  const { width, height } = page.getViewport({ scale: 1, rotation });
  const viewport = page.getViewport({ scale: scaleFor(width, height), rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  if (more?.background) canvas.getContext("2d"); // the first call decides, and PDF.js asks for one that can't be see-through
  await page.render({ canvas, viewport, ...more }).promise;
  page.cleanup();
  return canvas;
}

export async function drawFirstPage(file: Blob, width = 160) {
  const { doc, close } = await openForDrawing(file);
  try {
    return (await drawPage(doc, 0, (pageWidth) => width / pageWidth)).toDataURL();
  } finally {
    close();
  }
}

export type Thumbnails = { get: (index: number) => Promise<string | undefined>; close: () => void; /** For drawing pages at any size. */ doc?: PDFDocumentProxy };

/** Small pictures of any page, drawn once, one at a time, when asked for. */
export async function openThumbnails(file: Blob, password?: string, width = 200): Promise<Thumbnails> {
  const { doc, close } = await openForDrawing(file, password);
  const drawn = new Map<number, Promise<string | undefined>>();
  let queue: Promise<unknown> = Promise.resolve();
  return {
    doc,
    close,
    get(index) {
      const known = drawn.get(index);
      if (known) return known;
      const picture = queue
        .then(async () => (await drawPage(doc, index, (w, h) => width / Math.max(w, h))).toDataURL())
        .catch(() => undefined); // a missing picture never blocks the work
      queue = picture;
      drawn.set(index, picture);
      return picture;
    },
  };
}
