import type { MadeWord } from "@/lib/office";
import type { Stage } from "@/lib/server-job";
import { BASE_PATH } from "@/lib/site";
import type { WorkOptions } from "./document";
import { PdfError } from "./error";

const PROBLEMS: Record<string, string> = {
  start: "The converter couldn't be loaded. Check your connection and try again.",
  no_text: "There's no text on these pages that can be used. They're pictures, such as a scan or photos. Open the file in OCR PDF first, then use the new file here.",
  unreadable_text: "This PDF doesn't say which letters its text is made of, so we'd get the wrong ones. If you have the original document, use that. Or use Bangla OCR or Image to Text, which read how the page looks.",
  missing_fonts: "This PDF uses Chinese, Japanese or Korean fonts that aren't stored in the file, so words would go missing. If you have the original document, save it as a PDF again with its fonts included.",
  file_damaged: "This PDF is damaged and can't be read.",
  too_complex: "This file needs more memory than your browser allows. Choose fewer pages and try again.",
  failed: "Something went wrong with this file, so there is no new one. Your original isn't affected.",
};
const REFUSED = ["no_text", "unreadable_text", "missing_fonts", "file_damaged"]; // after these, the program can go on with another file
const TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

let worker: Worker | undefined; // stays for the next file, because Python needs seconds to start
let idle: ReturnType<typeof setTimeout>;
const stop = () => {
  worker?.terminate();
  worker = undefined;
};

/** Makes a Word file of the chosen pages, such as "1-3,7", or all of them. */
export async function pdfToWord(file: File, pages: string, { signal, onProgress }: Required<WorkOptions>): Promise<MadeWord & { blob: Blob }> {
  clearTimeout(idle);
  onProgress({ label: worker ? "Reading the file" : "Getting ready. First time: about 15 MB" });
  const python = (worker ??= new Worker(`${BASE_PATH}/word/worker.js`, { type: "module" }));
  try {
    return await new Promise((resolve, reject) => {
      const crash = (reason: unknown) => {
        stop();
        reject(reason);
      };
      signal.addEventListener("abort", () => crash(signal.reason));
      python.onerror = () => crash(new PdfError(PROBLEMS.start));
      python.onmessage = ({ data }: MessageEvent<{ progress?: Stage; error?: string; result?: MadeWord; bytes?: Uint8Array<ArrayBuffer> }>) => {
        const { progress, error, result, bytes } = data;
        if (progress) onProgress(progress.stage === "reading" ? { step: progress.step, steps: progress.steps, label: `Working out page ${progress.step! + 1} of ${progress.steps}` } : { label: "Writing the new file" });
        else if (error) (REFUSED.includes(error) ? reject : crash)(new PdfError(PROBLEMS[error] ?? PROBLEMS.failed));
        else resolve({ ...result!, blob: new Blob([bytes!], { type: TYPE }) });
      };
      python.postMessage({ file, pages });
    });
  } finally {
    idle = setTimeout(stop, 60_000);
  }
}
