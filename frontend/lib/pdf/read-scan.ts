import {
  beginText, endText, PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, popGraphicsState, pushGraphicsState, setCharacterSqueeze, setFontAndSize, setTextMatrix, setTextRenderingMode,
  showText, TextRenderingMode, type PDFDocument, type PDFPage,
} from "@cantoo/pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { apply } from "@/lib/editor";
import { before, even, tiltOf, turned, type Gray } from "@/lib/scan-picture";
import { BASE_PATH } from "@/lib/site";
import { makesSense } from "./bangla";
import { commandsOf, readContents, rewrite, swap, unpacked, wordAt, writeContents } from "./content";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { readPage, type Fonts } from "./read-page";
import { nameFor, viewOf } from "./stamp";

// The same steps as in backend/app/tess.py, which reads scans for Word and Excel. docs/TECHNICAL_ARCHITECTURE.md has the measurements.
const LANGUAGES = { both: ["ben", "eng"], bangla: ["ben"], english: ["eng"] };
const DPI = 200;
const [NOTHING, UNSURE] = [50, 80]; // how sure Tesseract is of the words on a page, out of 100
const BANGLA = /[\u0980-\u09ff]/;
const LISTED = /^(([\d০-৯]{1,3}|[A-Za-z])[.)।:]|[•▪*–-])$/; // how an item of a list starts

/** `line` and `block` are the same for words that belong together. Measured in points of the picture, from its top left corner. */
type Word = { text: string; sure: number; block: number; line: number; left: number; right: number; top: number; bottom: number };
/** `turn` is how far the page was turned to the left to read it, crooked or on its side. `place` says where a point was on the picture before that, which was `width` wide. */
type Seen = { words: Word[]; sure: number; turn: number; width: number; place: (x: number, y: number) => [number, number] };

export type OcrOptions = {
  language: keyof typeof LANGUAGES;
  /** Also read scans that hold text from an earlier reading, and replace it. */
  again: boolean;
};
/** All but the texts are lists of page numbers, counted from 1. */
export type Reading = {
  read: number[];
  /** What was read on each page of `read`. */
  texts: string[];
  /** Already had text. */
  kept: number[];
  /** No words were found. */
  empty: number[];
  /** Read, but probably with many mistakes. */
  unsure: number[];
  /** Read, but the page also holds text that says something else than it shows, as old Bangla fonts do. */
  wrong: number[];
};

/** Makes a searchable copy of a scan. `chosen` counts from 0. */
export async function readScan(file: File, chosen: number[], { language, again }: OcrOptions, { signal, onProgress }: Required<WorkOptions>): Promise<Reading & { blob: Blob }> {
  onProgress({ label: "Opening the file" });
  const doc = await openPdf(file);
  const { doc: shown, close } = await openForDrawing(file);
  const ended = new AbortController(); // stops the others when one fails
  const either = AbortSignal.any([signal, ended.signal]);
  try {
    const found: { page: number; how: "read" | "kept" | "empty"; text?: string; unsure?: boolean; wrong?: boolean }[] = [];
    const fonts: Fonts = new Map();
    let font: PDFRef | undefined;
    let done = 0;
    const tell = () => onProgress({ step: done, steps: chosen.length, label: `Reading page ${Math.min(done + 1, chosen.length)} of ${chosen.length}` });
    const queue = chosen.entries();
    const readPages = async () => {
      let reader: Awaited<ReturnType<typeof startReader>> | undefined;
      try {
        for (const [step, index] of queue) {
          either.throwIfAborted();
          const page = index + 1;
          const stored = await textOn(shown, doc, index, fonts);
          if (!stored.wrong && (stored.typed ? !(stored.scan && (again || !stored.hidden)) : stored.hidden && !again)) found[step] = { page, how: "kept" };
          else {
            if (!reader) {
              if (!done) onProgress({ label: "Getting ready. First time: up to 6 MB" });
              reader = await startReader(language, either);
              tell();
            }
            const seen = await look(await draw(shown, index, stored.wrong), reader.read, either);
            if (seen) {
              found[step] = { page, how: "read", text: plain(seen.words), unsure: seen.sure < UNSURE, wrong: stored.wrong };
              removeHidden(doc.getPage(index));
              putOver(doc.getPage(index), (font ??= invisibleFont(doc)), seen);
            } else found[step] = { page, how: "empty" };
          }
          done++;
          tell();
        }
      } finally {
        reader?.close();
      }
    };
    tell();
    await Promise.all(Array.from({ length: Math.min(atOnce(), chosen.length) }, readPages));
    const pages = (which: (page: (typeof found)[number]) => unknown) => found.filter(which).map(({ page }) => page);
    const read = pages(({ how }) => how === "read");
    const empty = pages(({ how }) => how === "empty");
    if (!read.length) throw new PdfError(empty.length ? NOTHING_READ : HAS_TEXT);
    onProgress({ label: "Writing and checking the new PDF" });
    const { blob } = await savePdf(doc, signal);
    await check(blob, read);
    return { read, empty, texts: found.flatMap(({ text }) => text ?? []), kept: pages(({ how }) => how === "kept"), unsure: pages(({ unsure }) => unsure), wrong: pages(({ wrong }) => wrong), blob };
  } finally {
    ended.abort();
    close();
  }
}

/** Which way up pages are that hold no text to tell it: how far each has to be turned to the right. Nothing for one without words. `pages` count from 0. */
export async function turnsOf(file: File, pages: number[], onEach: (step: number) => void, signal: AbortSignal) {
  const { doc, close } = await openForDrawing(file);
  let reader: Awaited<ReturnType<typeof startReader>> | undefined;
  try {
    reader = await startReader("both", signal);
    const turns: (number | undefined)[] = [];
    for (const [step, page] of pages.entries()) {
      signal.throwIfAborted();
      onEach(step);
      const seen = await look(await draw(doc, page, false), reader.read, signal);
      turns.push(seen && (360 - (Math.round(seen.turn / 90) * 90) % 360) % 360);
    }
    return turns;
  } finally {
    reader?.close();
    close();
  }
}

/** Phones read one page at a time, because their browsers close a page that takes much memory. */
const atOnce = () => (navigator.hardwareConcurrency >= 4 && matchMedia("(pointer: fine)").matches ? 2 : 1);

const NOTHING_READ = "We couldn't read any words on these pages. They may be blank, too blurry or handwritten. A sharper scan can help.";
const HAS_TEXT = "These pages already have text that can be searched and copied, so there's nothing to add. If that text is wrong, choose to read the pages again.";

/** Tesseract, in a worker of its own. It reads one picture at a time. */
async function startReader(language: OcrOptions["language"], signal: AbortSignal) {
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  let stop: (reason: unknown) => void;
  const stopped = new Promise<never>((_, reject) => (stop = reject));
  stopped.catch(() => {});
  signal.addEventListener("abort", () => stop(signal.reason));
  const from = `${location.origin}${BASE_PATH}/ocr`;
  const starting = createWorker(LANGUAGES[language], OEM.LSTM_ONLY, {
    workerPath: `${from}/worker.min.js`, workerBlobURL: false, corePath: from, langPath: from, cacheMethod: "none", // the browser keeps the files by itself
    errorHandler: () => stop(new PdfError("The part that reads text couldn't be loaded, or it stopped. Check your connection and try again.")),
  });
  const close = () => void starting.then((worker) => worker.terminate(), () => {});
  try {
    const worker = await Promise.race([starting, stopped]);
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: String(DPI) });
    const readOnce = async (picture: Blob): Promise<Word[]> => {
      // shortcut: a pattern that looks like thousands of letters can take minutes. Add a time limit if visitors meet that. Cancel works at any time.
      const { data: page } = await Promise.race([worker.recognize(picture, {}, { text: false, blocks: true }), stopped]);
      const lines = (page.blocks ?? []).flatMap(({ paragraphs }, block) => paragraphs.flatMap(({ lines }) => lines.map(({ words, bbox }) => ({ words, bbox, block }))));
      return lines.flatMap(({ words, bbox, block }, line) =>
        words.filter(({ text }) => text.trim()).map(({ text, confidence, bbox: { x0, x1 } }) => ({ text, sure: confidence, block, line, left: x0, right: x1, top: bbox.y0, bottom: bbox.y1 })),
      );
    };
    const letters = (words: Word[], sure = 0) => words.reduce((sum, word) => sum + (word.sure >= sure ? word.text.length : 0), 0);
    return {
      close,
      /** The language data for Bangla has Tesseract cut words apart below their top line before it looks for lines. It can miss short lines then, so a page with few words is read again without that. */
      async read({ data, width, height }: Gray): Promise<Word[]> {
        const picture = new Blob([`P5\n${width} ${height}\n255\n`, data as Uint8Array<ArrayBuffer>]); // the plainest kind of picture file
        const words = await readOnce(picture);
        if (language === "english" || letters(words) >= 200) return words;
        await worker.setParameters({ pageseg_devanagari_split_strategy: "0" });
        const again = await readOnce(picture);
        await worker.setParameters({ pageseg_devanagari_split_strategy: "1" });
        return letters(again, UNSURE) > letters(words, UNSURE) ? again : words;
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** What a page stores already. `wrong`: other letters than it shows, such as Bangla in an old font. `hidden`: a scan's own text, if it makes sense. */
async function textOn(shown: PDFDocumentProxy, doc: PDFDocument, index: number, fonts: Fonts) {
  const { cells, hidden, pictured, unclear } = await readPage(await shown.getPage(index + 1), doc, index, fonts);
  const [typed, unseen] = [false, true].map((which) => cells.map(({ text, piece }) => (piece === undefined || hidden[piece] === which ? text : "")).join("").trim());
  return { typed: !!typed, hidden: !!unseen && makesSense(unseen), scan: pictured > 0.6, wrong: !!typed && (unseen ? !makesSense(typed) : unclear === "wrong") };
}

/** The page in shades of gray. Text that's stored already isn't read a second time. */
async function draw(shown: PDFDocumentProxy, index: number, withText: boolean): Promise<Gray> {
  const { OPS } = await import("pdfjs-dist");
  const scale = (width: number, height: number) => Math.min(DPI / 72, Math.sqrt(MOST_PIXELS / (width * height)));
  const canvas = await drawPage(shown, index, scale, 0, withText ? undefined : { operationsFilter: (i, list) => list.fnArray[i] !== OPS.showText });
  const { width, height } = canvas;
  const { data: colors } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  if (!colors.at(-1)) throw new PdfError("A page couldn't be drawn. Your device may have run out of memory.");
  canvas.width = canvas.height = 0; // Safari keeps the memory otherwise
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = 0.299 * colors[i * 4] + 0.587 * colors[i * 4 + 1] + 0.114 * colors[i * 4 + 2] + 0.5;
  return { data, width, height };
}

/** Reads a page the right way up, whichever way it lies. */
async function look(picture: Gray, read: (picture: Gray) => Promise<Word[]>, signal: AbortSignal): Promise<Seen | undefined> {
  const { width, height } = picture;
  const flat = even(picture);
  const { tilt, sideways } = tiltOf(flat);
  const straight = turned(flat, tilt);
  let best: Seen | undefined;
  let wrong: number | undefined;
  for (const [i, turn] of (sideways ? [90, 270, 0, 180] : [0, 180, 90, 270]).entries()) {
    signal.throwIfAborted();
    if (turn % 180 === wrong) continue;
    const upright = turned(straight, turn);
    const words = await read(upright);
    // Tesseract also reads words that stand on their side, such as a table's when its columns were taken for lines, and is just as sure of them.
    const long = words.filter(({ text }) => text.length > 2);
    const onSide = 2 * long.filter(({ left, right, top, bottom }) => bottom - top > right - left).length > long.length;
    if (onSide || !words.length) wrong = turn % 180; // then the other way up can't be right either
    const letters = words.reduce((sum, { text }) => sum + text.length, 0);
    const sure = words.reduce((sum, { text, sure }) => sum + sure * text.length, 0) / letters;
    // A drawing on its side can look like a few letters.
    if (!onSide && sure >= NOTHING && !(turn && letters <= 10) && !(best && sure <= best.sure)) {
      const sizes = [straight, upright].map(({ width, height }) => ({ width, height }));
      best = { words: fullStops(words), sure, turn: tilt + turn, width, place: (x, y) => before(tilt, { width, height }, sizes[0], ...before(turn, sizes[0], sizes[1], x, y)) };
    }
    if (best && (best.sure >= UNSURE || i % 2)) break; // lines on their head can look like words too, but not this clearly
  }
  return best;
}

/** A stroke on its own is a full stop in Bangla. */
function fullStops(words: Word[]) {
  const mostly = 2 * words.filter(({ text }) => BANGLA.test(text)).length > words.length;
  return words.map((word, i) => (word.text === "|" && (mostly || BANGLA.test(words[i - 1]?.text ?? "")) ? { ...word, text: "।" } : word));
}

/** The words as text, with the lines of a paragraph joined. Where they lie decides that, because Tesseract often ends a paragraph in the middle of a sentence. */
export function plain(words: Word[]) {
  const lines = [...Map.groupBy(words, ({ line }) => line).values()].map((line) => {
    const [{ block, top, bottom, left }, last] = [line[0], line.at(-1)!];
    return { words: line, block, left, right: last.right, middle: (top + bottom) / 2, height: bottom - top };
  });
  const edges = new Map<number, number>();
  for (const { block, right } of lines) edges.set(block, Math.max(edges.get(block) ?? 0, right));
  const steps = lines.flatMap(({ middle, height }, i) => (i && middle > lines[i - 1].middle + lines[i - 1].height / 2 ? [middle - lines[i - 1].middle] : [])).sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 10)] ?? 0; // from a line to the next one of its paragraph

  let text = "";
  lines.forEach(({ words, block, left, right, middle, height }, i) => {
    text += words.map(({ text }) => text).join(" ");
    const next = lines[i + 1];
    if (!next) return;
    const first = next.words[0];
    const step = next.middle - middle;
    if (!(step > height / 2 && step < 1.22 * usual)) text += "\n\n"; // a gap, or the top of another column
    else if (
      right + 0.3 * height + first.right - first.left < Math.max(edges.get(block)!, edges.get(next.block)!) || // the next word had room, so the line was meant to end
      right - left < 12 * height || // an address, a list of names
      (next.left > left + height && !LISTED.test(words[0].text)) ||
      LISTED.test(first.text) ||
      words.some((word, i) => i && word.left - words[i - 1].right > 2 * height) // columns of a table
    )
      text += "\n";
    else if (/[a-z]-$/.test(text) && /^\p{Ll}/u.test(first.text)) text = text.slice(0, -1);
    else text += " ";
  });
  return text.replaceAll(" ।", "।");
}

/** Takes away the invisible words of a page and the drawings on it, which the new ones replace. */
function removeHidden(page: PDFPage) {
  const { context } = page.doc;
  const name = PDFName.of;
  function without(bytes: Uint8Array, resources: PDFDict | undefined, mode: number, depth: number) {
    const swaps = new Map<number, { end: number; by: Uint8Array }>();
    const modes: number[] = [];
    for (const { start, end, operator, operands } of commandsOf(bytes)) {
      const last = operands.at(-1);
      if (operator === "q") modes.push(mode);
      else if (operator === "Q") mode = modes.pop() ?? mode;
      else if (operator === "Tr" && last) mode = Number(wordAt(bytes, last));
      else if (["Tj", "TJ", "'", '"'].includes(operator) && mode === 3) swaps.set(start, { end, by: new Uint8Array() });
      else if (operator === "Do" && last && depth < 8) {
        const ref = resources?.lookupMaybe(name("XObject"), PDFDict)?.get(name(wordAt(bytes, last).slice(1)));
        const form = ref instanceof PDFRef ? context.lookup(ref) : undefined;
        if (!(form instanceof PDFRawStream) || form.dict.get(name("Subtype")) !== name("Form")) continue;
        const rest = without(unpacked(form), form.dict.lookupMaybe(name("Resources"), PDFDict) ?? resources, mode, depth + 1);
        if (rest) rewrite(context, ref as PDFRef, form, rest);
      }
    }
    return swaps.size ? swap(bytes, swaps) : undefined;
  }
  const rest = without(readContents(page), page.node.Resources(), 0, 0);
  if (rest) writeContents(page, rest);
}

/**
 * Adds the invisible words. They go first, where nothing on the page can move them. On a crooked page each word goes where
 * it shows but stands upright, because programs that copy text mix up the order of crooked words.
 */
function putOver(page: PDFPage, font: PDFRef, { words, turn, width, place }: Seen) {
  const { node, doc } = page;
  const view = viewOf(page);
  const scale = view.width / width;
  const near = Math.round(turn / 90) * 90;
  const crooked = Math.abs(turn - near) > 0.2;
  const [cos, sin] = [Math.cos((near * Math.PI) / 180), Math.sin((near * Math.PI) / 180)];
  const [a, b, c, d] = view.matrix;
  const shape = [a * cos - c * sin, b * cos - d * sin, a * sin + c * cos, b * sin + d * cos].map((value) => Math.round(value)) as [number, number, number, number];
  const key = nameFor(page, "Font", font);
  const marks = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  words.forEach(({ text, line, left, right, top, bottom }, i) => {
    const size = (bottom - top) * scale;
    const [x, y] = place(left, bottom - 0.2 * (bottom - top));
    const at = apply(view.matrix, [x * scale, view.height - y * scale]);
    if (line !== words[i - 1]?.line) {
      marks.push(setFontAndSize(key, +size.toFixed(3)));
      // Chrome takes the end of a crooked line and the start of the next for one line, unless something lies between.
      if (crooked && i) marks.push(setTextMatrix(...shape, at[0] + 99, at[1] + 99), showText(hexOf(" ")));
    }
    marks.push(setCharacterSqueeze(+((200 * (right - left) * scale) / size / text.length).toFixed(2)), setTextMatrix(...shape, +at[0].toFixed(3), +at[1].toFixed(3)), showText(hexOf(`${text} `)));
  });
  const { context } = doc;
  const start = context.register(context.contentStream([...marks, endText(), popGraphicsState()]));
  const old = node.Contents();
  node.set(PDFName.of("Contents"), context.obj([start, ...(old instanceof PDFArray ? old.asArray() : old ? [node.get(PDFName.of("Contents"))!] : [])]));
}

const hexOf = (text: string) => PDFHexString.of(Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, "0")).join(""));

/** Tesseract's own font for this (Apache 2.0). Each code is a Unicode letter, half as wide as it's high, and no letter has a shape. */
function invisibleFont({ context }: PDFDocument) {
  const file = Uint8Array.from(atob(GLYPHLESS), (char) => char.charCodeAt(0));
  const shapes = Uint8Array.from({ length: 0x20000 }, (_, i) => i % 2); // shape 1 for every letter
  const meaning =
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def\n" +
    "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\nendcmap CMapName currentdict /CMap defineresource pop end end";
  const about = context.register(
    context.obj({
      Type: "FontDescriptor", FontName: "GlyphLessFont", Flags: 5, FontBBox: [0, -200, 500, 800], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 800, StemV: 80,
      FontFile2: context.register(context.flateStream(file, { Length1: file.length })),
    }),
  );
  const letters = context.obj({ Type: "Font", Subtype: "CIDFontType2", BaseFont: "GlyphLessFont", CIDToGIDMap: context.register(context.flateStream(shapes)), DW: 500, FontDescriptor: about }) as PDFDict;
  letters.set(PDFName.of("CIDSystemInfo"), context.obj({ Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 }));
  return context.register(context.obj({ Type: "Font", Subtype: "Type0", BaseFont: "GlyphLessFont", Encoding: "Identity-H", DescendantFonts: [context.register(letters)], ToUnicode: context.register(context.flateStream(meaning)) }));
}
const GLYPHLESS =
  "AAEAAAAKAIAAAwAgT1MvMlbeyJQAAAEoAAAAYGNtYXAACgA0AAABkAAAAB5nbHlmFSJBJAAAAbgAAAAYaGVhZAt48WUAAACsAAAANmhoZWEMAgQCAAAA5AAAACRobXR4BAAAAAAAAYgAAAAIbG9jYQAMAAAAAAGwAAAABm1heHAABAAFAAABCAAAACBuYW1l8usW2gAAAdAAAABLcG9zdAABAAEAAAIcAAAAIAABAAAAAQAAsJRxEF8PPPUEBwgAAAAAAM+a/G4AAAAA1MOn8gAAAAAEAAgAAAAAEAACAAAAAAAAAAEAAAgA//8AAAQAAAAAAAQAAAEAAAAAAAAAAAAAAAAAAAACAAEAAAACAAQAAQAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAwAAAZAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAQABAAAAAAAAAAAAAAAAAAAAAAAAAAAAR09PRwBAAAAAAAAB//8AAAABAAGAAAAAAAAAAAAAAAAAAAABAAAAAAAABAAAAAAAAAIAAQAAAAAAFAADAAAAAAAUAAYACgAAAAAAAAAAAAAAAAAMAAAAAQAAAAAEAAgAAAMAADEhESEEAPwACAAAAAADACoAAAADAAAABQAWAAAAAQAAAAAABQALABYAAwABBAkABQAWAAAAVgBlAHIAcwBpAG8AbgAgADEALgAwVmVyc2lvbiAxLjAAAAEAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAA=";

/** Opens the new file the way a reader does, and looks for the words. */
async function check(blob: Blob, pages: number[]) {
  const { doc, close } = await openForDrawing(blob, undefined, { maxImageSize: 1 }); // pictures are skipped
  try {
    for (const page of pages) if (!(await (await doc.getPage(page)).getTextContent()).items.length) throw new PdfError("The new file failed its final check, so it wasn't saved.");
  } finally {
    close();
  }
}
