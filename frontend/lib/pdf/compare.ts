import { diff } from "@/lib/diff";
import { around, type Box, type Item, type Sheet } from "@/lib/editor";
import { openPdf, type WorkOptions } from "./document";
import { editPdf } from "./edit";
import { drawPage, openForDrawing } from "./preview";
import { readPage, type Fonts } from "./read-page";
import { viewOf } from "./stamp";

type Word = { text: string; /** What's compared: a word broken over two lines is the same as a whole one. */ key: string; page: number; boxes: Box[] };
/** `page` is the one in the new version, counted from 0. `look`: its words are the same, but something else isn't. */
export type Found = { kind: "added" | "removed" | "changed" | "look"; page: number; before: string; after: string };

const COLORS = { added: "#86efac", changed: "#fde047", removed: "#f87171", look: "#2563eb" };
const lineEnds = (a: Box, b: Box) => b.y > a.y + a.h * 0.5 || b.x < a.x;

/** Every word of a PDF, in the order of the file, with its place. */
async function readWords(file: File, name: string, before: number, all: number | undefined, { signal, onProgress }: WorkOptions) {
  const doc = await openPdf(file);
  const { doc: shown, close } = await openForDrawing(file);
  const count = doc.getPageCount();
  const words: Word[] = [];
  const fonts: Fonts = new Map();
  const wrong: number[] = [];
  for (let page = 0; page < count; page++) {
    signal?.throwIfAborted();
    onProgress?.({ step: before + page, steps: (all ?? count * 2) + 1, label: `Reading page ${page + 1} of the ${name} version` });
    const { cells, unclear } = await readPage(await shown.getPage(page + 1), doc, page, fonts, "fields");
    if (unclear === "wrong") wrong.push(page);
    let word: Word | undefined;
    for (const { text, box, piece } of cells) {
      for (const part of text.replace(/[\ufb00-\ufb06]/g, (letter) => letter.normalize("NFKC")).split(/(\s+)/)) {
        if (!part) continue;
        if (piece === undefined || !part.trim()) {
          if (!word || !/[^\s-][-\u00ad\u2010]$/.test(word.text)) word = undefined;
          continue;
        }
        if (word && /[-\u00ad\u2010]$/.test(word.text) && !lineEnds(word.boxes.at(-1)!, box) && box.x > word.boxes.at(-1)!.x + word.boxes.at(-1)!.w + box.h * 0.15) word = undefined; // a dash, not a broken word
        if (!word) words.push((word = { text: "", key: "", page, boxes: [] }));
        word.text += part;
        const last = word.boxes.at(-1);
        if (last && !lineEnds(last, box)) word.boxes[word.boxes.length - 1] = around([last, box]);
        else word.boxes.push(box);
      }
    }
  }
  for (const word of words) word.key = word.text.normalize("NFC").replace(/[-\u00ad\u2010]/g, "") || word.text;
  return { doc, shown, close, words, count, wrong };
}
type Version = Awaited<ReturnType<typeof readWords>>;

/** The smallest box around everything that's drawn differently on two pages. */
async function differs(a: Version, b: Version, from: number, to: number): Promise<Box | undefined> {
  const { width, height } = viewOf(b.doc.getPage(to));
  const old = viewOf(a.doc.getPage(from));
  if (Math.abs(old.width - width) > 1 || Math.abs(old.height - height) > 1) return { x: 0, y: 0, w: width, h: height };
  const [one, two] = await Promise.all([drawPage(a.shown, from, (w) => 600 / w), drawPage(b.shown, to, (w) => 600 / w)]);
  const [first, second] = [one, two].map((canvas) => canvas.getContext("2d")!.getImageData(0, 0, two.width, two.height).data);
  let [left, top, right, bottom, count] = [Infinity, Infinity, -1, -1, 0];
  for (let i = 0; i < second.length; i += 4) {
    if (Math.max(Math.abs(first[i] - second[i]), Math.abs(first[i + 1] - second[i + 1]), Math.abs(first[i + 2] - second[i + 2])) < 48) continue;
    const [x, y] = [(i / 4) % two.width, Math.floor(i / 4 / two.width)];
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    count++;
  }
  if (count < 12) return undefined; // a few edges of letters
  const scale = width / two.width;
  return { x: left * scale - 3, y: top * scale - 3, w: (right - left) * scale + 6, h: (bottom - top) * scale + 6 };
}

/** Whether the same words also stand in the same places. If the text moved, everything looks different, which says nothing. */
const unmoved = (old: Word[], now: Word[]) => old.every(({ boxes: [a] }, i) => Math.abs(a.x - now[i].boxes[0].x) < 2 && Math.abs(a.y - now[i].boxes[0].y) < 2);

/** Finds what changed between two versions of a PDF, and marks it with comments in a copy of the new one. */
export async function comparePdfs(before: File, after: File, work: WorkOptions = {}) {
  const { signal, onProgress } = work;
  const open: Version[] = [];
  try {
    const [oldPages, newPages] = (await Promise.all([openPdf(before), openPdf(after)])).map((doc) => doc.getPageCount());
    const all = oldPages + newPages;
    const a = await readWords(before, "older", 0, all, work);
    open.push(a);
    const b = await readWords(after, "newer", oldPages, all, work);
    open.push(b);
    const changes = diff(a.words.map(({ key }) => key), b.words.map(({ key }) => key));
    const items: Item[] = [];
    const found: Found[] = [];
    const add = (page: number, item: object) => items.push({ id: items.length + 1, sheet: page + 1, turn: 0, ...item } as Item);
    const say = (words: Word[]) => words.map(({ text }) => text).join(" ");

    const touched = [new Set<number>(), new Set<number>()]; // pages of each version with changed words
    for (const { before: [i, iEnd], after: [j, jEnd] } of changes) {
      const [old, now] = [a.words.slice(i, iEnd), b.words.slice(j, jEnd)];
      for (const { page } of old) touched[0].add(page);
      for (const { page } of now) touched[1].add(page);
      if (now.length) {
        const kind = old.length ? "changed" : "added";
        for (const [page, words] of Map.groupBy(now, ({ page }) => page)) {
          const boxes: Box[] = [];
          for (const box of words.flatMap(({ boxes }) => boxes)) {
            const last = boxes.at(-1);
            if (last && !lineEnds(last, box) && Math.abs(last.y - box.y) < box.h * 0.5 && box.x - last.x - last.w < box.h * 2) boxes[boxes.length - 1] = around([last, box]);
            else boxes.push(box);
          }
          add(page, { kind: "mark", mark: "highlight", boxes, color: COLORS[kind], text: say(words), note: old.length ? `Was: ${say(old)}` : "Added" });
        }
        found.push({ kind, page: now[0].page, before: say(old), after: say(now) });
      } else {
        // Where the words stood: before the next word, or after the last one when they ended the document or their page.
        const next = b.words[j - 1] && a.words[iEnd]?.page !== old.at(-1)!.page ? undefined : b.words[j];
        const beside = next ?? b.words[j - 1];
        const page = beside?.page ?? Math.min(old[0].page, b.count - 1);
        const spot = beside ? (next ? next.boxes[0] : { ...beside.boxes.at(-1)!, x: beside.boxes.at(-1)!.x + beside.boxes.at(-1)!.w }) : { x: 40, y: 40, w: 0, h: 0 };
        touched[1].add(page);
        add(page, { kind: "note", x: Math.max(2, spot.x - 6), y: Math.max(2, spot.y - 18), color: COLORS.removed, note: `Removed: ${say(old)}` });
        found.push({ kind: "removed", page, before: say(old), after: "" });
      }
    }

    // Pages with the same words can still look different.
    const pages = (words: Word[]) => Map.groupBy(words, ({ page }) => page);
    const [oldWords, newWords] = [pages(a.words), pages(b.words)];
    const sameWords = (from: number, to: number) => (oldWords.get(from)?.map(({ key }) => key).join(" ") ?? "") === (newWords.get(to)?.map(({ key }) => key).join(" ") ?? "");
    let from = 0;
    const looked = new Set<number>();
    for (let page = 0; page < b.count; page++) {
      signal?.throwIfAborted();
      onProgress?.({ step: all, steps: all + 1, label: `Looking at page ${page + 1} of ${b.count}` });
      if (touched[1].has(page)) continue;
      const match = [page, ...Array(a.count).keys()].find((one) => one < a.count && one >= from && !touched[0].has(one) && sameWords(one, page));
      if (match === undefined) continue;
      from = match + 1;
      if (!unmoved(oldWords.get(match) ?? [], newWords.get(page) ?? [])) continue;
      looked.add(page);
      const box = await differs(a, b, match, page);
      if (!box) continue;
      add(page, { kind: "shape", shape: "rectangle", ...box, color: COLORS.look, thick: 1.5, note: "The words here are the same, but something looks different." });
      found.push({ kind: "look", page, before: "", after: "" });
    }
    found.sort((x, y) => x.page - y.page);

    const sheets = b.doc.getPages().map((page, index): Sheet => {
      const { width, height } = viewOf(page);
      return { id: index + 1, page: index, turn: 0, size: [width, height] };
    });
    const { blob } = found.length ? await editPdf(after, { sheets, items, removed: {} }, true, { signal }) : { blob: after };
    return { blob, found, pages: [a.count, b.count] as const, /** Pages of the new version whose pictures and colors weren't compared. */ unseen: b.count - looked.size, wrong: [a.wrong, b.wrong] as const, words: a.words.length + b.words.length };
  } finally {
    for (const { close } of open) close();
  }
}
