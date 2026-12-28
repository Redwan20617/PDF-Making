import { EncryptedPDFError, ParseSpeeds, PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream, type PDFObject } from "@cantoo/pdf-lib";
import "./decrypt-fix";
import { LockedError, PdfError, refuseOldBrowser } from "./error";

function hasPdfHeader(bytes: Uint8Array) {
  // Readers accept the marker anywhere in the first 1024 bytes, so we do too.
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export async function openPdf(file: File, password?: string) {
  refuseOldBrowser(); // here too, because most tools go on without pictures of the pages when openForDrawing() fails
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfHeader(bytes)) throw new PdfError("This isn't a PDF file.");
  const load = (key?: string) => PDFDocument.load(bytes, { parseSpeed: ParseSpeeds.Fast, updateMetadata: false, password: key });
  const isWrong = (error: unknown) => error instanceof Error && /password/i.test(error.message);
  try {
    // Older kinds of protection leave open how letters such as é or ক are written, so a password with those is also tried as UTF-8.
    const doc = await load(password).catch((error) => {
      if (!password || !isWrong(error)) throw error;
      return load(String.fromCharCode(...new TextEncoder().encode(password)));
    });
    if (doc.getPageCount() > 0) return doc;
  } catch (error) {
    if (error instanceof EncryptedPDFError) throw new LockedError(await load("").then(() => true, () => false));
    if (password !== undefined) {
      throw new PdfError(isWrong(error) ? "That password isn't right. Check it and try again." : "This PDF uses a kind of protection this tool can't open, or it's damaged.");
    }
    throw new PdfError("This PDF is damaged and can't be read.");
  }
  throw new PdfError("This PDF has no pages.");
}

/** Leave out `step` when there is nothing to measure. */
export type WorkProgress = { step?: number; steps?: number; label: string };
export type WorkOptions = { signal?: AbortSignal; onProgress?: (progress: WorkProgress) => void };

const isLocked = (bytes: Uint8Array) => PDFDocument.load(bytes, { parseSpeed: ParseSpeeds.Fast }).then(() => false, (error) => error instanceof EncryptedPDFError);

/** Never offer a download that hasn't been opened again and counted. With a password, also check that nobody gets in without it. */
export async function savePdf(doc: PDFDocument, signal?: AbortSignal, password?: string) {
  const pages = doc.getPageCount();
  const bytes = await doc.save();
  signal?.throwIfAborted();
  const check = await PDFDocument.load(bytes, { parseSpeed: ParseSpeeds.Fast, password });
  if (check.getPageCount() !== pages || (password !== undefined && !(await isLocked(bytes)))) throw new PdfError("The new file failed its final check, so it wasn't saved.");
  signal?.throwIfAborted();
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), pages };
}

/** Deletes everything that nothing in the document refers to, such as the contents of what was removed from it. */
export async function dropUnused(doc: PDFDocument) {
  await doc.flush(); // new pictures get their place in the file
  const { context } = doc;
  const used = new Set<PDFRef>();
  const queue: (PDFObject | undefined)[] = [context.trailerInfo.Root, context.trailerInfo.Info];
  while (queue.length) {
    const object = queue.pop();
    if (object instanceof PDFRef) {
      if (!used.has(object)) queue.push(context.lookup(object));
      used.add(object);
    } else if (object instanceof PDFArray) for (const item of object.asArray()) queue.push(item);
    else if (object instanceof PDFDict || object instanceof PDFStream) for (const [, value] of (object instanceof PDFStream ? object.dict : object).entries()) queue.push(value);
  }
  context.largestObjectNumber = 0; // the file states this number, so it must match what is left
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (used.has(ref)) context.largestObjectNumber = Math.max(context.largestObjectNumber, ref.objectNumber);
    else context.delete(ref);
  }
}

export type PdfInfo = { pages: number; hasForm: boolean; hasBookmarks: boolean; /** In its list of attachments. */ hasFiles: boolean };

export async function inspectPdf(file: File, password?: string): Promise<PdfInfo> {
  const doc = await openPdf(file, password);
  const names = doc.catalog.lookup(PDFName.of("Names"));
  return {
    pages: doc.getPageCount(),
    hasForm: doc.catalog.has(PDFName.of("AcroForm")) && doc.getForm().getFields().length > 0,
    hasBookmarks: doc.catalog.has(PDFName.of("Outlines")),
    hasFiles: names instanceof PDFDict && names.has(PDFName.of("EmbeddedFiles")),
  };
}
