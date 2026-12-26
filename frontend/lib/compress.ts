import type { WorkOptions } from "./pdf/document";
import { PdfError } from "./pdf/error";
import { runOnServer, type Stage } from "./server-job";

export type CompressOptions = { level: "light" | "balanced" | "strong" } | { level: "custom"; dpi: number; quality: number } | { level: "target"; target: number };
export type Compressed = {
  blob: Blob;
  original: number;
  size: number;
  /** The page with the largest changed picture, counted from 0. */
  page: number | null;
  /** Whether the size asked for was reached. Null when none was. */
  reached: boolean | null;
};

export function compressPdf(file: File, options: CompressOptions, work: Required<WorkOptions>): Promise<Compressed> {
  const query = new URLSearchParams(Object.entries(options).map(([key, value]) => [key, String(value)]));
  return runOnServer<Omit<Compressed, "blob"> & { smaller: boolean }>(`compress-pdf?${query}`, file, work, {
    describe,
    check({ smaller }) {
      if (!smaller) throw new PdfError("This setting can't make your PDF any smaller. Try a stronger one, or keep the file you have.");
    },
  });
}

function describe({ stage, step, steps, attempt = 1 }: Stage) {
  if (stage === "pictures" && step !== undefined && steps) return { step, steps, label: `${attempt > 1 ? `Try ${attempt}: ` : ""}Compressing picture ${step + 1} of ${steps}` };
  return { label: stage === "writing" ? "Writing the new PDF" : stage === "checking" ? "Comparing it with your original" : "Reading your PDF" };
}
