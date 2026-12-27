import type { OcrOptions } from "./pdf/read-scan";
import type { WorkOptions } from "./pdf/document";
import { runOnServer } from "./server-job";

export type OfficeTool = "word-to-pdf" | "excel-to-pdf" | "powerpoint-to-pdf";
/** `fonts`: the ones the document names that our server doesn't have. `shrunk`: its pictures were too large together, so some were made smaller. */
export type FromOffice = { blob: Blob; size: number; pages: number; fonts: string[]; shrunk: boolean };

export const officeToPdf = (tool: OfficeTool, file: File, fit: boolean, work: Required<WorkOptions>): Promise<FromOffice> =>
  runOnServer<Omit<FromOffice, "blob">>(`${tool}?fit=${fit}`, file, work, {
    describe: ({ stage }) => ({ label: stage === "checking" ? "Checking the new PDF" : stage ? "Converting it to PDF" : "Reading the file" }),
  });

export type ToOfficeTool = "pdf-to-word" | "pdf-to-excel" | "pdf-to-powerpoint";
export type ToOfficeOptions = {
  /** Such as "1-3,7". Leave empty for all pages. */
  pages: string;
  /** Only for Excel: also take what isn't in a table, and give each page a sheet of its own. */
  text: boolean;
  sheets: "one" | "pages";
};
/** What's said about the new file. All page numbers are those of the PDF, counted from 1. */
export type MadeOffice = {
  size: number;
  pages: number;
  /** Pages placed as one picture, because there's no text on them that can be used. */
  pictures: number[];
  /** Scans with text that a scanner stored. */
  recognized: number[];
  /** Fonts we replaced with common ones. */
  fonts: string[];
  tables?: number;
  /** How many pages the new file takes when it's drawn. 0 when it was too large to draw. */
  preview: number;
};

/** PDF to Word runs in the browser, which can't draw the new file. */
export type MadeWord = Omit<MadeOffice, "size" | "preview">;

export const pdfToOffice = (tool: Exclude<ToOfficeTool, "pdf-to-word">, file: File, { pages, text, sheets }: ToOfficeOptions, preview: boolean, work: Required<WorkOptions>) =>
  runOnServer<MadeOffice>(`${tool}?${new URLSearchParams({ pages, text: String(text), sheets })}`, file, work, {
    describe: ({ stage, step = 0, steps }) =>
      stage === "reading" ? { step, steps, label: `Working out page ${step + 1} of ${steps}` } : { label: stage === "checking" ? "Opening the new file to check it" : stage ? "Writing the new file" : "Reading the file" },
    wantsPreview: (result) => preview && result.preview > 0,
  });

export type FromScanTool = "scanned-pdf-to-word" | "scanned-pdf-to-excel";
/** `unsure`: pages that were read, but probably with many mistakes. */
export type MadeFromScan = Omit<MadeOffice, "recognized"> & { unsure: number[] };

export const scanToOffice = (tool: FromScanTool, file: File, { language, pages, text, sheets }: ToOfficeOptions & Pick<OcrOptions, "language">, work: Required<WorkOptions>) =>
  runOnServer<MadeFromScan>(`${tool.replace("scanned-pdf", "scan")}?${new URLSearchParams({ language, pages, text: String(text), sheets })}`, file, work, {
    describe: ({ stage, step = 0, steps }) =>
      stage === "reading" ? { step, steps, label: `Reading page ${step + 1} of ${steps}` } : { label: stage === "checking" ? "Opening the new file to check it" : stage ? "Writing the new file" : "Opening the file" },
    wantsPreview: (result) => result.preview > 0,
  });

/** Old Bangla fonts that draw Bangla in place of English letters. Without the font, only the English letters are left. */
export const isBijoy = (font: string) => /(?<!O)MJ$|\bANSI$/i.test(font);
