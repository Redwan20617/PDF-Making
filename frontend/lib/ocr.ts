import type { WorkOptions } from "./pdf/document";
import { runOnServer } from "./server-job";

export type OcrOptions = {
  language: "both" | "bangla" | "english";
  /** Such as "1-3,7". Leave empty for all pages. */
  pages: string;
  /** Also read scans that hold text from an earlier reading, and replace it. */
  again: boolean;
};
/** What the server says about the new PDF. Each is a list of page numbers, counted from 1. */
export type Reading = {
  size: number;
  read: number[];
  /** Already had text. */
  kept: number[];
  /** No words were found. */
  empty: number[];
  /** Read, but probably with many mistakes. */
  unsure: number[];
  /** Read, but the page also holds text that says something else than it shows, as old Bangla fonts do. */
  wrong: number[];
};

/** Makes a searchable copy of a scan. `texts` has what was read on each page of `read`. */
export async function readScan(file: File, { language, pages, again }: OcrOptions, work: Required<WorkOptions>) {
  const { text, ...result } = await runOnServer<Reading>(`ocr-pdf?${new URLSearchParams({ language, pages, again: String(again) })}`, file, work, {
    describe: ({ stage, step = 0, steps }) =>
      stage === "reading" ? { step, steps, label: `Reading page ${step + 1} of ${steps}` } : { label: stage === "checking" ? "Checking the new PDF" : stage ? "Writing the new PDF" : "Opening the file" },
    wantsText: true,
  });
  return { ...result, texts: (await text!.text()).trimEnd().split("\f") };
}
