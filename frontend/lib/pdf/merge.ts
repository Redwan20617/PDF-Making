import { PDFDocument } from "@cantoo/pdf-lib";
import { copyPages } from "./copy-pages";
import { openPdf, savePdf, type WorkOptions } from "./document";

// shortcut: runs on the page's main thread, move to a Web Worker if very large files make the page stutter.
export async function mergePdfs(files: File[], { signal, onProgress }: WorkOptions = {}) {
  const steps = files.length + 1;
  const merged = await PDFDocument.create({ updateMetadata: false });
  for (const [index, file] of files.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: index, steps, label: `Adding file ${index + 1} of ${files.length}: ${file.name}` });
    const source = await openPdf(file);
    copyPages(merged, source, source.getPageIndices().map((page) => ({ page })));
  }
  signal?.throwIfAborted();
  onProgress?.({ step: files.length, steps, label: "Writing and checking the new PDF" });
  return savePdf(merged, signal);
}
