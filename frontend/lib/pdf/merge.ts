import { PDFDocument } from "@cantoo/pdf-lib";
import { openPdf, PdfError } from "./document";

export type MergeProgress = { step: number; steps: number; label: string };

// shortcut: runs on the page's main thread, move to a Web Worker if very large files make the page stutter.
export async function mergePdfs(
  files: File[],
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (progress: MergeProgress) => void } = {},
) {
  const steps = files.length + 1;
  const merged = await PDFDocument.create();

  for (const [index, file] of files.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: index, steps, label: `Adding file ${index + 1} of ${files.length}: ${file.name}` });
    const source = await openPdf(file);
    for (const page of await merged.copyPages(source, source.getPageIndices())) merged.addPage(page);
  }

  signal?.throwIfAborted();
  onProgress?.({ step: files.length, steps, label: "Writing and checking the new PDF" });
  const pages = merged.getPageCount();
  const bytes = await merged.save();
  signal?.throwIfAborted();

  // Never offer a download that has not been opened again and counted.
  const check = await PDFDocument.load(bytes);
  if (check.getPageCount() !== pages) throw new PdfError("The merged file failed its final check, so it wasn't saved.");
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), pages };
}
