import { openPdf, savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";

/** Encrypts with AES-256. The password isn't stored or logged anywhere. */
export async function protectPdf(file: File, password: string, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Encrypting and checking the new PDF" });
  try {
    doc.encrypt({ userPassword: password, ownerPassword: password });
  } catch (error) {
    if (error instanceof Error && error.message.includes("PDF/A")) throw new PdfError("This is a PDF/A archive file, and that standard doesn't allow passwords.");
    throw error;
  }
  return savePdf(doc, signal, password);
}

/** Saves a copy that opens without a password and has no restrictions. savePdf proves it, by opening it without one. */
export async function unlockPdf(file: File, password: string, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Opening ${file.name}` });
  const doc = await openPdf(file, password);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Writing and checking the new PDF" });
  return savePdf(doc, signal);
}
