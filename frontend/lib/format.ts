import { digits, inBangla } from "./bangla";
import { BANGLA } from "./site";

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${digits(bytes)} B`;
  if (bytes < 1024 ** 2) return `${digits((bytes / 1024).toFixed(0))} KB`;
  return `${digits(Number((bytes / 1024 ** 2).toFixed(1)))} MB`;
}

/** "1 page", "3 pages". Bangla words that are counted have one form. */
export const plural = (n: number, word: string) => (BANGLA ? `${digits(n)}টি ${inBangla(word)}` : `${n} ${word}${n === 1 ? "" : "s"}`);

/** "Report.pdf" becomes "Report". */
export const baseName = (fileName: string) => fileName.replace(/\.[^.]+$/, "") || fileName;

/** Gives a number to names that are there already: "a.txt" and "a (2).txt". */
export function distinct(names: string[]) {
  const taken = new Set<string>();
  return names.map((name) => {
    let free = name;
    for (let i = 2; taken.has(free.toLowerCase()); i++) free = name.replace(/(\.[^.]*)?$/, ` (${i})$1`);
    taken.add(free.toLowerCase());
    return free;
  });
}
