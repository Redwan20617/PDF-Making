import { BASE_PATH } from "@/lib/site";
import { openPdf, type WorkOptions } from "./document";
import { PdfError } from "./error";

/** Its first lines say so, and how long it is. A file that was added to later is longer. */
const isLinear = async (file: Blob) => Number((await file.slice(0, 1024).text()).match(/\/Linearized\b[^>]*\/L\s+(\d+)/)?.[1]) === file.size;

/** Writes a PDF again with qpdf's `options`. `check` is an option that makes it look at the result. */
export function qpdf(bytes: Uint8Array<ArrayBuffer>, options: string[], signal?: AbortSignal, check?: string) {
  const worker = new Worker(`${BASE_PATH}/qpdf/worker.js`);
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
    worker.onerror = () => reject(new Error("The program that does this couldn't start."));
    worker.onmessage = ({ data: { bytes, error } }) => (error ? reject(new Error(error)) : resolve(bytes));
    worker.postMessage({ bytes, options, check });
  }).finally(() => worker.terminate());
}

const linearize = (bytes: Uint8Array<ArrayBuffer>, signal?: AbortSignal) => qpdf(bytes, ["--linearize"], signal, "--check-linearization");

/** Puts what the first page needs at the start of the file, and an index of the other pages after it, so that a browser can show pages before it has the whole file. */
export async function forWeb(file: File, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 3, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const pages = doc.getPageCount();
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 3, label: "Putting the first page first" });
  const made = await linearize(bytes, signal).catch(async () => {
    signal?.throwIfAborted();
    return linearize((await doc.save()) as Uint8Array<ArrayBuffer>, signal); // qpdf turns away files with small faults, so it gets a clean copy
  });
  onProgress?.({ step: 2, steps: 3, label: "Checking the new PDF" });
  const blob = new Blob([made], { type: "application/pdf" });
  if (!(await isLinear(blob)) || (await openPdf(new File([blob], file.name))).getPageCount() !== pages) throw new PdfError("The new file failed its final check, so it wasn't saved.");
  signal?.throwIfAborted();
  return { blob, pages, already: await isLinear(file) };
}
