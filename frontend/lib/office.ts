import type { WorkOptions } from "./pdf/document";
import { runOnServer } from "./server-job";

export type OfficeTool = "word-to-pdf" | "excel-to-pdf" | "powerpoint-to-pdf";
/** `fonts`: the ones the document names that our server doesn't have. */
export type FromOffice = { blob: Blob; size: number; pages: number; fonts: string[] };

export const officeToPdf = (tool: OfficeTool, file: File, fit: boolean, work: Required<WorkOptions>): Promise<FromOffice> =>
  runOnServer<Omit<FromOffice, "blob">>(`${tool}?fit=${fit}`, file, work, {
    describe: ({ stage }) => ({ label: stage === "checking" ? "Checking the new PDF" : stage ? "Converting it to PDF" : "Reading the file" }),
  });

/** Old Bangla fonts that draw Bangla in place of English letters. Without the font, only the English letters are left. */
export const isBijoy = (font: string) => /(?<!O)MJ$|\bANSI$/i.test(font);
