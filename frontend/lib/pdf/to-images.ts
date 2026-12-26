import type { WorkOptions } from "./document";
import { PdfError } from "./error";
import { drawPage, openForDrawing } from "./preview";

export const IMAGE_TYPES = { jpg: "image/jpeg", png: "image/png" };
export type ImageFormat = keyof typeof IMAGE_TYPES;

// iPhones refuse larger canvases and return an empty picture instead of an error.
const MAX_PIXELS = 16_000_000;

/** Draws the given pages (counted from 0) as pictures. `reduced` counts pages too big for the chosen detail. */
export async function pdfToImages(file: File, pages: number[], format: ImageFormat, dpi: number, { signal, onProgress }: WorkOptions = {}) {
  const { doc, close } = await openForDrawing(file);
  try {
    const images: { page: number; blob: Blob }[] = [];
    let reduced = 0;
    for (const [index, page] of pages.entries()) {
      signal?.throwIfAborted();
      onProgress?.({ step: index, steps: pages.length, label: `Drawing page ${index + 1} of ${pages.length}` });
      const canvas = await drawPage(doc, page, (width, height) => {
        const wanted = dpi / 72;
        const most = Math.sqrt(MAX_PIXELS / (width * height));
        if (wanted > most) reduced++;
        return Math.min(wanted, most);
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, IMAGE_TYPES[format], 0.92));
      canvas.width = canvas.height = 0; // Safari keeps canvas memory until this is done
      if (!blob?.size) throw new PdfError(`Page ${page + 1} couldn't be drawn. Try a lower level of detail.`);
      images.push({ page, blob });
    }
    return { images, reduced };
  } finally {
    close();
  }
}
