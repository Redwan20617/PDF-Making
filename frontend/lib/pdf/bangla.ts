import { around } from "@/lib/editor";
import type { Cell } from "./read-page";

const CONSONANT = "\\u0995-\\u09b9\\u09ce\\u09dc\\u09dd\\u09df\\u09f0\\u09f1";
const BEFORE = /^[\u09bf\u09c7\u09c8]$/; // vowel signs that stand in front of the letter they follow in speech
const STRAY = new RegExp(`(?:^|[^${CONSONANT}\\u09bc])[\\u09bf\\u09c7\\u09c8](?=[${CONSONANT}])`);
const STARTS = new RegExp(`^[${CONSONANT}]`);
const ENDS = new RegExp(`[${CONSONANT}]\\u09bc?$`);

/** Some apps store Bangla letters in the order they're drawn. This puts them back in the order they're spoken and typed. */
export function spoken(cells: Cell[]) {
  if (!STRAY.test(cells.map(({ text }) => text).join(""))) return cells;
  const result: Cell[] = [];
  for (let i = 0; i < cells.length; i++) {
    let cell = cells[i];
    if (BEFORE.test(cell.text)) {
      let letters = "";
      let end = i + 1;
      while (end < cells.length && cells[end].piece !== undefined && ((!letters && STARTS.test(cells[end].text)) || letters.endsWith("\u09cd") || cells[end].text.startsWith("\u09cd"))) letters += cells[end++].text;
      const after = cells[end]?.text;
      const whole = cell.text === "\u09c7" && (after === "\u09be" ? "\u09cb" : after === "\u09d7" && "\u09cc");
      if (whole) end++;
      if (letters) {
        cell = { ...cell, text: letters + (whole || cell.text), box: around(cells.slice(i, end).map(({ box }) => box)) };
        i = end - 1;
      }
    } else if (cell.text === "\u09b0\u09cd" && ENDS.test(result.at(-1)?.text ?? "")) {
      const last = result.pop()!; // the mark for র above a letter is drawn after it
      cell = { ...last, text: cell.text + last.text };
    }
    result.push(cell);
  }
  return result;
}

const BROKEN = /(?<![\u0980-\u09ff])[\u0981-\u0983\u09bc\u09be-\u09cd\u09d7]|[\u09be-\u09cc][\u09be-\u09cc\u09cd]|[\u0980-\u09ff][!-&+<->[-`{-~0-9]+[\u0980-\u09ff]/;

/** Whether a page's Bangla can be what it shows. Many PDFs hold shapes with wrong letters behind them. The same rule as `readable` in backend/app/reader.py. */
export function makesSense(text: string) {
  const words = text.split(/\s+/).filter((word) => /[\u0980-\u09ff]/.test(word));
  const broken = words.filter((word) => BROKEN.test(word)).length;
  const short = words.filter((word) => word.replace(/[^\u0980-\u09ff]/g, "").length <= 2).length; // few real words are, but torn ones are
  return broken <= Math.max(1, 0.04 * words.length) && (words.length < 12 || short <= 0.3 * words.length);
}
