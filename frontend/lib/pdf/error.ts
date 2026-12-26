/** A problem with the visitor's file. The message is written for them to read. */
export class PdfError extends Error {}

export const explain = (error: unknown, fallback: string) => (error instanceof PdfError ? error.message : fallback);
