import { EncryptedPDFError, ParseSpeeds, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { PdfError } from "./error";


function hasPdfHeader(bytes: Uint8Array) {
  // Readers accept the marker anywhere in the first 1024 bytes, so we do too.
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export async function openPdf(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfHeader(bytes)) throw new PdfError("This isn't a PDF file.");
  try {
    const doc = await PDFDocument.load(bytes, { parseSpeed: ParseSpeeds.Fast, updateMetadata: false });
    if (doc.getPageCount() > 0) return doc;
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw new PdfError("This PDF is password-protected. Remove the password, then add it again.");
    }
    throw new PdfError("This PDF is damaged and can't be read.");
  }
  throw new PdfError("This PDF has no pages.");
}

export type WorkProgress = { step: number; steps: number; label: string };
export type WorkOptions = { signal?: AbortSignal; onProgress?: (progress: WorkProgress) => void };

/** Never offer a download that hasn't been opened again and counted. */
export async function savePdf(doc: PDFDocument, signal?: AbortSignal) {
  const pages = doc.getPageCount();
  const bytes = await doc.save();
  signal?.throwIfAborted();
  const check = await PDFDocument.load(bytes, { parseSpeed: ParseSpeeds.Fast });
  if (check.getPageCount() !== pages) throw new PdfError("The new file failed its final check, so it wasn't saved.");
  signal?.throwIfAborted();
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), pages };
}

export type PdfInfo = { pages: number; hasForm: boolean; hasBookmarks: boolean };

export async function inspectPdf(file: File): Promise<PdfInfo> {
  const doc = await openPdf(file);
  return {
    pages: doc.getPageCount(),
    hasForm: doc.catalog.has(PDFName.of("AcroForm")) && doc.getForm().getFields().length > 0,
    hasBookmarks: doc.catalog.has(PDFName.of("Outlines")),
  };
}
