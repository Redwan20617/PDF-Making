/** A problem with the visitor's file. The message is written for them to read. */
export class PdfError extends Error {}

/** The file needs a password. `restricted` files open without one, but their owner has limited what can be done with them. */
export class LockedError extends PdfError {
  constructor(readonly restricted: boolean) {
    super(`${restricted ? "This PDF has restrictions set by its owner." : "This PDF is password-protected."} Open it in Unlock PDF first, then use the new file here.`);
  }
}

export function explain(error: unknown, fallback: string) {
  if (error instanceof PdfError) return error.message;
  console.error(error); // unexpected, so leave something to trace it by
  return fallback;
}
