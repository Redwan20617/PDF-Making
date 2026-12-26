import { PDFDocument, type PDFPage } from "@cantoo/pdf-lib";
import type { PageRef } from "@/lib/pages";
import { arrangePages, orderPages } from "./arrange";
import { copyPages } from "./copy-pages";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { keepAnswers } from "./form";

/** One page of the new file. `file` counts from 0, and isn't needed for a blank page. */
export type MergePage = PageRef & { file?: number };

/** Joins files, using every page in order unless `plan` says which pages to take, and where they go. */
// shortcut: runs on the page's main thread, move to a Web Worker if very large files make the page stutter.
export async function mergePdfs(files: File[], { signal, onProgress }: WorkOptions = {}, plan?: MergePage[]) {
  // A blank page takes its size from the page before it, so it belongs to that page's file.
  let last = plan?.find(({ page }) => page !== null)?.file ?? 0;
  const pages = plan?.map((item, place) => ({ ...item, place, file: (last = item.page === null ? last : item.file!) }));
  const used = files.map((file, index) => ({ file, refs: pages?.filter((item) => item.file === index) })).filter(({ refs }) => refs?.length !== 0);
  if (plan && used.length === 1) return arrangePages(used[0].file, plan, { signal, onProgress }); // may keep bookmarks and form fields

  const steps = used.length + 1;
  const merged = await PDFDocument.create({ updateMetadata: false });
  const order: PDFPage[] = [];
  let leftovers = false;
  for (const [index, { file, refs }] of used.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: index, steps, label: `Adding file ${index + 1} of ${used.length}: ${file.name}` });
    const source = await openPdf(file);
    await keepAnswers(source);
    const before = merged.getPageCount();
    // All of a file's pages are copied together, so that links between them keep working.
    leftovers = copyPages(merged, source, refs ?? source.getPageIndices().map((page) => ({ page }))) || leftovers;
    merged.getPages().slice(before).forEach((page, i) => (order[refs ? refs[i].place : before + i] = page));
  }
  signal?.throwIfAborted();
  onProgress?.({ step: used.length, steps, label: "Writing and checking the new PDF" });
  if (plan) orderPages(merged, order);
  return { ...(await savePdf(merged, signal)), leftovers };
}
