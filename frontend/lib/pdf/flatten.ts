import { PDFArray, PDFDict, PDFName, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { as, drawAfter, get, isSeen, keepAnswers, stamped, textOf, widgetsOf } from "./form";

const key = PDFName.of;
export type Flat = { fields: boolean; comments: boolean };

const kindOf = (dict: PDFDict) => textOf(dict.lookup(key("Subtype")));
/** Links, buttons, films and sounds do something, so they aren't comments. */
const OTHER = ["Link", "Widget", "Movie", "Sound", "Screen", "3D", "RichMedia", "PrinterMark", "TrapNet", "Watermark"];
const isComment = (dict?: PDFDict) => !!dict && !OTHER.includes(kindOf(dict));

/** Fields and comments on the pages. The window that a comment opens in isn't counted. */
export async function countLoose(file: File) {
  const doc = await openPdf(file);
  const comments = doc.getPages().flatMap(({ node }) => (get(node, "Annots", PDFArray)?.asArray() ?? []).map((one) => as(doc.context.lookup(one), PDFDict))).filter((one) => isComment(one) && kindOf(one!) !== "Popup");
  return { fields: widgetsOf(doc).filter(({ type }) => type !== "signature").length, comments: comments.length };
}

/** Draws every comment on its page and takes the comment itself away. */
function flattenComments(doc: PDFDocument) {
  let [kept, notes] = [0, 0];
  for (const page of doc.getPages()) {
    const list = get(page.node, "Annots", PDFArray)?.asArray() ?? [];
    let look = "";
    const rest = list.filter((entry): boolean => {
      const dict = as(doc.context.lookup(entry), PDFDict);
      if (!isComment(dict) || kindOf(dict!) === "Popup") return !isComment(dict);
      if (!isSeen(dict!)) return false;
      const drawn = stamped(page, dict!);
      // The words of a note, or those added to a highlight, only show when the comment is opened. Those of a text box are on the page.
      if (kindOf(dict!) !== "FreeText" && textOf(dict!.lookup(key("Contents"))).trim()) notes++;
      if (drawn === undefined) kept++;
      look += drawn ?? "";
      return drawn === undefined;
    });
    // A comment that stays keeps its window.
    const left = new Set<PDFObject | undefined>(rest.map((entry) => doc.context.lookup(entry)));
    const windows = list.filter((entry) => {
      const dict = as(doc.context.lookup(entry), PDFDict);
      return dict && kindOf(dict) === "Popup" && left.has(dict.lookup(key("Parent")));
    });
    if (rest.length + windows.length < list.length) page.node.set(key("Annots"), doc.context.obj([...rest, ...windows]));
    if (look) drawAfter(page, look);
  }
  return { kept, notes };
}

/** Makes answers and comments part of the pages. `kept` comments have no drawing in the file, so they stay as they are. `notes` had words that don't show on the page. */
export async function flattenPdf(file: File, { fields, comments }: Flat, { signal, onProgress }: WorkOptions = {}) {
  const steps = 3;
  onProgress?.({ step: 0, steps, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps, label: "Drawing it on the pages" });
  if (fields) await keepAnswers(doc);
  const result = comments ? flattenComments(doc) : { kept: 0, notes: 0 };
  await dropUnused(doc);
  signal?.throwIfAborted();
  onProgress?.({ step: 2, steps, label: "Checking the new PDF" });
  return { ...(await savePdf(doc, signal)), ...result };
}
