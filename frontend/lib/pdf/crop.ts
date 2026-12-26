import { apply } from "@/lib/editor";
import type { Margins } from "@/lib/margins";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { viewOf } from "./stamp";

/** The size of each page in points, as the visitor sees it. */
export const pageSizes = async (file: File) =>
  (await openPdf(file)).getPages().map((page): [number, number] => {
    const { width, height } = viewOf(page);
    return [width, height];
  });

/** Shows less of these pages. Margins are in points, and what they cut off is hidden, not deleted. */
export async function cropPdf(file: File, pages: number[], [top, right, bottom, left]: Margins, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Cropping and checking the new PDF" });
  for (const index of pages) {
    const page = doc.getPage(index);
    const { width, height, matrix } = viewOf(page);
    const [a, b] = [apply(matrix, [left, bottom]), apply(matrix, [width - right, height - top])];
    page.setCropBox(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  }
  return savePdf(doc, signal);
}
