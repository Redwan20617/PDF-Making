import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import type { PDFPageProxy } from "pdfjs-dist";
import { around, times, type Box, type Letter, type Line, type Look, type Matrix } from "@/lib/editor";
import { isBijoy } from "@/lib/office";
import { ROW } from "@/lib/type";
import { makesSense, spoken } from "./bangla";
import { findShows, readContents, unpacked, type Show } from "./content";

type Drawn = Letter & { /** In letter heights. */ x: number; /** What the font has for it, also where that should be a space. */ shape: string; text: string; /** Where its text starts and ends in the text of its piece. */ from: number; to: number };
/** Letters written by one command. */
type Piece = {
  /** Its place among the page's commands that write text. Missing inside an embedded form. */
  show?: number;
  letters: Drawn[];
  /** Turns "one letter high" units into the page as it's seen, from its top left corner. */
  matrix: Matrix;
  /** How far the next letters move, in letter heights. */
  length: number;
  font: string;
  /** Missing for anything but one solid color. */
  color?: string;
  /** An outline that makes letters bold, in points. */
  thick: number;
  hidden: boolean;
  /** Which comment or form field it belongs to. */
  field?: number;
};
/** A letter, or letters that can't be told apart, where it stands on the page. `piece` is missing for a gap between words. */
export type Cell = { text: string; box: Box; piece?: number; /** Runs up or down the page. */ turned?: boolean; /** Which comment or form field it belongs to. */ field?: number };
export type PageText = { cells: Cell[]; lines: Line[]; /** How far each command that writes text moves the next, in thousandths of its size. */ gaps: number[]; shows: (number | undefined)[]; /** Which commands write letters that don't show, as on a scan that was read before. */ hidden: boolean[]; /** How much of the page is covered by pictures, from 0 to 1. */ pictured: number; /** Straight lines, across or down, as boxes without a width. */ rules: Box[]; /** Where pictures are. */ pictures: Box[]; /** How each of the pieces looks. */ looks: { bold: boolean; italic: boolean }[]; /** Why search can't find all of its words: it has none, or some or most are stored as other letters than the ones that show. */ unclear?: "empty" | "some" | "wrong" };
/** What else to read. `fields`: words in form fields and comments. `everything`: also what comments say when they're opened, and hidden words wider than they are, because those of a scan stand only roughly over the ones that show. */
export type Also = "fields" | "everything";
/** The letters each font has shown so far, on any page. */
export type Fonts = Map<string, Map<string, Letter>>;

const [ASCENT, DESCENT] = [0.9, -0.24]; // of the letter height, enough for most fonts
const GAP = 0.15; // a distance between letters that reads as a space
const NOTHING = /[\0-\x1f\x7f-\x9f\xad\ufeff\ufffe\uffff]/g; // stand-ins that some apps store for letters without a meaning of their own

function boxOf([a, b, c, d, e, f]: Matrix, from: number, to: number): Box {
  const [xs, ys] = [[], []] as number[][];
  for (const x of [from, to]) for (const y of [DESCENT, ASCENT]) xs.push(a * x + c * y + e), ys.push(b * x + d * y + f);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** The straight lines in a path, across or down. A box that's hardly wider than a line is one too: many apps draw lines that way. */
function linesIn(path: ArrayLike<number>, matrix: Matrix, filled: boolean): Box[] {
  const found: Box[] = [];
  let points: [number, number][] = [];
  let straight = true;
  const at = (i: number): [number, number] => {
    const [x, y] = [path[i], path[i + 1]];
    return [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
  };
  const end = () => {
    if (filled && straight && points.length > 3) {
      const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      if (box.h < 3 && box.w > box.h * 2) found.push({ ...box, y: box.y + box.h / 2, h: 0 });
      else if (box.w < 3 && box.h > box.w * 2) found.push({ ...box, x: box.x + box.w / 2, w: 0 });
    } else if (!filled) {
      points.slice(1).forEach(([x, y], i) => {
        const [fromX, fromY] = points[i];
        if (Math.abs(y - fromY) < 0.5) found.push({ x: Math.min(x, fromX), y, w: Math.abs(x - fromX), h: 0 });
        else if (Math.abs(x - fromX) < 0.5) found.push({ x, y: Math.min(y, fromY), w: 0, h: Math.abs(y - fromY) });
      });
    }
    [points, straight] = [[], true];
  };
  for (let i = 0; i < path.length; ) {
    const kind = path[i++]; // see DrawOPS in PDF.js: move, line, two kinds of curve, close
    if (kind === 0) end();
    if (kind === 0 || kind === 1) (points.push(at(i)), (i += 2));
    else if (kind === 4) points.length && points.push(points[0]);
    else ([straight, i] = [false, i + (kind === 2 ? 6 : 4)]), points.push(at(i - 2));
  }
  end();
  return found;
}

/** Follows the drawing commands, as a reader does, to learn where each letter ends up. */
async function readPieces(page: PDFPageProxy, also?: Also) {
  const { OPS, AnnotationMode } = await import("pdfjs-dist");
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: also ? AnnotationMode.ENABLE : AnnotationMode.DISABLE });
  const view = page.getViewport({ scale: 1 / page.userUnit });
  let now = { matrix: view.transform as Matrix, font: "", size: 0, letter: 0, word: 0, wide: 1, leading: 0, rise: 0, mode: 0, color: "#000000" as string | undefined, edge: "#000000" as string | undefined, line: 1, clear: false };
  const saved: (typeof now)[] = [];
  const fresh = now;
  let [text, line]: Matrix[] = [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]];
  let [forms, shows, fields, pictured] = [0, 0, 0, 0];
  let field: number | undefined;
  const pieces: Piece[] = [];
  const [rules, pictures]: Box[][] = [[], []];
  const gaps: number[] = [];
  const move = (x: number, y: number) => (text = line = times(line, [1, 0, 0, 1, x, y]));
  const restore = () => (now = saved.pop() ?? now);

  fnArray.forEach((command, index) => {
    const args = argsArray[index];
    if (command === OPS.save || command === OPS.beginGroup) saved.push({ ...now });
    else if (command === OPS.restore || command === OPS.endGroup) restore();
    else if (command === OPS.transform) now.matrix = times(now.matrix, args);
    else if (command === OPS.beginAnnotation) {
      forms++;
      field = fields++;
      now = { ...fresh, matrix: times(times(view.transform as Matrix, args[2]), args[3]) };
    } else if (command === OPS.endAnnotation) {
      forms--;
      field = undefined;
    } else if (command === OPS.paintFormXObjectBegin) {
      forms++;
      saved.push({ ...now });
      if (args[0]) now.matrix = times(now.matrix, [...args[0]] as Matrix);
    } else if (command === OPS.paintFormXObjectEnd) {
      forms--;
      restore();
    } else if (command === OPS.beginText) text = line = [1, 0, 0, 1, 0, 0];
    else if (command === OPS.setFont) [now.font, now.size] = args;
    else if (command === OPS.setTextMatrix) text = line = [...args[0]] as Matrix;
    else if (command === OPS.moveText) move(args[0], args[1]);
    else if (command === OPS.setLeadingMoveText) {
      now.leading = -args[1];
      move(args[0], args[1]);
    } else if (command === OPS.nextLine) move(0, -now.leading);
    else if (command === OPS.setLeading) now.leading = args[0];
    else if (command === OPS.setCharSpacing) now.letter = args[0];
    else if (command === OPS.setWordSpacing) now.word = args[0];
    else if (command === OPS.setHScale) now.wide = args[0] / 100;
    else if (command === OPS.setTextRise) now.rise = args[0];
    else if (command === OPS.setTextRenderingMode) now.mode = args[0];
    else if (command === OPS.setFillRGBColor) now.color = args[0];
    else if (command === OPS.setFillColorN) now.color = undefined;
    else if (command === OPS.setStrokeRGBColor) now.edge = args[0];
    else if (command === OPS.setStrokeColorN) now.edge = undefined;
    else if (command === OPS.setLineWidth) now.line = args[0];
    else if (command === OPS.setGState) {
      for (const [key, value] of args[0]) {
        if (key === "Font") [now.font, now.size] = value;
        else if (key === "ca") now.clear = value < 1;
        else if (key === "LW") now.line = value;
      }
    } else if (command === OPS.paintImageXObject || command === OPS.paintInlineImageXObject || command === OPS.paintImageMaskXObject) {
      const [a, b, c, d, e, f] = now.matrix;
      pictured += Math.abs(a * d - b * c) / (view.width * view.height);
      pictures.push({ x: e + Math.min(a, 0) + Math.min(c, 0), y: f + Math.min(b, 0) + Math.min(d, 0), w: Math.abs(a) + Math.abs(c), h: Math.abs(b) + Math.abs(d) });
    } else if (command === OPS.constructPath && args[1][0]?.length && args[0] !== OPS.endPath && field === undefined) {
      const stroked = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(args[0]);
      if (rules.length < 20_000) rules.push(...linesIn(args[1][0], now.matrix, !stroked)); // a map can have millions
    } else if (command === OPS.showText) {
      const { size } = now;
      const font = page.commonObjs.has(now.font) ? page.commonObjs.get(now.font) : undefined;
      const unit = font?.fontMatrix?.[0] || 0.001; // some fonts count in units of their own
      const show = forms ? undefined : shows++;
      let x = 0;
      const letters: Drawn[] = [];
      for (const part of args[0]) {
        if (typeof part === "number") x -= (part * size) / 1000;
        else {
          const space = /^[^\S\0-\x1f]+$/.test(part.unicode); // `isSpace` only tells that its code is 32, which can be any letter
          const shape = part.isInFont || font?.missingFile ? part.fontChar : ""; // a mark that joins letters can have none
          letters.push({ char: space ? " " : shape, shape, code: 0, x: x / size, width: part.width * unit, text: part.unicode, space, from: 0, to: 0 }); // a font can show its space as a box
          x += part.width * unit * size + now.letter + (part.isSpace ? now.word : 0);
        }
      }
      const matrix = times(now.matrix, times(text, [size * now.wide, 0, 0, size, 0, now.rise]));
      if (show !== undefined) gaps[show] = size ? (x / size) * 1000 : 0;
      if (size && letters.length) {
        const scale = Math.sqrt(Math.abs(now.matrix[0] * now.matrix[3] - now.matrix[1] * now.matrix[2]));
        const outlined = now.mode === 2 || now.mode === 6;
        const plain = !now.clear && ![1, 5, 7].includes(now.mode) && (!outlined || now.edge === now.color); // one solid color
        pieces.push({ show, letters, matrix, length: x / size, font: now.font, color: plain ? now.color : undefined, thick: outlined ? now.line * scale : 0, hidden: now.mode === 3 || now.mode === 7, field });
      }
      text = times(text, [1, 0, 0, 1, x * now.wide, 0]);
    }
  });
  const faces = new Map(pieces.map(({ font }) => [font, faceOf(page.commonObjs.has(font) ? page.commonObjs.get(font) : undefined)]));
  return { pieces, gaps, shows, pictured, rules, pictures, faces };
}

/** What comments say, who wrote them, and where links lead. Readers show these on request, not on the page. */
async function readRemarks(page: PDFPageProxy) {
  const view = page.getViewport({ scale: 1 / page.userUnit });
  const drawn = ["FreeText", "Widget", "Popup"]; // their words are on the page, or belong to another comment
  return (await page.getAnnotations()).flatMap(({ subtype, rect: [left, bottom, right, top], titleObj, contentsObj, url }) => {
    const text = drawn.includes(subtype) ? "" : [titleObj?.str, contentsObj?.str, url].filter(Boolean).join(" ");
    const [[a, b], [c, d]] = [view.convertToViewportPoint(left, bottom), view.convertToViewportPoint(right, top)];
    return text ? [{ text, box: { x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b) } }] : [];
  });
}

type Style = Pick<Look, "family" | "bold" | "italic"> & { usable: boolean };

/** Shows a font just as PDF.js draws it. One that isn't in the file can be any font on this device, made bold or slanted. */
const faceOf = (font?: { loadedName?: string; fallbackName?: string; systemFontInfo?: { css?: string } | null; black?: boolean; bold?: boolean; italic?: boolean }): Look["css"] => ({
  fontFamily: font?.systemFontInfo?.css || `"${font?.loadedName}", ${font?.fallbackName ?? "sans-serif"}`,
  fontWeight: font?.black ? 900 : font?.bold ? 700 : 400,
  fontStyle: font?.italic ? "italic" : "normal",
});

const nameOf = (font: PDFDict) => {
  const name = font.lookup(PDFName.of("BaseFont"));
  return name instanceof PDFName ? name.decodeText().replace(/^[A-Z]{6}\+/, "") : "";
};
const withoutStyle = (name: string) => name.replace(/[-,].*$/, "");

/** Whether an old Bangla font is among a page's fonts, or those of the drawings on it. */
function hasBijoy(resources: PDFObject | undefined, seen = new Set<PDFObject>()): boolean {
  if (!(resources instanceof PDFDict) || seen.has(resources)) return false;
  seen.add(resources);
  const listed = (key: string) => {
    const list = resources.lookup(PDFName.of(key));
    return list instanceof PDFDict ? list.keys().map((name) => list.lookup(name)) : [];
  };
  return (
    listed("Font").some((font) => font instanceof PDFDict && isBijoy(withoutStyle(nameOf(font)))) ||
    listed("XObject").some((drawing) => drawing instanceof PDFStream && hasBijoy(drawing.dict.lookup(PDFName.of("Resources")), seen))
  );
}

const BOLD = /bold|black|heavy|medi(?!um)|demi|cmbx|sfbx/i;
const ITALIC = /ital|oblique|slant|cm(ti|sl|mi)|sfti/i;

/** What kind of font it is, from its name and what the file says about it. */
export function styleOf(font: PDFDict): Style {
  const name = nameOf(font);
  const child = font.lookupMaybe(PDFName.of("DescendantFonts"), PDFArray)?.lookupMaybe(0, PDFDict) ?? font;
  const about = child.lookupMaybe(PDFName.of("FontDescriptor"), PDFDict);
  const flags = about?.lookupMaybe(PDFName.of("Flags"), PDFNumber)?.asNumber() ?? 0;
  const family =
    flags & 1 || /mono|nimbusmon|courier|consol|typewriter|cmtt|sftt/i.test(name) ? "mono"
    : /calibri|carlito/i.test(name) ? "calibri"
    : /sans|nimbussan|arial|helvet|gothic|cmss|sfss/i.test(name) ? "sans"
    : flags & 2 || /serif|times|roman|nimbusrom|georgia|garamond|cambria|book|palat|minion|libertin|charter|stix|^cm|^sf[rbt]/i.test(name) ? "serif"
    : "sans";
  return {
    family,
    bold: BOLD.test(name) || !!(flags & 0x40000),
    italic: ITALIC.test(name) || !!(flags & 0x40),
    usable: font.lookup(PDFName.of("Subtype")) !== PDFName.of("Type3") && !isBijoy(withoutStyle(name)),
  };
}

/** The letters whose meaning a font's own list tells. PDF.js guesses the others, and a font with only some letters of Bangla can have any of them where a space should be. Nothing for a font without a list that can be read. */
function meantIn(font?: PDFObject) {
  const list = font instanceof PDFDict ? font.lookup(PDFName.of("ToUnicode")) : undefined;
  let text;
  try {
    text = new TextDecoder("latin1").decode(unpacked(list as PDFStream));
  } catch {
    return undefined;
  }
  const ranges = [...text.matchAll(/beginbf(char|range)([^]*?)endbf/g)].flatMap(([, kind, rows]) =>
    [...rows.matchAll(kind === "char" ? /<([\da-f\s]+)>\s*<[^>]*>/gi : /<([\da-f\s]+)>\s*<([\da-f\s]+)>\s*(?:<[^>]*>|\[[^[\]]*\])/gi)].map(([, first, last = first]) => [first, last].map((code) => parseInt(code.replace(/\s/g, ""), 16))),
  );
  return ranges.length ? (code: number) => ranges.some(([first, last]) => code >= first && code <= last) : undefined;
}

/** Everything written on a page: each letter's place, and the lines whose words can be changed. */
export async function readPage(page: PDFPageProxy, doc: PDFDocument, index: number, fonts: Fonts, also?: Also): Promise<PageText> {
  const { pieces, gaps, shows: count, pictured, rules, pictures, faces } = await readPieces(page, also);
  const everything = also === "everything";
  // The hidden words of a scan were guessed from its picture, and stand only roughly over the words that show.
  const guessed = everything && pieces.some(({ hidden }) => hidden);
  const remarks = everything ? await readRemarks(page) : [];
  page.cleanup();
  const sheet = doc.getPage(index);
  let shows: Show[] = [];
  try {
    shows = findShows(readContents(sheet), doc.context);
  } catch {
    // Contents we can't follow can still be searched and marked, just not changed.
  }
  if (shows.length !== count) shows = [];
  const lengthOf = (list: Piece[]) => list.reduce((sum, { letters }) => sum + letters.length, 0);
  // Only when nothing in it has a meaning: a letter of Bangla can be several shapes, with its text on the first.
  const meaningless = lengthOf(pieces.filter(({ show, letters }) => !shows[show ?? -1]?.actual && letters.every(({ text }) => !text.replace(NOTHING, ""))));

  const list = sheet.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict);
  const styles = new Map<string, Style | undefined>();
  const styleFor = (name?: string) => {
    if (name === undefined) return undefined;
    if (!styles.has(name)) {
      const font = list?.lookup(PDFName.of(name));
      styles.set(name, font instanceof PDFDict ? styleOf(font) : undefined);
    }
    return styles.get(name);
  };

  // The two readings of a page must agree on every letter before any of its text can be changed.
  const bytesPer = new Map<string, number>();
  const meant = new Map<string, ReturnType<typeof meantIn>>();
  const known = pieces.map(({ show, letters, font }) => {
    const codes = show === undefined ? undefined : shows[show]?.codes;
    const bytes = codes && codes.length / letters.length;
    if (!codes || (bytes !== 1 && bytes !== 2) || (bytesPer.get(font) ?? bytes) !== bytes) return false;
    bytesPer.set(font, bytes);
    const chars = fonts.get(font) ?? new Map<string, Letter>();
    fonts.set(font, chars);
    if (!meant.has(font)) meant.set(font, meantIn(list?.lookup(PDFName.of(shows[show!].font ?? ""))));
    letters.forEach((letter, i) => {
      letter.code = bytes === 1 ? codes[i] : (codes[i * 2] << 8) | codes[i * 2 + 1];
      if (letter.space && /^\S+$/.test(shows[show!].actual?.text ?? "")) [letter.char, letter.space] = [letter.shape, false]; // a letter after all
      if (letter.text.replace(NOTHING, "") === letter.text && !chars.has(letter.text) && (meant.get(font)?.(letter.code) ?? true)) chars.set(letter.text, letter);
    });
    return true;
  });

  let cells: Cell[] = [];
  const texts: string[] = []; // of each piece
  const leads = pieces.map((_, i) => i); // the first of the pieces that share a stored text
  let edge = { x: 0, y: 0 }; // where the letters so far end. Marks below or above a letter don't move it back
  /** How far something starts after the edge, the way the text runs. */
  const after = ([a, b, , , x, y]: Matrix) => ((x - edge.x) * a + (y - edge.y) * b) / Math.hypot(a, b);
  const pass = ({ matrix, letters }: Piece, anyway = false) => {
    const [a, b, , , x, y] = matrix;
    const end = Math.max(...letters.map((letter) => letter.x + letter.width)); // not where the pen stops: it can step back for a mark, or ahead for a space
    if (anyway || after(matrix) + end * Math.hypot(a, b) > 0) edge = { x: x + a * end, y: y + b * end };
  };
  const space = () => !/(^|\s)$/.test(cells.at(-1)?.text ?? "") && cells.push({ text: " ", box: { x: 0, y: 0, w: 0, h: 0 } });
  for (let i = 0; i < pieces.length; i++) {
    const { show, matrix, letters, hidden, field } = pieces[i];
    const extra = everything && hidden ? 0.6 : 0;
    const [a, b, c, d, x, y] = matrix;
    const [size, wide] = [Math.hypot(c, d), Math.hypot(a, b)];
    const along = after(matrix) + letters[0].x * wide;
    const away = Math.abs((x - edge.x) * b - (y - edge.y) * a) / wide;
    const sameLine = i > 0 && away < size * 0.3 && along > -size * 2;
    if (!sameLine || along > size * GAP) space();
    pass(pieces[i], !sameLine);
    const turned = Math.abs(matrix[1]) > Math.abs(matrix[0]);
    const actual = show === undefined ? undefined : shows[show]?.actual;
    if (!actual) {
      const first = cells.length;
      letters.forEach(({ text, x, width }, n) => {
        const clean = text.replace(NOTHING, "");
        const box = boxOf(matrix, x - extra, x + width + extra);
        const before = letters[n - 1];
        if (before && x - before.x - before.width > GAP && !/^\s/.test(clean)) space();
        if (clean || cells.length === first) cells.push({ text: clean, box, piece: i, turned, field });
        else cells.at(-1)!.box = around([cells.at(-1)!.box, box]); // part of the letter before it
        letters[n].to = cells.slice(first).reduce((sum, cell) => sum + cell.text.length, 0);
        letters[n].from = clean ? letters[n].to - clean.length : (before?.from ?? 0);
      });
      texts[i] = cells.slice(first).map(({ text }) => text).join("");
      continue;
    }
    // Several commands can share one stored text. It's spread evenly over all of them.
    let last = i;
    while (shows[pieces[last + 1]?.show ?? -1]?.actual?.start === actual.start) last++;
    const box = around(pieces.slice(i, last + 1).map((piece) => boxOf(piece.matrix, -extra, piece.length + extra)));
    const parts = everything ? [actual.text] : [...new Intl.Segmenter("bn").segment(actual.text)].map(({ segment }) => segment);
    parts.forEach((text, n) => cells.push({ text, piece: i, turned, box: turned ? { ...box, y: box.y + (box.h * n) / parts.length, h: box.h / parts.length } : { ...box, x: box.x + (box.w * n) / parts.length, w: box.w / parts.length } }));
    texts[i] = actual.text;
    for (const letter of letters) [letter.from, letter.to] = [0, actual.text.length];
    for (; i < last; i++) {
      texts[i + 1] = "";
      leads[i + 1] = leads[i];
      pass(pieces[i + 1]);
      for (const letter of pieces[i + 1].letters) [letter.from, letter.to] = [-actual.text.length, 0];
    }
  }
  cells = spoken(cells);
  // Shapes with the wrong letters behind them would come out as wrong words, so nothing in their fonts is offered.
  const hasBangla = (chars: Map<string, Letter>) => [...chars.keys()].some((char) => /[\u0980-\u09ff]/.test(char));
  const words = cells.map(({ text }) => text).join("");
  const sense = makesSense(words);
  const unknown = words.match(/[\ue000-\uf8ff\ufffd]/g)?.length ?? 0; // often only the bullets of a list
  const unclear =
    !words.trim() ? "empty"
    : !sense || hasBijoy(sheet.node.Resources()) || meaningless > lengthOf(pieces) * 0.02 || unknown > words.length * 0.05 ? "wrong"
    : guessed || unknown ? "some"
    : undefined;
  for (const { text, box } of remarks) {
    space();
    cells.push({ text, box, piece: -1 });
  }
  const wrong = new Set(sense ? [] : [...fonts].flatMap(([font, chars]) => (hasBangla(chars) ? [font] : [])));

  const looks = pieces.map(({ show, font, thick, matrix: [a, b, c, d] }) => {
    const style = styleFor(shows[show ?? -1]?.font);
    const name = style || !page.commonObjs.has(font) ? "" : `${page.commonObjs.get(font)?.name}`; // of a drawing's own font
    return { bold: thick > 0 || (style?.bold ?? BOLD.test(name)), italic: (style?.italic ?? ITALIC.test(name)) || Math.abs(a * c + b * d) > 0.1 * Math.hypot(a, b) * Math.hypot(c, d) };
  });

  return { cells, gaps, rules, pictures, looks, shows: pieces.map(({ show }) => show), hidden: pieces.map(({ hidden }) => hidden), pictured, unclear, lines: findLines() };

  /** Letters side by side in one font, size and color become a line that can be changed. */
  function findLines() {
    const usable = pieces.flatMap((piece, i) => {
      const { matrix: [a, b, c, d, e, f], show, hidden, color, letters, font } = piece;
      const style = styleFor(show === undefined ? undefined : shows[show]?.font);
      if (!known[i] || !style?.usable || hidden || !color || a <= 0 || d >= 0 || Math.abs(b) > a * 0.01) return [];
      if (page.commonObjs.get(font)?.vertical || /[\ue000-\uf8ff\ufffd]/.test(texts[i]) || wrong.has(font)) return [];
      const size = -d;
      return [{ ...piece, color, i, style, show: show!, name: shows[show!].font!, x: e, y: f, size, stretch: a / size, slant: c / size, letters }];
    });
    // From left to right, but shapes that nearly overlap keep the order they have in the file.
    usable.sort((a, b) => {
      const size = Math.min(a.size, b.size);
      const [left, right] = [a, b].map(({ i }) => pieces[leads[i]].matrix[4]);
      return Math.abs(a.y - b.y) >= size * 0.2 ? a.y - b.y : Math.abs(left - right) < size * 0.3 ? a.i - b.i : left - right;
    });

    const groups: (typeof usable)[] = [];
    for (const piece of usable) {
      const last = groups.at(-1)?.[0];
      const gap = last ? piece.x - Math.max(...groups.at(-1)!.map(({ x, length, size, stretch }) => x + length * size * stretch)) : 0;
      const joins =
        last && last.font === piece.font && last.color === piece.color && last.thick === piece.thick && Math.abs(last.size - piece.size) < 0.1 && Math.abs(last.stretch - piece.stretch) < 0.02 &&
        Math.abs(last.slant - piece.slant) < 0.02 && Math.abs(last.y - piece.y) < piece.size * 0.2 && gap > -piece.size * 1.5 && gap < piece.size;
      if (joins) groups.at(-1)!.push(piece);
      else groups.push([piece]);
    }
    const looks = new Map<string, Look>();
    return groups.flatMap((group): Line[] => {
      const { size, stretch, slant, thick, color, font, name, style } = group[0];
      const x = Math.min(...group.map((piece) => piece.x));
      const heights = group.flatMap((piece) => piece.letters.map(() => piece.y)).sort((a, b) => a - b);
      const y = heights[heights.length >> 1]; // where most letters stand
      let text = "";
      const letters: (Letter & { x: number; drop: number; from: number; to: number })[] = [];
      for (const [n, piece] of group.entries()) {
        const at = (piece.x - x) / (size * stretch);
        if (n && at + piece.letters[0].x - Math.max(...letters.map((letter) => letter.x + letter.width)) > GAP && !/\s$/.test(text) && /^\S/.test(texts[piece.i])) text += " ";
        letters.push(...piece.letters.map((letter) => ({ char: letter.char, code: letter.code, width: letter.width, x: at + letter.x, drop: (piece.y - y) / size, space: letter.space, from: text.length + letter.from, to: text.length + letter.to })));
        text += texts[piece.i];
      }
      // How wide a space is here, counting what was added to make the line fill its column.
      const inked = letters.filter((letter) => !letter.space);
      const spaces = inked.flatMap((letter, n) => (n && letter.x - inked[n - 1].x - inked[n - 1].width > GAP ? [letter.x - inked[n - 1].x - inked[n - 1].width] : []));
      const gap = spaces.length ? spaces.reduce((sum, wide) => sum + wide, 0) / spaces.length : (fonts.get(font)?.get(" ")?.width ?? 0.28);
      // The boxes only keep track of where each part of the text came from.
      const ordered = spoken(Array.from(text, (char, x) => ({ text: char, box: { x, y: 0, w: 1, h: 0 }, piece: 0 })));
      text = "";
      const moved = ordered.map(({ text: part, box }) => {
        text += part;
        return { from: box.x, to: box.x + box.w, start: text.length - part.length, end: text.length };
      });
      for (const letter of letters) {
        const parts = moved.filter(({ from, to }) => from < letter.to && to > letter.from);
        if (parts.length) [letter.from, letter.to] = [parts[0].start, parts.at(-1)!.end];
      }
      if (!text.trim()) return [];
      const unit = size * stretch;
      const key = [font, color, size.toFixed(2), stretch.toFixed(3), slant.toFixed(2), thick.toFixed(2)].join(" ");
      const look = looks.get(key) ?? { font, css: faces.get(font)!, name, bytes: bytesPer.get(font)!, known: fonts.get(font)!, size, stretch, slant, thick, color, family: style.family, bold: style.bold || thick > 0, italic: style.italic || slant > 0.1 };
      looks.set(key, look);
      return [{
        shows: group.map(({ show }) => show), text, x, y, width: Math.max(...letters.map((letter) => letter.x + letter.width)) * unit, space: gap * unit, look, leading: ROW, align: "left", rows: [{ from: 0, to: text.length, x: 0, step: 0 }],
        letters: letters.map((letter) => ({ ...letter, x: letter.x * unit, width: letter.width * unit, drop: letter.drop * size, look })).sort((a, b) => a.from - b.from || a.to - b.to),
      }];
    });
  }
}

/** One box for each run of letters on the same line. */
export function boxesOf(cells: Cell[]): Box[] {
  const boxes: Box[] = [];
  let before: Cell | undefined;
  for (const cell of cells) {
    if (cell.piece === undefined) continue;
    const last = boxes.at(-1);
    // Text that runs up or down the page is measured the same way, on its side.
    const [a, b] = [last, cell.box].map((box) => (box && cell.turned ? { x: box.y, y: box.x, w: box.h, h: box.w } : box));
    const level = a && b && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) * 0.5;
    if (last && level && before?.turned === cell.turned && Math.max(b.x - a.x - a.w, a.x - b.x - b.w) < b.h * 2) boxes[boxes.length - 1] = around([last, cell.box]);
    else boxes.push(cell.box);
    before = cell;
  }
  return boxes;
}
