/** A problem with the visitor's file. The message is written for them to read. */
export class PdfError extends Error {}

/** The file needs a password. `restricted` files open without one, but their owner has limited what can be done with them. */
export class LockedError extends PdfError {
  constructor(readonly restricted: boolean) {
    super(`${restricted ? "This PDF has restrictions set by its owner." : "This PDF is password-protected."} Open it in Unlock PDF first, then use the new file here.`);
  }
}

const TOO_OLD = "This browser is too old for this tool. Update it, or try another one.";

/** PDF.js needs both, so a browser from early 2024 or later. Without the second it raises no error, and draws blank pages. */
const isTooOld = () => !("withResolvers" in Promise && "transferToFixedLength" in ArrayBuffer.prototype);

/** Call this before opening a file whose pages will be shown. */
export function refuseOldBrowser() {
  if (isTooOld()) throw new PdfError(TOO_OLD);
}

export function explain(error: unknown, fallback: string) {
  if (error instanceof PdfError) return error.message;
  console.error(error); // unexpected, so leave something to trace it by
  if (isTooOld()) return TOO_OLD;
  // The connection dropped, or a new version of the site has replaced the files that this page asks for.
  if (error instanceof Error && (error.name === "ChunkLoadError" || /imported module|failed to fetch|load failed|networkerror/i.test(error.message))) {
    return "A part of this tool couldn't be loaded. Check your connection, then reload this page and try again.";
  }
  return fallback;
}
