import type { WorkOptions } from "./document";
import { openForDrawing } from "./preview";
import { turnsOf } from "./read-scan";

/** How far a page has to be turned to the right to be upright. `unknown` pages have no words that tell. */
export type Direction = { turn: number; unknown?: boolean };

const ENOUGH = 10; // letters. A page number alone doesn't tell

/** Which way up each page is. Text says so itself; the words on a scan have to be read. */
export async function directionsOf(file: File, { signal, onProgress }: Required<WorkOptions>): Promise<Direction[]> {
  const { doc, close } = await openForDrawing(file, undefined, { maxImageSize: 1 });
  const found: Direction[] = [];
  try {
    for (let step = 0; step < doc.numPages; step++) {
      signal.throwIfAborted();
      onProgress({ step, steps: doc.numPages, label: `Looking at page ${step + 1} of ${doc.numPages}` });
      const page = await doc.getPage(step + 1);
      const { items } = await page.getTextContent();
      const letters = [0, 0, 0, 0]; // written to the right, down, to the left and up, as the page is seen
      for (const item of items) {
        if (!("str" in item)) continue;
        const [a, b] = item.transform;
        letters[(Math.round((Math.atan2(-b, a) * 2) / Math.PI) + page.rotate / 90 + 8) % 4] += item.str.replace(/\s/g, "").length;
      }
      page.cleanup();
      const most = Math.max(...letters);
      const all = letters.reduce((sum, count) => sum + count);
      found.push(most >= ENOUGH && most > all * 0.6 ? { turn: (360 - letters.indexOf(most) * 90) % 360 } : { turn: 0, unknown: true });
    }
  } finally {
    close();
  }
  const scans = found.flatMap(({ unknown }, page) => (unknown ? [page] : []));
  if (!scans.length) return found;
  onProgress({ label: "Getting ready to read scans. The first time, this fetches up to 6 MB" });
  const turns = await turnsOf(file, scans, (step) => onProgress({ step, steps: scans.length, label: `Reading scan ${step + 1} of ${scans.length}` }), signal);
  turns.forEach((turn, i) => turn !== undefined && (found[scans[i]] = { turn }));
  return found;
}
