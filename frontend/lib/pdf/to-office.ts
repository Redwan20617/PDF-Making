import type { FromScanTool, MadeOffice, ToOfficeOptions, ToOfficeTool } from "@/lib/office";
import type { Stage } from "@/lib/server-job";
import { BASE_PATH } from "@/lib/site";
import type { WorkOptions } from "./document";
import { PdfError } from "./error";
import type { OcrOptions } from "./read-scan";

const PROBLEMS: Record<string, string> = {
  start: "The converter couldn't be loaded. Check your connection and try again.",
  no_text: "There's no text on these pages that can be used. They're pictures, such as a scan or photos.",
  nothing_read: "We couldn't read any words on these pages. They may be blank, too blurry or handwritten. A sharper scan can help.",
  unreadable_text: "This PDF doesn't say which letters its text is made of, so we'd get the wrong ones. If you have the original document, use that. Or use Bangla OCR or Image to Text, which read how the page looks.",
  missing_fonts: "This PDF uses Chinese, Japanese or Korean fonts that aren't stored in the file, so words would go missing. If you have the original document, save it as a PDF again with its fonts included.",
  no_tables: 'We didn\'t find a table on these pages. Choose "Tables and text" to get everything that\'s written there.',
  file_damaged: "This PDF is damaged and can't be read.",
  too_complex: "This file needs more memory than your browser allows. Choose fewer pages and try again.",
  failed: "Something went wrong with this file, so there is no new one. Your original isn't affected.",
};
const SCANS = {
  word: "Use Scanned PDF to Word instead.",
  excel: "Use Scanned PDF to Excel instead.",
  powerpoint: "Open the file in OCR PDF first, then use the new file here.",
};
const REFUSED = ["no_text", "nothing_read", "unreadable_text", "missing_fonts", "no_tables", "file_damaged"]; // after these, the program can go on with another file
const TYPES = { word: "wordprocessingml.document", excel: "spreadsheetml.sheet", powerpoint: "presentationml.presentation" };

let worker: Worker | undefined; // stays for the next file, because Python needs seconds to start
let idle: ReturnType<typeof setTimeout>;
const stop = () => {
  worker?.terminate();
  worker = undefined;
};

const describe = ({ stage, step, steps }: Stage, scan: boolean) => {
  if (steps === undefined) return { label: "Writing the new file" };
  return { step, steps, label: stage === "writing" ? `Writing page ${step! + 1} of ${steps}` : `${scan ? "Reading" : "Working out"} page ${step! + 1} of ${steps}` };
};

/** `language`: read the words from how the pages look, for scans and photos. */
export async function toOffice<Made = MadeOffice>(
  tool: ToOfficeTool | FromScanTool,
  file: File,
  { pages, text, sheets, language }: ToOfficeOptions & Partial<Pick<OcrOptions, "language">>,
  { signal, onProgress }: Required<WorkOptions>,
): Promise<Made & { blob: Blob }> {
  const kind = tool.split("-to-")[1] as keyof typeof TYPES;
  clearTimeout(idle);
  onProgress({ label: worker ? "Opening the file" : `Getting ready. First time: about ${language ? 21 : 15} MB` });
  const python = (worker ??= new Worker(`${BASE_PATH}/python/worker.js`, { type: "module" }));
  try {
    return await new Promise((resolve, reject) => {
      const crash = (reason: unknown) => {
        stop();
        reject(reason);
      };
      signal.addEventListener("abort", () => crash(signal.reason));
      python.onerror = () => crash(new PdfError(PROBLEMS.start));
      python.onmessage = ({ data }: MessageEvent<{ progress?: Stage; error?: string; result?: Made; bytes?: Uint8Array<ArrayBuffer> }>) => {
        const { progress, error, result, bytes } = data;
        if (progress) onProgress(describe(progress, !!language));
        else if (error) (REFUSED.includes(error) ? reject : crash)(new PdfError(`${PROBLEMS[error] ?? PROBLEMS.failed}${error === "no_text" ? ` ${SCANS[kind]}` : ""}`));
        else resolve({ ...result!, blob: new Blob([bytes!], { type: `application/vnd.openxmlformats-officedocument.${TYPES[kind]}` }) });
      };
      python.postMessage({ file, options: { kind, pages, language, tables_only: !text, one_sheet: sheets === "one" } });
    });
  } finally {
    idle = setTimeout(stop, 60_000);
  }
}
