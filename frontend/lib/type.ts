import type { Family, Line, Look, Over, Placed, Row, TextItem } from "./editor";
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
    forget();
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
export const loadFonts = (item: TextItem) => loadStyle(styleOf(item), item.text).then(forget);
export function loadStyle(style: Style, text = "") {
  addOurs();
  return document.fonts.load(cssFont(style, 16), text || "a");
}

/** Letters in a row that look the same. */
export type Run = {
  text: string; from: number; to: number;
  /** In points, from the left of the box. */
  x: number; width: number;
  size: number; color: string; style: Style;
  /** The PDF's own font, when it has all these letters, with their places from the left of the box. */
  own?: Look; letters: Pick<Placed, "char" | "code" | "x" | "width" | "drop" | "from" | "to">[];
};
export type Layout = {
  /** `x` is where it starts, from the left of the box, and `y` its baseline, from the top. */
  rows: { from: number; to: number; x: number; y: number; runs: Run[] }[];
  /** Letter height in the field where it's typed, which always uses one of our fonts. */
  similar: number;
  w: number;
  h: number;
  /** The PDF's own font was asked for, but doesn't have all these letters. */
  replaced: boolean;
};

/** The style of our own fonts for a text. For one that keeps the PDF's font, the nearest. */
export const styleOf = ({ family, line, bold, italic }: TextItem): Style => ({ family: family === "own" ? (line?.look.family ?? "sans") : family, bold, italic });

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

const SOFT = "\u00ad"; // a hyphen that only shows at the end of a row

/** Finds out where a text can be cut: where no letter stands on both sides. */
function cutter(letters: Placed[]) {
  const [ends, rights, lefts]: number[][] = [[0], [-Infinity], []];
  for (const { to, x, ours } of letters) {
    ends.push(Math.max(ends.at(-1)!, ours ? 0 : to));
    rights.push(Math.max(rights.at(-1)!, x));
  }
  lefts[letters.length] = Infinity;
  for (let i = letters.length - 1; i >= 0; i--) lefts[i] = Math.min(lefts[i + 1], letters[i].x);
  return (at: number) => {
    const count = firstFrom(letters, at);
    return ends[count] <= at && (rights[count] < lefts[count] || count === 0 || count === letters.length);
  };
}
/** Which of the letters is the first behind a point in the text. A mark that has no text of its own belongs to the letter before it. */
function firstFrom(letters: { from: number; to: number }[], at: number) {
  let [low, high] = [0, letters.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    const { from, to } = letters[middle];
    if (from < at || (at > 0 && to === at)) low = middle + 1;
    else high = middle;
  }
  return low;
}
const reach = (letters: { x: number; width: number }[]) => letters.reduce((most, { x, width }) => Math.max(most, x + width), 0);
const leftOf = (letters: { x: number }[]) => letters.reduce((least, { x }) => Math.min(least, x), Infinity);

/** The same text with other words. What wasn't changed keeps its letters, and new ones look like those beside them. */
export function retyped(item: TextItem, text: string): TextItem {
  const { line } = item;
  if (!line) return { ...item, text };
  const { text: old, letters, space } = line;
  const by = text.length - old.length;
  const most = Math.min(old.length, text.length);
  let start = 0;
  while (start < most && old[start] === text[start]) start++;
  let end = old.length; // in the old text, while `end + by` is the same point in the new one
  while (end > start && end + by > start && old[end - 1] === text[end + by - 1]) end--;
  if (/[\ud800-\udbff]/.test(text[start - 1] ?? "")) start--; // never half an emoji
  if (/[\udc00-\udfff]/.test(text[end + by] ?? "")) end++;

  const [from, to] = [start, end]; // what was really changed. What's written anew can be more
  const lookAt = (at: number) => {
    const before = at < from ? at : at >= to + by ? at - by : to > from ? from : from - 1;
    return letters[Math.max(0, firstFrom(letters, before + 1) - 1)]?.look ?? line.look;
  };
  /** The letters of a part of a word in the PDF's own font. Nothing when it lacks one. */
  const inOwn = (from: number, to: number) => {
    const result: { from: number; to: number; look: Look }[] = [];
    if (!isSimple(text.slice(from, to)) || [from, to].some((at) => SHAPED.test(text.slice(Math.max(0, at - 1), at + 1)))) return undefined;
    for (let at = from; at < to; ) {
      const look = lookAt(at);
      const length = [3, 2, 1].find((some) => at + some <= to && look.known.has(text.slice(at, at + some))); // some letters are joined, such as "fi"
      if (!length) return undefined;
      result.push({ from: at, to: (at += length), look });
    }
    return result;
  };
  const isOurs = (from: number, to: number) => letters.some((letter) => letter.ours && letter.from < to && letter.to > from);
  const wordAt = (at: number) => [at - /\S*$/.exec(text.slice(0, at))![0].length, at + /^\S*/.exec(text.slice(at))![0].length];
  /** Whether a word can't keep the letters it has, because all of a word is written in one font. */
  const breaks = (first: number, last: number) => isOurs(first, Math.min(last, start)) || isOurs(Math.max(first, end + by) - by, last - by) || !inOwn(Math.max(first, start), Math.min(last, end + by));
  const canCut = cutter(letters);
  for (;;) {
    while (start > 0 && !canCut(start)) start--;
    while (end < old.length && !canCut(end)) end++;
    const [first, last] = [wordAt(start), wordAt(end + by)];
    if (first[0] < start && breaks(...(first as [number, number]))) start = first[0];
    else if (last[1] > end + by && breaks(...(last as [number, number]))) end = last[1] - by;
    else break;
  }

  /** Where the text at a point of the old one begins. After a word, that's right at its end. */
  const placeOf = (at: number) => {
    const [before, after] = [letters.slice(0, firstFrom(letters, at)), letters.slice(firstFrom(letters, at))];
    const wordEnds = at > 0 && /\S/.test(old[at - 1]) && !/\S/.test(old[at] ?? "");
    return wordEnds || !after.length ? reach(before) : leftOf(after);
  };
  const result = letters.slice(0, firstFrom(letters, start));
  const apart = spacing(letters);
  let x = placeOf(start);
  for (const { 0: part, index } of text.slice(start, end + by).matchAll(/\s|\S+/g)) {
    const at = start + index;
    if (/\s/.test(part)) {
      const look = lookAt(at);
      const blank = look.known.get(" ");
      if (part === "\n") continue;
      if (blank) result.push({ ...blank, x, width: space, drop: 0, look, from: at, to: at + 1 });
      x += space;
      continue;
    }
    const own = inOwn(at, at + part.length);
    for (const { from, to, look } of own ?? [{ from: at, to: at + part.length, look: lookAt(at) }]) {
      const char = text.slice(from, to);
      const letter = own ? look.known.get(char)! : { char: char.replaceAll(SOFT, ""), code: 0, width: widthOf(char, look), space: false, ours: true as const };
      const width = letter.width * look.size * look.stretch;
      result.push({ ...letter, x, width, drop: 0, look, from, to });
      x += width + (own && /\S/.test(text[to] ?? " ") ? apart : 0);
    }
  }
  const shift = x - placeOf(end);
  for (const letter of letters.slice(firstFrom(letters, end))) result.push({ ...letter, x: letter.x + shift, from: letter.from + by, to: letter.to + by });

  const moved = (at: number) => (at <= start ? at : at >= end ? at + by : end + by);
  const rows = line.rows.map((row): Row => {
    const last = row.to === old.length;
    const changed = (row.from < end && row.to > start) || (row.from <= start && (start < row.to || last));
    return { ...row, from: moved(row.from), to: last ? text.length : moved(row.to), ...(changed && { changed }) };
  });
  return { ...item, text, line: { ...line, text, letters: result, rows } };
}

/** How much further apart than usual the letters of a text are. */
function spacing(letters: Placed[]) {
  const gaps = letters.slice(1).flatMap((letter, i) => (letter.from === letters[i].to && !letter.space && !letters[i].space && letter.look === letters[i].look ? [letter.x - letters[i].x - letters[i].width] : []));
  return gaps.length > 4 ? gaps.sort((a, b) => a - b)[gaps.length >> 1] : 0;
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
let ratios = new WeakMap<Look, number>();
const forget = () => void ([known, ratios] = [new WeakMap(), new WeakMap()]);

/** How much larger or smaller our nearest font has to be to take the same room as the PDF's own. */
function likeness(look: Look) {
  if (!ratios.has(look)) {
    const letters = [...look.known].filter(([text, { width }]) => width && /^[\p{L}\p{N}]/u.test(text));
    const ours = letters.reduce((sum, [text]) => sum + widthOf(text, look), 0);
    ratios.set(look, ours ? Math.min(1.25, Math.max(0.75, (letters.reduce((sum, [, { width }]) => sum + width, 0) * look.stretch) / ours)) : 1);
  }
  return ratios.get(look)!;
}

/** A letter of the PDF's own font, or a word in one of ours. */
type Part = Pick<Placed, "char" | "code" | "space" | "x" | "width" | "drop" | "from" | "to" | "ours"> & Pick<Run, "size" | "color" | "style"> & { look?: Look };

/** The top and the height of a row of letters around its baseline, in letter heights. */
export const [ABOVE, HIGH] = [0.9, 1.14];
/** Where something of this height goes when its page has no room left for it: to the top of the next one. */
export function fitted({ pitch, pages }: Over, top: number, h: number) {
  const at = (k: number) => pages[Math.min(k, pages.length - 1)].map((y) => y + k * pitch);
  const k = Math.max(0, Math.floor(top / pitch));
  const place = k ? Math.max(top, at(k)[0]) : top;
  return place + h <= at(k)[1] + 0.5 ? place : at(k + 1)[0];
}

/** Places a text's letters. The screen and the file both use this, so they agree. `edge` is the width of the page. */
export function layOut(item: TextItem, edge: number): Layout {
  const before = known.get(item);
  if (before?.edge === edge) return before.layout;
  const { line, text, size, align, leading = ROW } = item;
  const style = styleOf(item);
  const own = item.family === "own" ? line : undefined;
  const scale = line ? size / line.look.size : 1;
  const parts = own ? ownParts(item, own, scale) : ourParts(item, scale);
  const plain = !own && parts.every(({ look }) => look === parts[0].look); // then whole rows are measured and written at once
  const justified = align === "justify";
  const blank = own ? own.space * scale : widthOf(" ", style) * size;

  /** What a row from here to there shows. */
  const within = (from: number, to: number) => {
    const first = firstFrom(parts, from);
    const some = parts.slice(first && parts[first - 1].to > from ? first - 1 : first, firstFrom(parts, to));
    return some.flatMap((part): Part[] => {
      if (!part.ours) return text[part.from] === SOFT && part.to < to ? [] : [part];
      if (part.from >= from && part.to <= to && text[to - 1] !== SOFT) return [part];
      const [a, b] = [Math.max(part.from, from), Math.min(part.to, to)]; // a word that goes on in the next row
      const wide = (from: number, to: number) => widthOf(shown(text, from, to), part.style) * part.size;
      return [{ ...part, from: a, to: b, char: shown(text, a, b), x: part.x + wide(part.from, a), width: wide(a, b) }];
    });
  };
  const inked = (from: number, to: number) => from + text.slice(from, to).trimEnd().length;
  const wideOf = (row: Part[]) => {
    const words = justified ? wordsIn(row, text) : [];
    return words.length > 1 ? words.reduce((sum, word) => sum + reach(word) - leftOf(word), blank * (words.length - 1)) : row.length ? reach(row) - leftOf(row) : 0;
  };
  const measure = (from: number, to: number) => (plain && !justified ? widthOf(shown(text, from, to), parts[0]?.style ?? style) * size : wideOf(within(from, to)));

  // Rows stay as they were in the PDF until their words change. After a change they stay from where the text falls into the same rows again.
  const same = own && align === own.align && (item.width === undefined || Math.abs(item.width - own.width * scale) < size * 0.01);
  const old = (from: number) => line?.rows.find((row) => row.from === from);
  const room = item.width ?? Math.max(size * 2, own ? own.width * scale : 0, Math.min(edge - item.x, (own?.most ?? Infinity) * scale));
  const indent = (from: number) => (line && line.rows.length > 1 && (align === "left" || justified) ? line.rows[from ? 1 : 0].x * scale : 0);
  // The words of a full row can stand closer together than usual.
  const squeeze = justified && own ? Math.max(1, ...own.rows.map(({ from, to, changed }) => (changed ? 0 : wideOf(within(from, inked(from, to))) / (own.width * scale)))) : 1;
  const canCut = own ? cutter(own.letters) : () => true;
  const ends = [...text.matchAll(/\s+(?=\S)|(?<=\p{L})[-\u2010\u2013](?=\p{L})|\u00ad/gu)].map(({ 0: { length }, index }) => index + length).filter(canCut); // where a row may end

  const endOf = (from: number, room: number) => {
    const stop = text.indexOf("\n", from);
    const last = stop < 0 ? text.length : stop;
    let end = from;
    for (const at of [...ends.filter((at) => at > from && at < last), last]) {
      if (measure(from, inked(from, at)) <= room) {
        end = at;
        continue;
      }
      if (end > from) return end;
      // One word is wider than the box.
      const stops = [...new Intl.Segmenter().segment(text.slice(from, at))].map(({ index }) => from + index).slice(1).filter(canCut);
      return stops.findLast((one) => measure(from, one) <= room) ?? stops[0] ?? at;
    }
    return last;
  };

  const rows: { from: number; to: number; list: Part[]; wide: number; x?: number; step: number }[] = [];
  for (let from = 0, next = 0; next <= text.length; from = next) {
    const row = old(from);
    const kept = same && row && !row.changed;
    const space = Math.min(room, (same && (own.rows[rows.length]?.room ?? Infinity) * scale) || Infinity) - indent(from);
    const to = kept ? row.to : endOf(from, space * squeeze + 0.5);
    next = to === text.length ? Infinity : text[to] === "\n" ? to + 1 : to;
    let list = within(from, to);
    const left = own ? leftOf(list) : (list[0]?.x ?? 0) - widthOf(/^\s*/.exec(text.slice(from, to))![0], style) * size;
    list = list.map((part) => ({ ...part, x: part.x - left }));
    if (justified && !kept) list = spread(list, text, next === to ? space : Math.min(space, wideOf(list))); // not the last row
    const wide = plain && !justified ? measure(from, inked(from, to)) : reach(list.filter(({ space }) => !space));
    rows.push({ from, to, list, wide, x: kept ? row.x * scale : undefined, step: row?.step && leading === line!.leading ? row.step * scale : leading * size });
  }

  const w = item.width ?? Math.max(size * 0.5, ...rows.map(({ wide }) => wide));
  const share = { left: 0, justify: 0, center: 0.5, right: 1 }[align];
  const { baseline } = FAMILIES[style.family];
  let y = baseline * size;
  const layout: Layout = {
    rows: rows.map(({ from, to, list, wide, x = indent(from) + (w - indent(from) - wide) * share, step }, i) => {
      if (i) y += step;
      const top = item.y + y - ABOVE * size;
      if (item.over) y += fitted(item.over, top, HIGH * size) - top;
      return { from, to, x, y, runs: runsOf(list.map((part) => ({ ...part, x: part.x + x })), text, !own && !justified) };
    }),
    similar: size * (own ? likeness(own.look) : 1), w, h: y + (ROW - baseline) * size, replaced: !!own && parts.some(({ ours }) => ours),
  };
  known.set(item, { edge, layout });
  return layout;
}

/** A part of a text without the marks for where its words can be divided. At its end, that's a hyphen. */
const shown = (text: string, from: number, to: number) => text.slice(from, to).replaceAll(SOFT, "") + (text[to - 1] === SOFT ? "-" : "");

/** The letters of a text that keeps the PDF's own font, on one long row. */
function ownParts({ color, bold, italic }: TextItem, { letters, look: main, text }: Line, scale: number) {
  let by = 0; // our fonts can take more or less room than was thought before they were loaded
  return letters.map(({ look, ...letter }): Part => {
    const style = { family: look.family, bold: bold === main.bold ? look.bold : bold, italic: italic === main.italic ? look.italic : italic };
    const part = { ...letter, look, style, color: color === main.color ? look.color : color, size: look.size * scale * (letter.ours ? likeness(look) : 1), x: letter.x * scale + by, width: letter.width * scale, drop: letter.drop * scale };
    if (!letter.ours) return part;
    part.width = widthOf(shown(text, letter.from, letter.to), style) * part.size;
    by += part.width - letter.width * scale;
    return part;
  });
}

/** The words of a text in one of our fonts, on one long row. Words of the PDF that were bold or in another color still are. */
function ourParts({ line, text, size, color, bold, italic, ...item }: TextItem, scale: number) {
  const usual = styleOf({ ...item, text, size, color, bold, italic });
  const parts: Part[] = [];
  let x = 0;
  for (const { 0: word, index } of text.matchAll(/\s+|\S+/g)) {
    if (/\s/.test(word)) {
      x += widthOf(word.replaceAll("\n", ""), usual) * size;
      continue;
    }
    for (let from = index, to; from < index + word.length; from = to) {
      const at = line ? firstFrom(line.letters, from + 1) - 1 : 0;
      const look = line?.letters[Math.max(0, at)]?.look;
      const other = look ? line!.letters.findIndex((letter, i) => i > at && letter.look !== look) : -1;
      to = other < 0 ? index + word.length : Math.min(index + word.length, Math.max(from + 1, line!.letters[other].from));
      const main = line?.look;
      const style = { family: usual.family, bold: look && bold === main!.bold ? look.bold : bold, italic: look && italic === main!.italic ? look.italic : italic };
      const part = { from, to, char: shown(text, from, to), code: 0, space: false, ours: true as const, drop: 0, look, style, color: look && color === main!.color ? look.color : color, size: look ? look.size * scale : size };
      const width = widthOf(part.char, style) * part.size;
      parts.push({ ...part, x, width });
      x += width;
    }
  }
  return parts;
}

/** Splits the letters of a row where its words end. */
function wordsIn(row: Part[], text: string) {
  const words: Part[][] = [];
  for (const part of row) {
    if (part.space) continue;
    const end = words.at(-1)?.at(-1)!.to;
    if (end !== undefined && !/\s/.test(text.slice(end, part.from))) words.at(-1)!.push(part);
    else words.push([part]);
  }
  return words;
}

/** Moves the words of a row apart, or closer together, until they fill a width. */
function spread(row: Part[], text: string, width: number) {
  const words = wordsIn(row, text);
  if (words.length < 2) return row;
  const gap = (width - words.reduce((sum, word) => sum + reach(word) - leftOf(word), 0)) / (words.length - 1);
  const ends: { to: number; x: number }[] = [];
  let x = 0;
  const placed = words.flatMap((word) => {
    const by = x - leftOf(word);
    x = reach(word) + by;
    ends.push({ to: word.at(-1)!.to, x });
    x += gap;
    return word.map((part) => ({ ...part, x: part.x + by }));
  });
  const blanks = row.filter(({ space }) => space).map((part) => ({ ...part, x: ends.findLast(({ to }) => to <= part.from)?.x ?? 0 }));
  return [...placed, ...blanks].sort((a, b) => a.from - b.from);
}

/** Joins the letters that can be written together. */
function runsOf(row: Part[], text: string, joins: boolean) {
  const runs: Run[] = [];
  for (const { look, ours, style, color, size, ...part } of row) {
    const last = runs.at(-1);
    const own = ours ? undefined : look;
    const alike = last && last.own === own && last.color === color && last.size === size && last.style.bold === style.bold && last.style.italic === style.italic;
    if (alike && (own || joins)) {
      last.to = Math.max(last.to, part.to);
      last.width = Math.max(last.width, part.x + part.width - last.x);
      if (own) last.letters.push(part);
      else last.text = shown(text, last.from, last.to);
    } else runs.push({ from: part.from, to: part.to, x: part.x, width: part.width, text: part.char, size, color, style, own, letters: own ? [part] : [] });
  }
  return runs;
}

/** Where the cursor stands at a point in a text: in which row, and how far from the left of the box. */
export function cursorAt({ text, line, size, family, ...item }: TextItem, { rows }: Layout, at: number) {
  const row = Math.max(0, rows.findLastIndex(({ from }) => from <= at));
  let [x, known] = [rows[row].x, rows[row].from];
  for (const run of rows[row].runs) {
    if (run.from > at) break;
    if (!run.own) [known, x] = [Math.min(at, run.to), run.x + widthOf(shown(text, run.from, Math.min(at, run.to)), run.style) * run.size];
    else for (const { from, to, x: left, width } of run.letters) if (from <= at && to > from) [known, x] = [Math.min(at, to), left + width * Math.min(1, (at - from) / (to - from))];
  }
  const blank = family === "own" && line ? (line.space * size) / line.look.size : widthOf(" ", styleOf({ ...item, text, line, size, family })) * size;
  return { row, x: x + Math.max(0, at - known) * blank };
}

/** The point in a text that's nearest to a place in its box. */
export function nearestTo(item: TextItem, layout: Layout, x: number, y: number, row = layout.rows.findIndex((one) => y < one.y + item.size * 0.35)) {
  const { from, to } = layout.rows.at(row)!;
  const goesOn = to < item.text.length && item.text[to] !== "\n"; // then its end is the start of the next row
  const stops = [...[...new Intl.Segmenter().segment(item.text.slice(from, to))].map(({ index }) => from + index), ...(goesOn ? [] : [to])];
  return stops.reduce((best, one) => (Math.abs(cursorAt(item, layout, one).x - x) < Math.abs(cursorAt(item, layout, best).x - x) ? one : best), from);
}
