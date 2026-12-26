import { degrees, PDFDocument, PDFName, type PDFPage, type PDFRef } from "@cantoo/pdf-lib";
import { keepsEveryPage, type PageRef } from "@/lib/pages";
import { LIMITS } from "@/lib/limits";
import { copyPages, inherited } from "./copy-pages";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";
import { keepAnswers } from "./form";

/** Puts a document's pages in this order. pdf-lib's removePage and addPage can't rebuild the page tree reliably, so it becomes one flat list. */
export function orderPages(doc: PDFDocument, pages: PDFPage[]) {
  const root = doc.catalog.get(PDFName.of("Pages")) as PDFRef;
  for (const { node } of pages) {
    for (const [key, value] of inherited(node)) node.set(key, value!);
    node.setParent(root);
  }
  doc.catalog.Pages().set(PDFName.of("Kids"), doc.context.obj(pages.map(({ ref }) => ref)));
  doc.catalog.Pages().set(PDFName.of("Count"), doc.context.obj(pages.length));
}

/** The pages of `source` as described by `plan`. When none is left out, the original document is edited and everything else in it stays. */
export async function arrange(source: PDFDocument, plan: PageRef[]) {
  if (keepsEveryPage(plan, source.getPageCount())) {
    const pages = source.getPages();
    if (plan.some(({ page }, index) => page !== index)) orderPages(source, plan.map(({ page }) => pages[page!]));
    for (const { page, turn } of plan) if (turn) pages[page!].setRotation(degrees((pages[page!].getRotation().angle + turn) % 360));
    return { doc: source, leftovers: false };
  }
  await keepAnswers(source);
  const doc = await PDFDocument.create({ updateMetadata: false });
  return { doc, leftovers: copyPages(doc, source, plan) };
}

/** Reorders, turns, removes, repeats and inserts pages, as described by `plan`. */
export async function arrangePages(file: File, plan: PageRef[], { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Reading ${file.name}` });
  const source = await openPdf(file);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Writing and checking the new PDF" });
  const { doc, leftovers } = await arrange(source, plan);
  return { ...(await savePdf(doc, signal)), leftovers };
}

async function takePages(source: PDFDocument, pages: number[]) {
  const part = await PDFDocument.create({ updateMetadata: false });
  const leftovers = copyPages(part, source, pages.map((page) => ({ page })));
  return { part, leftovers };
}

/** Writes one new PDF for each group of pages. */
export async function splitPdf(file: File, groups: number[][], { signal, onProgress }: WorkOptions = {}) {
  const steps = groups.length + 1;
  onProgress?.({ step: 0, steps, label: `Reading ${file.name}` });
  const source = await openPdf(file);
  await keepAnswers(source);
  const results = [];
  for (const [index, pages] of groups.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: index + 1, steps, label: `Writing file ${index + 1} of ${groups.length}` });
    const { part, leftovers } = await takePages(source, pages);
    results.push({ ...(await savePdf(part, signal)), leftovers, from: pages });
  }
  return results;
}

/** Puts as many pages in each file as fit in `maxBytes`. A page too big to fit still gets a file of its own. */
export async function splitBySize(file: File, maxBytes: number, { signal, onProgress }: WorkOptions = {}) {
  const source = await openPdf(file);
  await keepAnswers(source);
  const steps = source.getPageCount();
  const results = [];
  for (let first = 0; first < steps; ) {
    if (results.length === LIMITS.splitFiles) throw new PdfError(`That makes more than ${LIMITS.splitFiles} files. Choose a larger size.`);
    onProgress?.({ step: first, steps, label: `Fitting page ${first + 1} of ${steps}` });
    const left = Array.from({ length: steps - first }, (_, i) => first + i);
    let best = await takePages(source, left.slice(0, 1));
    // Double the page count until it no longer fits, then close in on the exact number.
    let fits = 1;
    let tooMany = left.length + 1;
    while (tooMany - fits > 1) {
      signal?.throwIfAborted();
      const count = Math.min(fits * 2, Math.floor((fits + tooMany) / 2));
      const attempt = await takePages(source, left.slice(0, count));
      if ((await attempt.part.save()).byteLength <= maxBytes) [fits, best] = [count, attempt];
      else tooMany = count;
    }
    results.push({ ...(await savePdf(best.part, signal)), leftovers: best.leftovers, from: left.slice(0, fits) });
    first += fits;
  }
  return results;
}
