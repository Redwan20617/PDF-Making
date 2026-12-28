import type { Family, Letter, Line, Placed, TextItem } from "./editor";
import { BASE_PATH } from "./site";

/** Fonts we may put in a PDF. Each has the letter widths of a common one, so text takes the same room. `baseline` is where the baseline falls in a row, in letter heights. */
export const FAMILIES: Record<Family, { label: string; font: string; bangla: string; baseline: number }> = {
  sans: { label: "Arial style", font: "Arimo", bangla: "NotoSansBengali", baseline: 1.022 },
  calibri: { label: "Calibri style", font: "Carlito", bangla: "NotoSansBengali", baseline: 1.017 },
  serif: { label: "Times style", font: "Tinos", bangla: "NotoSerifBengali", baseline: 1.012 },
  mono: { label: "Courier style", font: "Cousine", bangla: "NotoSansBengali", baseline: 0.941 },
};
/** Height of a row, in letter heights. */
export const ROW = 1.35;

export type Style = Pick<TextItem, "bold" | "italic"> & { family: Family };

/** The files for a style, in the order in which they're searched for a letter. They're copied to /public by scripts/copy-assets.mjs. */
export function fontFiles({ family, bold, italic }: Style) {
  const weight = bold ? "700Bold" : "400Regular";
  const { font, bangla } = FAMILIES[family];
  return [`${BASE_PATH}/fonts/${font}_${weight}${italic ? "_Italic" : ""}.ttf`, `${BASE_PATH}/fonts/${bangla}_${weight}.ttf`]; // Bangla has no italic
}

const cssName = (font: string) => `Page ${font}`;
export const cssFamily = (family: Family) => `"${cssName(FAMILIES[family].font)}", "${cssName(FAMILIES[family].bangla)}", sans-serif`;
export const cssFont = ({ family, bold, italic }: Style, size: number) => `${italic ? "italic " : ""}${bold ? 700 : 400} ${size}px ${cssFamily(family)}`;

let registered = false;
/** Lets the page use the same fonts as the file. The browser fetches each one when it's first needed, and `onLoad` runs after that, because text then takes different room. */
export function registerFonts(onLoad: () => void) {
  const loaded = () => {
    known = new WeakMap();
    onLoad();
  };
  document.fonts.addEventListener("loadingdone", loaded);
  addOurs();
  return () => document.fonts.removeEventListener("loadingdone", loaded);
}
function addOurs() {
  if (!registered) addFonts(document.fonts, FontFace);
  registered = true;
}
/** Gives a document our fonts. It loads each when it's first needed. */
export function addFonts(fonts: FontFaceSet, Face: typeof FontFace) {
  const added = new Set<string>();
  for (const family of Object.keys(FAMILIES) as Family[]) {
    for (const bold of [false, true]) {
      for (const italic of [false, true]) {
        const files = fontFiles({ family, bold, italic });
        [FAMILIES[family].font, FAMILIES[family].bangla].forEach((font, i) => {
          const key = `${font} ${bold} ${italic}`;
          if (!added.has(key)) fonts.add(new Face(cssName(font), `url(${files[i]})`, { weight: bold ? "700" : "400", style: italic ? "italic" : "normal" }));
          added.add(key);
        });
      }
    }
  }
}

/** Waits for the fonts a text needs, so that measuring it is right. */
export const loadFonts = (item: TextItem) => loadStyle(styleOf(item), item.text).then(() => (known = new WeakMap()));
export function loadStyle(style: Style, text = "") {
  addOurs();
  return document.fonts.load(cssFont(style, 16), text || "a");
}

type Row = { /** From the left of the box. */ x: number; /** The baseline, from the top of the box. */ y: number; text: string; /** Letters of the PDF's own font, when it has them all, with their places in this row's text. */ letters?: Placed[] };
export type Layout = {
  rows: Row[];
  /** Letter height. Differs from the item's when a similar font would take more or less room than the PDF's own. */
  size: number;
  /** Letter height in the field where it's typed, which always uses one of our fonts. */
  similar: number;
  w: number;
  h: number;
  /** Written in the PDF's own font. */
  own?: Line;
  /** The PDF's own font was asked for, but doesn't have all these letters. */
  replaced: boolean;
};

/** The style of our own fonts for a text. For one that keeps the PDF's font, the nearest. */
export const styleOf = ({ family, line, bold, italic }: TextItem): Style => ({ family: family === "own" ? (line?.family ?? "sans") : family, bold, italic });

let pen: CanvasRenderingContext2D | undefined;
/** The width of a text in letter heights. */
export function widthOf(text: string, style: Style) {
  pen ??= document.createElement("canvas").getContext("2d")!;
  pen.font = cssFont(style, 100);
  return pen.measureText(text).width / 100;
}

const ascents = new Map<string, number>();
/** How far the top of a row of letters is above its baseline, rounded the way this browser does. */
export function ascentOf(style: Style, size: number) {
  const font = cssFont(style, size);
  pen ??= document.createElement("canvas").getContext("2d")!;
  if (!ascents.has(font)) {
    pen.font = font;
    ascents.set(font, pen.measureText("a").fontBoundingBoxAscent);
  }
  return ascents.get(font)!;
}

// Scripts whose letters don't change with their neighbors, so that single letters can be put together.
const SIMPLE = "\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\p{Script=Common}\\p{Nd}";
const ALL_SIMPLE = new RegExp(`^[${SIMPLE}]*$`, "u");
export const isSimple = (text: string) => ALL_SIMPLE.test(text);
const SHAPED = new RegExp(`[^${SIMPLE}]{2}`, "u");

/** The letters before and after a point in a line's text, or nothing if some stand on both sides of it. */
function cut(letters: Placed[], at: number) {
  const before = letters.filter(({ to }) => to <= at);
  const after = letters.filter(({ from, to }) => from >= at && to > at);
  if (before.length + after.length < letters.length) return undefined;
  return before.length && after.length && Math.max(...before.map(({ x }) => x)) >= Math.min(...after.map(({ x }) => x)) ? undefined : { before, after };
}
const reach = (letters: Letter[]) => Math.max(0, ...letters.map(({ x, width }) => x + width));

/** Writes a text in the PDF's own font. What wasn't changed keeps its exact spacing. Nothing when a letter is missing. */
export function ownLetters({ text: old, letters, known: seen, space }: Line, text: string): Placed[] | undefined {
  const most = Math.min(old.length, text.length);
  let start = 0;
  while (start < most && old[start] === text[start]) start++;
  while (start > 0 && !cut(letters, start)) start--;
  let end = 0;
  while (end < most - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
  while (end > 0 && !cut(letters, old.length - end)) end--;
  const [first, last] = [cut(letters, start), cut(letters, old.length - end)];
  if (!first || !last) return undefined;
  const added = text.slice(start, text.length - end);
  if (!isSimple(added) || (added !== old.slice(start, old.length - end) && [start, text.length - end].some((at) => SHAPED.test(text.slice(Math.max(0, at - 1), at + 1))))) return undefined;

  /** Where the text at a point of the old line begins. After a word, that's right at its end. */
  const placeOf = (at: number, { before, after }: typeof first) => {
    const wordEnds = at > 0 && /\S/.test(old[at - 1]) && !/\S/.test(old[at] ?? "");
    return wordEnds || !after.length ? reach(before) : Math.min(...after.map(({ x }) => x));
  };
  const result = [...first.before];
  let x = placeOf(start, first);
  for (let i = 0; i < added.length; ) {
    if (/\s/.test(added[i])) {
      const blank = seen.get(" ");
      if (blank && added[i] !== "\n") result.push({ ...blank, x, from: start + i, to: start + i + 1 });
      x += added[i] === "\n" ? 0 : space;
      i++;
      continue;
    }
    const part = [3, 2, 1].map((length) => added.slice(i, i + length)).find((letter) => seen.has(letter)); // some letters are joined, such as "fi"
    if (!part) return undefined;
    const letter = seen.get(part)!;
    result.push({ ...letter, x, from: start + i, to: start + i + part.length });
    x += letter.width;
    i += part.length;
  }
  const by = x - placeOf(old.length - end, last);
  const shift = text.length - old.length;
  return [...result, ...last.after.map((letter) => ({ ...letter, x: letter.x + by, from: letter.from + shift, to: letter.to + shift }))];
}

type Range = [from: number, to: number];
/** Breaks a text into rows no wider than `room`. `measure` gives the width of a part of it. */
export function wrap(text: string, room: number, measure: (from: number, to: number) => number) {
  const rows: Range[] = [];
  const inked = (from: number, to: number) => from + text.slice(from, to).trimEnd().length;
  let from = 0;
  for (const paragraph of text.split("\n")) {
    let at = from;
    const end = from + paragraph.length;
    for (const word of paragraph.split(/(?<=\s)(?=\S)/)) {
      const next = at + word.length;
      if (at > from && measure(from, inked(from, next)) > room) {
        rows.push([from, at]);
        from = at;
      }
      while (measure(from, inked(from, next)) > room) {
        // One word is wider than the box.
        const stops = [...new Intl.Segmenter().segment(text.slice(from, next))].map(({ index }) => from + index).slice(1);
        if (!stops.length) break;
        const stop = stops.findLast((one) => measure(from, one) <= room) ?? stops[0];
        rows.push([from, stop]);
        from = stop;
      }
      at = next;
    }
    rows.push([from, end]);
    from = end + 1;
  }
  return rows;
}

let known = new WeakMap<TextItem, { edge: number; layout: Layout }>();

/** Places a text's letters. The screen and the file both use this, so they agree. `edge` is the width of the page. */
export function layOut(item: TextItem, edge: number): Layout {
  const before = known.get(item);
  if (before?.edge === edge) return before.layout;
  const { line, text, width, align } = item;
  const style = styleOf(item);
  // Our nearest font, at the size at which the words of the PDF would take the room they had.
  const natural = item.family === "own" && line ? widthOf(line.text, style) * line.size : 0;
  const similar = item.size * (natural ? Math.min(1.25, Math.max(0.75, line!.width / natural)) : 1);
  const usual = line ? (line.width * item.size) / line.size : 0; // a line that wasn't changed always fits
  const room = 0.5 + (width ?? Math.max(item.size * 2, usual, edge - item.x));

  const place = (rows: Range[], size: number, measure: (from: number, to: number) => number): Omit<Layout, "similar" | "replaced"> => {
    const widths = rows.map(([from, to]) => measure(from, from + text.slice(from, to).trimEnd().length));
    const w = width ?? Math.max(size * 0.5, ...widths);
    const share = { left: 0, center: 0.5, right: 1 }[align];
    return { size, w, h: rows.length * size * ROW, rows: rows.map(([from, to], i) => ({ text: text.slice(from, to), x: (w - widths[i]) * share, y: (i * ROW + FAMILIES[style.family].baseline) * size })) };
  };
  const own = item.family === "own" && line ? placeOwn(line) : undefined;
  const layout: Layout = { ...(own ?? placeOurs()), similar, replaced: item.family === "own" && !own };
  known.set(item, { edge, layout });
  return layout;

  function placeOurs() {
    const measure = (from: number, to: number) => widthOf(text.slice(from, to), style) * similar;
    return place(wrap(text, room, measure), similar, measure);
  }
  function placeOwn(line: Line) {
    const letters = ownLetters(line, text);
    if (!letters) return undefined;
    const inside = (from: number, to: number) => letters.filter((letter) => letter.from >= from && letter.to <= to);
    const left = (row: Letter[]) => Math.min(...row.map(({ x }) => x));
    const measure = (from: number, to: number) => {
      const row = inside(from, to);
      return row.length ? (reach(row) - left(row)) * item.size * line.stretch : 0;
    };
    const rows = wrap(text, room, measure);
    if (rows.length > 1 && rows.some(([, to]) => !cut(letters, to))) return undefined; // a letter would be lost
    const result = place(rows, item.size, measure);
    rows.forEach(([from, to], i) => {
      const row = inside(from, to);
      result.rows[i].letters = row.map((letter) => ({ ...letter, x: letter.x - left(row), from: letter.from - from, to: letter.to - from }));
    });
    return { ...result, own: line };
  }
}
