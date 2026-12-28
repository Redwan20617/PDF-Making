import { digits } from "./bangla";

/** One page of a new document: a page of the source (counted from 0), or null for a blank one. */
export type PageRef = { page: number | null; turn?: number; /** Only for a blank page. Without it, the page is as large as the one before it. */ size?: [number, number]; /** Keeps only its size and rotation. Links to it still work. */ bare?: boolean };

/** True when every page is used exactly once. Only then can bookmarks and form fields be kept. */
export const keepsEveryPage = (plan: PageRef[], pageCount: number) =>
  plan.length === pageCount && new Set(plan.map(({ page }) => page).filter((page) => page !== null)).size === pageCount;

const latinDigits = (text: string) => text.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6));

/**
 * Reads "1-3, 5" as groups of page numbers counted from 0: [[0, 1, 2], [4]].
 * Bangla digits work too. Returns a message for the visitor when it can't be read.
 */
export function parseRanges(text: string, pageCount: number): { groups: number[][]; error?: string } {
  const parts = latinDigits(text)
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const groups: number[][] = [];
  for (const part of parts) {
    const match = /^(\d{1,6})(?:\s*[-–—]\s*(\d{1,6}))?$/.exec(part);
    if (!match) return { groups: [], error: `“${part}” isn't a page or a range. Write it like 1-3, 5.` };
    const first = Number(match[1]);
    const last = Number(match[2] ?? match[1]);
    if (first < 1 || last > pageCount) return { groups: [], error: `This PDF has pages 1 to ${pageCount}.` };
    if (first > last) return { groups: [], error: `“${part}” goes backwards. Put the smaller number first.` };
    groups.push(Array.from({ length: last - first + 1 }, (_, i) => first - 1 + i));
  }
  return { groups };
}

/** The reverse, for people: [0, 1, 2, 4] becomes "1-3, 5". */
export function formatRanges(pages: Iterable<number>) {
  const runs: [number, number][] = [];
  for (const page of [...new Set(pages)].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run && run[1] === page - 1) run[1] = page;
    else runs.push([page, page]);
  }
  return digits(runs.map(([a, b]) => (a === b ? `${a + 1}` : `${a + 1}-${b + 1}`)).join(", "));
}

/** "page 2", or "pages 1-3, 5". */
export const namePages = (pages: number[]) => `${new Set(pages).size === 1 ? "page" : "pages"} ${formatRanges(pages)}`;

/** For programs: "1-3,5", also on the Bangla site. */
export const pageList = (pages: Iterable<number>) => latinDigits(formatRanges(pages)).replaceAll(" ", "");

/** Page numbers from 0, in groups of `size`. */
export const chunk = (pageCount: number, size: number) =>
  Array.from({ length: Math.ceil(pageCount / size) }, (_, i) => Array.from({ length: Math.min(size, pageCount - i * size) }, (_, j) => i * size + j));

/** Reads a typed number, in English or Bangla digits. NaN when it isn't one. */
export const readNumber = (text: string) => (text.trim() ? Number(latinDigits(text)) : NaN);
