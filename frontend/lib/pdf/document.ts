import { EncryptedPDFError, ParseSpeeds, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import "./decrypt-fix";
import { LockedError, PdfError } from "./error";

function hasPdfHeader(bytes: Uint8Array) {
  // Readers accept the marker anywhere in the first 1024 bytes, so we do too.
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export async function openPdf(file: File, password?: string) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfHeader(bytes)) throw new PdfError("This isn't a PDF file.");
  const load = (key?: string) => PDFDocument.load(bytes, { parseSpeed: ParseSpeeds.Fast, updateMetadata: false, password: key });
  try {
    const doc = await load(password);
    if (doc.getPageCount() > 0) return doc;
  } catch (error) {
    if (error instanceof EncryptedPDFError) throw new LockedError(await load("").then(() => true, () => false));
    if (password !== undefined) {
      const wrong = error instanceof Error && /password/i.test(error.message);
      throw new PdfError(wrong ? "That password isn't right. Check it and try again." : "This PDF uses a kind of protection this tool can't open, or it's damaged.");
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

export type PdfInfo = { pages: number; hasForm: boolean; hasBookmarks: boolean };

export async function inspectPdf(file: File, password?: string): Promise<PdfInfo> {
  const doc = await openPdf(file, password);
  return {
    pages: doc.getPageCount(),
    hasForm: doc.catalog.has(PDFName.of("AcroForm")) && doc.getForm().getFields().length > 0,
    hasBookmarks: doc.catalog.has(PDFName.of("Outlines")),
  };
}
