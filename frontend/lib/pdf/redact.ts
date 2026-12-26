import { PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "@/lib/editor";
import { copyPages } from "./copy-pages";
import { openPdf, type WorkOptions } from "./document";
import { PdfError } from "./error";
import { keepAnswers } from "./form";
import { removeMetadata } from "./metadata";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { drawOver, drawPicture, nameFor, viewOf } from "./stamp";

const DPI = 300; // as sharp as a good scan

/**
 * Deletes what's under the boxes on each page, counted from 0.
 *
 * A covered page is made anew from a picture of what can be seen on it, with the boxes already in the picture. Taking
 * single words out of a page would miss their copies: hidden text, tags for screen readers, a scan behind the words. The
 * other pages go into a new document, without bookmarks, form fields, attached files and details that can repeat them.
 */
export async function redactPdf(file: File, covers: ReadonlyMap<number, Box[]>, { signal, onProgress }: WorkOptions = {}) {
  const source = await openPdf(file);
  await keepAnswers(source);
  const { doc: shown, close } = await openForDrawing(file);
  try {
    const all = source.getPageIndices();
    const without = async (gone: (page: number) => boolean) => {
      const doc = await PDFDocument.create({ updateMetadata: false });
      return { doc, leftovers: copyPages(doc, source, all.map((page) => ({ page, bare: gone(page) }))) };
    };
    let { doc, leftovers } = await without((page) => covers.has(page));
    if (leftovers) ({ doc } = await without(() => true)); // the other pages may still hold pictures that only a covered page shows
    const drawn = leftovers ? all : all.filter((page) => covers.has(page));

    for (const [index, page] of drawn.entries()) {
      signal?.throwIfAborted();
      onProgress?.({ step: index, steps: drawn.length + 1, label: `Redacting page ${page + 1}` });
      const sheet = doc.getPage(page);
      const { width } = viewOf(sheet);
      const canvas = await drawPage(shown, page, (w, h) => Math.min(DPI / 72, Math.sqrt(MOST_PIXELS / (w * h))));
      const scale = canvas.width / width;
      const context = canvas.getContext("2d")!;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = "#000";
      // Whole pixels, so that no edge is half see-through.
      for (const { x, y, w, h } of covers.get(page) ?? []) context.fillRect(Math.floor(x * scale), Math.floor(y * scale), Math.ceil(w * scale) + 1, Math.ceil(h * scale) + 1);
      const picture = nameFor(sheet, "XObject", await store(doc, canvas));
      canvas.width = canvas.height = 0; // Safari keeps canvas memory until this is done
      drawOver(sheet, (w, h) => drawPicture(picture, [w, 0, 0, h, 0, 0]));
    }

    signal?.throwIfAborted();
    onProgress?.({ step: drawn.length, steps: drawn.length + 1, label: "Checking that nothing is left" });
    const { blob } = await removeMetadata(new File([(await doc.save()) as Uint8Array<ArrayBuffer>], file.name), { signal });
    await check(blob, all.length, drawn);
    return { blob, pictures: drawn };
  } finally {
    close();
  }
}

/** Stores a picture without any loss, or as a JPG if that's smaller, as it is for photos. */
async function store(doc: PDFDocument, canvas: HTMLCanvasElement): Promise<PDFRef> {
  const { width, height } = canvas;
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  if (!data.at(-1)) throw new PdfError("A page couldn't be drawn. Your device may have run out of memory.");
  let gray = true;
  for (let i = 0; gray && i < data.length; i += 4) gray = data[i] === data[i + 1] && data[i] === data[i + 2];
  const parts = gray ? 1 : 3;
  const pixels = new Uint8Array(width * height * parts);
  for (let i = 0, at = 0; i < data.length; i += 4) for (let part = 0; part < parts; part++) pixels[at++] = data[i + part];
  const packed = await new Response(new Blob([pixels]).stream().pipeThrough(new CompressionStream("deflate"))).blob();
  const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  const smaller = photo?.size && photo.size < packed.size ? photo : undefined;
  return doc.context.register(
    doc.context.stream(new Uint8Array(await (smaller ?? packed).arrayBuffer()), {
      Type: "XObject", Subtype: "Image", Width: width, Height: height, BitsPerComponent: 8,
      ColorSpace: gray && !smaller ? "DeviceGray" : "DeviceRGB", Filter: smaller ? "DCTDecode" : "FlateDecode",
    }),
  );
}

/** Opens the new file the way a reader does. Nothing but a picture may be on a covered page. */
async function check(blob: Blob, pages: number, drawn: number[]) {
  const { doc, close } = await openForDrawing(blob);
  try {
    for (const index of drawn) {
      const page = await doc.getPage(index + 1);
      const [{ items }, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
      if (doc.numPages !== pages || items.length || annotations.length) throw new PdfError("The new file failed its final check, so it wasn't saved.");
    }
  } finally {
    close();
  }
}
