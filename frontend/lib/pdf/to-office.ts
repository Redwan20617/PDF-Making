import type { MadeOffice, ToOfficeOptions, ToOfficeTool } from "@/lib/office";
import type { Stage } from "@/lib/server-job";
import { BASE_PATH } from "@/lib/site";
import type { WorkOptions } from "./document";
import { PdfError } from "./error";

const PROBLEMS: Record<string, string> = {
  start: "The converter couldn't be loaded. Check your connection and try again.",
  no_text: "There's no text on these pages that can be used. They're pictures, such as a scan or photos. Open the file in OCR PDF first, then use the new file here.",
  unreadable_text: "This PDF doesn't say which letters its text is made of, so we'd get the wrong ones. If you have the original document, use that. Or use Bangla OCR or Image to Text, which read how the page looks.",
  missing_fonts: "This PDF uses Chinese, Japanese or Korean fonts that aren't stored in the file, so words would go missing. If you have the original document, save it as a PDF again with its fonts included.",
  no_tables: 'We didn\'t find a table on these pages. Choose "Tables and text" to get everything that\'s written there.',
  file_damaged: "This PDF is damaged and can't be read.",
  too_complex: "This file needs more memory than your browser allows. Choose fewer pages and try again.",
  failed: "Something went wrong with this file, so there is no new one. Your original isn't affected.",
};
const REFUSED = ["no_text", "unreadable_text", "missing_fonts", "no_tables", "file_damaged"]; // after these, the program can go on with another file
const TYPES = { "pdf-to-word": "wordprocessingml.document", "pdf-to-excel": "spreadsheetml.sheet", "pdf-to-powerpoint": "presentationml.presentation" };

let worker: Worker | undefined; // stays for the next file, because Python needs seconds to start
let idle: ReturnType<typeof setTimeout>;
const stop = () => {
  worker?.terminate();
  worker = undefined;
};

export async function pdfToOffice(tool: ToOfficeTool, file: File, { pages, text, sheets }: ToOfficeOptions, { signal, onProgress }: Required<WorkOptions>): Promise<MadeOffice & { blob: Blob }> {
  clearTimeout(idle);
  onProgress({ label: worker ? "Reading the file" : "Getting ready. First time: about 15 MB" });
  const python = (worker ??= new Worker(`${BASE_PATH}/python/worker.js`, { type: "module" }));
  try {
    return await new Promise((resolve, reject) => {
      const crash = (reason: unknown) => {
        stop();
        reject(reason);
      };
      signal.addEventListener("abort", () => crash(signal.reason));
      python.onerror = () => crash(new PdfError(PROBLEMS.start));
      python.onmessage = ({ data }: MessageEvent<{ progress?: Stage; error?: string; result?: MadeOffice; bytes?: Uint8Array<ArrayBuffer> }>) => {
        const { progress, error, result, bytes } = data;
        if (progress) onProgress(progress.stage === "reading" ? { step: progress.step, steps: progress.steps, label: `Working out page ${progress.step! + 1} of ${progress.steps}` } : { label: "Writing the new file" });
        else if (error) (REFUSED.includes(error) ? reject : crash)(new PdfError(PROBLEMS[error] ?? PROBLEMS.failed));
        else resolve({ ...result!, blob: new Blob([bytes!], { type: `application/vnd.openxmlformats-officedocument.${TYPES[tool]}` }) });
      };
      python.postMessage({ file, options: { kind: tool.replace("pdf-to-", ""), pages, tables_only: !text, one_sheet: sheets === "one" } });
    });
  } finally {
    idle = setTimeout(stop, 60_000);
  }
}
