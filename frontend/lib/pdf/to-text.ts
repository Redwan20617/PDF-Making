import { around, type Box } from "@/lib/editor";
import { openPdf, type WorkOptions } from "./document";
import { openForDrawing } from "./preview";
import { readPage, type Cell, type Fonts } from "./read-page";
import { viewOf } from "./stamp";

/** How letters look, and where they lead when they're clicked. */
export type Look = { bold?: boolean; italic?: boolean; url?: string };
export type Run = Look & { text: string };
/** A letter, with what stands between it and the one before. */
type Letter = { text: string; box: Box; gap: "" | " " | "\t"; look?: Look };
/** `first` is the width of its first word. A line that runs up or down the page is measured on its side. */
type Line = { text: string; runs: Run[]; box: Box; size: number; turned?: boolean; first: number };
/** A paragraph, or a line that was meant to end. */
export type Part = { text: string; runs: Run[]; box: Box; size: number; turned?: boolean };

export const LISTED = /^([•▪◦‣●○■□➢✓–—*·-]|[([]?([0-9০-৯]{1,3}|[a-zA-Z]|[ivxIVX]{1,5}|[ক-হ])[.)\]:]) /; // how an item of a list starts
const NO_SPACES = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/; // Chinese and Japanese
const FROM_RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/; // Arabic, Hebrew and the like
const BULLETS: Record<string, string> = { "\uf0b7": "•", "\uf0a7": "▪", "\uf0d8": "➢", "\uf0fc": "✓", "\uf0a8": "□" }; // from the fonts Symbol and Wingdings
const LOOSE = 2.3; // letter heights between two lines, a bit more than with double spacing
const middle = ({ y, h }: Box) => y + h / 2;
const level = (a: Box, b: Box) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) * 0.5;

/** Measured the way its text runs: on its side for text that runs up or down the page. */
const along = ({ box, box: { x, y, w, h }, turned }: Cell) => (turned ? { x: y, y: x, w: h, h: w } : box);

/** One letter with the meaning it has: "fi" for a joined ﬁ, and nothing for a symbol that only its own font knows. */
const clean = (text: string) =>
  text
    .replace(/[\ufb00-\ufb06\ufb50-\ufdff\ufe70-\ufefc]/g, (letter) => letter.normalize("NFKC"))
    .replace(/[\ue000-\uf8ff]/g, (letter) => BULLETS[letter] ?? "")
    .replace(/\s/g, " ");

/** Puts each answer of a form next to its label: the words to its left, or else those above it. In the file, answers come last. */
function placeAnswers(cells: Cell[]) {
  const placed = cells.filter(({ field }) => field === undefined);
  for (const answer of Map.groupBy(cells.filter(({ field }) => field !== undefined), ({ field }) => field).values()) {
    const box = around(answer.map(along));
    const { turned } = answer[0];
    const tick = !answer.some(({ text }) => /[\p{L}\p{N}]/u.test(text)); // it stands before its label
    let [label, close] = [placed.length, Infinity];
    placed.forEach((cell, index) => {
      if (cell.piece === undefined || cell.field !== undefined || cell.turned !== turned || !cell.text.trim()) return;
      const { x, y, w, h } = along(cell);
      const [left, right, above] = [box.x - x - w, x - box.x - box.w, box.y - y - h];
      let far = Infinity;
      if (!level({ x, y, w, h }, box)) far = left < 0 && right < 0 && above > -h / 2 && above < h * 2 ? h * 8 + above : Infinity;
      else if (tick && right > -h / 2 && right < h * 3) far = right - h * 3;
      else if (left > -h / 2) far = Math.max(0, left);
      if (far < Infinity && far <= close) [label, close] = [index, far];
    });
    if (label < placed.length && close >= 0) {
      let last = along(placed[label++]);
      for (let i = label; i < placed.length; i++) {
        if (placed[i].piece === undefined) continue;
        const box = along(placed[i]);
        if (placed[i].turned !== turned || !level(last, box) || Math.abs(box.x - last.x - last.w) > box.h) break;
        [last, label] = [box, i + 1]; // the rest of the label
      }
    }
    placed.splice(label, 0, ...answer);
  }
  return placed;
}

const kindOf = (text: string) => (/\p{N}/u.test(text) ? "l" : FROM_RIGHT.test(text) ? "r" : /\p{L}/u.test(text) ? "l" : "-");

/** A line's letters as text. Arabic and Hebrew are often stored from left to right, as they stand on the page, so they're turned around. */
function written(letters: Letter[]) {
  const parts = letters.flatMap(({ gap, text }) => [gap, text]);
  const right = letters.filter(({ text }) => kindOf(text) === "r");
  if (!right.length || right[0].box.x >= right.at(-1)!.box.x) return parts.join("");
  const kinds = parts.map(kindOf);
  const mostly = right.length > letters.filter(({ text }) => kindOf(text) === "l" && !/\p{N}/u.test(text)).length;
  if (mostly) [parts, kinds].forEach((list) => list.reverse());
  for (const { 0: run, index } of kinds.join("").matchAll(mostly ? /l(?:[l-]*l)?/g : /r(?:[r-]*r)?/g)) parts.splice(index, run.length, ...parts.slice(index, index + run.length).reverse());
  return parts.join("");
}

/** Adds words to a text that keeps its look. */
export function addRuns(runs: Run[], more: Run[]) {
  for (const run of more) {
    const last = runs.at(-1);
    if (last && ((!last.bold === !run.bold && !last.italic === !run.italic) || !run.text.trim()) && last.url === run.url) last.text += run.text;
    else runs.push({ ...run });
  }
}

/** The same words as `written`, with their look. Text from right to left has one look for each line. */
function looksOf(letters: Letter[], text: string) {
  const runs: Run[] = [];
  if (letters.some(({ text }) => kindOf(text) === "r")) return [{ ...letters[0].look, text }];
  letters.forEach(({ gap, text, look }, i) => {
    if (i && gap) addRuns(runs, [{ ...(letters[i - 1].look?.url === look?.url ? look : { ...look, url: undefined }), text: gap }]);
    addRuns(runs, [{ ...look, text }]);
  });
  return runs;
}

/** Puts letters side by side into lines, in the order of the file. That's nearly always the order a person reads them in. */
function linesOf(cells: Cell[], [width, height]: [number, number], lookOf?: (cell: Cell) => Look) {
  const lines: { letters: Letter[]; turned?: boolean }[] = [];
  const seen = new Map<string, Box[]>();
  let space = 0; // 1 for a gap, 2 when the file has a real space there
  let field: number | undefined;
  for (const cell of placeAnswers(cells)) {
    const { x, y, w, h } = cell.box;
    const text = clean(cell.text);
    if (cell.piece === undefined || !text.trim()) {
      if (cell.piece === undefined) space ||= 1;
      else if (text) space = 2;
      continue;
    }
    if (cell.field !== field) space ||= 1;
    field = cell.field;
    const places = seen.get(text) ?? [];
    const again = places.some((box) => Math.abs(box.x - x) < h * 0.1 && Math.abs(box.y - y) < h * 0.1); // drawn twice, to look bold
    if (again || x + w / 2 < 0 || y + h / 2 < 0 || x + w / 2 > width || y + h / 2 > height) continue; // or cut off the page
    seen.set(text, [...places, cell.box]);
    const box = along(cell);
    const line = lines.at(-1);
    const last = line?.letters.at(-1)?.box;
    if (last && line!.turned === cell.turned && level(last, box) && (cell.turned || box.x > last.x - box.h * 2)) {
      const gap = Math.max(box.x - last.x - last.w, last.x - box.x - box.w);
      line!.letters.push({ text, box, gap: gap > box.h * (space || 1) ? "\t" : space ? " " : "", look: lookOf?.(cell) });
    } else lines.push({ letters: [{ text, box, gap: "", look: lookOf?.(cell) }], turned: cell.turned });
    space = 0;
  }
  return lines.map(({ letters, turned }): Line => {
    const heights = letters.map(({ box }) => box.h).sort((a, b) => a - b);
    const word = letters.findIndex(({ gap, text }, i) => i && (gap || NO_SPACES.test(text)));
    const text = written(letters).trim();
    return {
      text,
      runs: lookOf ? looksOf(letters, text) : [],
      box: around(letters.map(({ box }) => box)),
      size: heights[heights.length >> 1],
      first: around(letters.slice(0, word < 0 ? undefined : word).map(({ box }) => box)).w,
      turned,
    };
  });
}

/** The paragraphs of a page, with their lines joined. Those that stand close together, such as the lines of an address, are in one group. */
export function partsOf(cells: Cell[], size: [number, number], lookOf?: (cell: Cell) => Look) {
  const lines = linesOf(cells, size, lookOf);
  /** How far each line is above the next one, in letter heights. Endless when they can't be of one paragraph. */
  const steps = lines.map((line, i) => {
    const next = lines[i + 1];
    if (!next || next.turned !== line.turned || Math.abs(next.size - line.size) > line.size * 0.1) return Infinity;
    const step = (middle(next.box) - middle(line.box)) / line.size;
    const over = next.box.x < line.box.x + line.box.w && line.box.x < next.box.x + next.box.w;
    return over && step > 0.6 ? step : Infinity;
  });
  const usual = steps.filter((step) => step < LOOSE).sort((a, b) => a - b);
  const most = 1.22 * (usual[Math.floor(usual.length / 10)] ?? 0);

  const groups: Part[][] = [];
  for (let start = 0, end; start < lines.length; start = end) {
    end = start + 1;
    while (end < lines.length && steps[end - 1] <= (lines[end - 1].text.includes("\t") && lines[end].text.includes("\t") ? LOOSE : most)) end++; // rows of a table can stand far apart
    const block = lines.slice(start, end);
    const parts: Part[] = [];
    let ends = true;
    block.forEach((line, i) => {
      const { text, runs, box, size, turned } = line;
      const part = parts.at(-1);
      if (ends || !part) parts.push({ text, runs, box, size, turned });
      else {
        part.box = around([part.box, box]);
        const divided = /\p{Ll}[-\u2010]$/u.test(part.text) && /^\p{Ll}/u.test(text);
        const gap = divided || (NO_SPACES.test(part.text.at(-1)!) && NO_SPACES.test(text[0])) ? "" : " ";
        const last = part.runs.at(-1);
        if (divided) {
          part.text = part.text.slice(0, -1);
          if (last) last.text = last.text.slice(0, -1);
        }
        part.text += gap + text;
        if (gap && last) addRuns(part.runs, [{ ...last, url: last.url === runs[0]?.url ? last.url : undefined, text: gap }]);
        addRuns(part.runs, runs);
      }
      const next = block[i + 1];
      if (!next) return;
      const edge = line.box.x + line.box.w;
      // Beside a picture the column is narrower than the rest of the block. Then its lines end at the same edge, or in the middle of a sentence.
      const full = block.slice(Math.max(0, i - 2), i + 3).filter(({ box }) => Math.abs(box.x + box.w - edge) < line.size * 0.3).length > 2;
      const { x, w } = around((/^\p{Ll}/u.test(next.text) ? block.slice(i, i + 3) : block).map(({ box }) => box));
      ends =
        (!full && edge + line.size * 0.25 + next.first < x + w) || // the next word had room, so the line was meant to end
        Math.min(w, line.box.w) < line.size * 8 || // an address, a list of names
        /\t/.test(line.text + next.text) || // columns of a table
        LISTED.test(next.text) ||
        (next.box.x > line.box.x + line.size && !LISTED.test(line.text));
    });
    groups.push(parts);
  }
  return groups;
}

/** The text of one page. */
export const textOf = (cells: Cell[], size: [number, number]) => partsOf(cells, size).map((parts) => parts.map(({ text }) => text).join("\n")).join("\n\n");

/** All pages count from 1. `read` are the ones of `texts`, `empty` ones have no text, and `wrong` ones store other letters than the ones that show. */
export type TextRead = { read: number[]; texts: string[]; empty: number[]; wrong: number[] };

/** What's written on these pages, counted from 0. */
export async function pdfToText(file: File, pages: number[], { signal, onProgress }: WorkOptions = {}): Promise<TextRead> {
  const doc = await openPdf(file);
  const { doc: shown, close } = await openForDrawing(file, undefined, { maxImageSize: 1 }); // pictures are skipped
  try {
    const fonts: Fonts = new Map();
    const result: TextRead = { read: [], texts: [], empty: [], wrong: [] };
    for (const [step, page] of pages.entries()) {
      signal?.throwIfAborted();
      onProgress?.({ step, steps: pages.length, label: `Reading page ${step + 1} of ${pages.length}` });
      const { width, height } = viewOf(doc.getPage(page));
      const { cells, unclear } = await readPage(await shown.getPage(page + 1), doc, page, fonts, "fields");
      const text = textOf(cells, [width, height]);
      if (!text) {
        result.empty.push(page + 1);
        continue;
      }
      if (unclear === "wrong") result.wrong.push(page + 1);
      result.read.push(page + 1);
      result.texts.push(text);
    }
    return result;
  } finally {
    close();
  }
}
