import { concatTransformationMatrix, drawObject, PDFDocument, popGraphicsState, pushGraphicsState } from "@cantoo/pdf-lib";
import { savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";

export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792], fit: undefined } as const;
export type ImagePageOptions = { size: keyof typeof PAGE_SIZES; margin: number };

/**
 * Cameras often store a photo sideways with a note saying how to turn it (EXIF orientation, 1 to 8).
 * Browsers follow the note; PDF doesn't have one, so we have to read it.
 */
export function photoOrientation(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 10 < view.byteLength && view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);
    const length = view.getUint16(at + 2);
    if (marker === 0xda || length < 2) break; // picture data starts, or the file is damaged
    if (marker === 0xe1 && view.getUint32(at + 4) === 0x45786966) {
      const tiff = at + 10;
      const end = Math.min(at + 2 + length, view.byteLength);
      if (tiff + 8 > end) break;
      const little = view.getUint16(tiff) === 0x4949;
      const list = tiff + view.getUint32(tiff + 4, little);
      if (list + 2 > end) break;
      const count = view.getUint16(list, little);
      for (let i = 0, entry = list + 2; i < count && entry + 12 <= end; i++, entry += 12) {
        if (view.getUint16(entry, little) !== 0x0112) continue;
        const value = view.getUint16(entry + 8, little);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
    at += 2 + length;
  }
  return 1;
}

/** A JPG without its camera details, such as place, date and phone model. The picture itself isn't touched. */
export function withoutPhotoDetails(bytes: Uint8Array) {
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) {
    const next = at + 2 + (bytes[at + 2] << 8) + bytes[at + 3];
    // E1 holds EXIF and XMP, ED holds IPTC, FE holds comments.
    if (![0xe1, 0xed, 0xfe].includes(bytes[at + 1])) kept.push(bytes.subarray(at, next));
    at = next;
  }
  const size = kept.reduce((sum, part) => sum + part.length, 0) + Math.max(0, bytes.length - at);
  if (size >= bytes.length) return bytes;
  const result = new Uint8Array(size);
  let end = 0;
  for (const part of [...kept, bytes.subarray(at)]) {
    result.set(part, end);
    end += part.length;
  }
  return result;
}

/** How to place a stored picture so that it shows upright in a box of w by h. */
const PLACEMENT: ((w: number, h: number) => [number, number, number, number, number, number])[] = [
  (w, h) => [w, 0, 0, h, 0, 0],
  (w, h) => [-w, 0, 0, h, w, 0],
  (w, h) => [-w, 0, 0, -h, w, h],
  (w, h) => [w, 0, 0, -h, 0, h],
  (w, h) => [0, -h, -w, 0, w, h],
  (w, h) => [0, -h, w, 0, 0, h],
  (w, h) => [0, h, w, 0, 0, 0],
  (w, h) => [0, h, -w, 0, w, 0],
];

/** Stores a JPG or PNG in a document. `place` gives the matrix that shows it upright in a box of w by h. */
export async function embedPhoto(doc: PDFDocument, file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const orientation = isJpeg ? photoOrientation(bytes) : 1;
  const image = await (isJpeg ? doc.embedJpg(withoutPhotoDetails(bytes)) : doc.embedPng(bytes)).catch(() => {
    throw new PdfError(`${file.name} is damaged or isn't a JPG or PNG image.`);
  });
  const [width, height] = orientation > 4 ? [image.height, image.width] : [image.width, image.height];
  return { ref: image.ref, width, height, place: PLACEMENT[orientation - 1] };
}

export async function imagesToPdf(files: File[], { size, margin }: ImagePageOptions, { signal, onProgress }: WorkOptions = {}) {
  const steps = files.length + 1;
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const [index, file] of files.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: index, steps, label: `Adding image ${index + 1} of ${files.length}: ${file.name}` });
    const { ref, width, height, place } = await embedPhoto(doc, file);

    // "Fit" makes the page match the picture at 96 pixels per inch, the size browsers assume.
    const paper = PAGE_SIZES[size] ?? [width * 0.75 + margin * 2, height * 0.75 + margin * 2];
    const landscape = size !== "fit" && width > height;
    const page = doc.addPage(landscape ? [paper[1], paper[0]] : [paper[0], paper[1]]);
    const scale = Math.min((page.getWidth() - margin * 2) / width, (page.getHeight() - margin * 2) / height);
    const [w, h] = [width * scale, height * scale];
    const [a, b, c, d, e, f] = place(w, h);
    const [x, y] = [(page.getWidth() - w) / 2, (page.getHeight() - h) / 2];
    const key = page.node.newXObject("Image", ref);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a, b, c, d, e + x, f + y), drawObject(key), popGraphicsState());
  }
  signal?.throwIfAborted();
  onProgress?.({ step: files.length, steps, label: "Writing and checking the new PDF" });
  return savePdf(doc, signal);
}
