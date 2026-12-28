import { strFromU8, unzipSync, type Unzipped } from "fflate";
import { asRoman } from "./page-reader";
import { PdfError } from "./pdf/error";
import { drawShape, themeOf } from "./word-shapes";
import { mathOf } from "./word-math";
import { attrs, kid, kids, safe, type Spot } from "./word-xml";

// Turns a Word file into HTML that looks the same, for lib/pdf/from-word.ts to lay out. Lengths are points.
/** Something that lies over or under the text, at its own place on the page. */
export type Loose = { by: string; behind: boolean; w: number; h: number; x: Spot; y: Spot; html: string };
type Slots = Partial<Record<"default" | "first" | "even", string>>;
export type Section = {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** From the edge of the paper to the header and the footer. */
  header: number;
  footer: number;
  columns: number;
  gap: number;
  starts: "nextPage" | "continuous" | "evenPage" | "oddPage";
  headers: Slots;
  footers: Slots;
  /** The first page has a header and a footer of its own. */
  titled: boolean;
  firstNumber?: number;
  numbers: string;
  /** Styles of the lines around the page. */
  frame?: string;
  html: string;
};
export type Word = {
  css: string;
  sections: Section[];
  /** Footnotes, in order, with the section in which each is. */
  notes: { section: number; html: string }[];
  loose: Loose[];
  evenOdd: boolean;
  background?: string;
  title: string;
  /** Fonts in use that aren't the ones we have. */
  fonts: string[];
  /** What this can't draw. */
  missing: { pictures: number; charts: number };
  /** Between tab stops that nobody set. */
  usualTab: number;
  /** Words were marked as added or deleted. */
  changed: boolean;
};
/** Stand in for numbers that are known when all pages are. */
export const PAGE = "\u0001page\u0001";
export const PAGES = "\u0001pages\u0001";

/** How wide its columns are. */
export const columnOf = ({ width, left, right, columns, gap }: Section) => (width - left - right - gap * (columns - 1)) / columns;
/** How far something of width `w` is from the left of the paper. */
export function leftOf({ from, align, off = 0 }: Spot, w: number, page: Section, column: { left: number; width: number }) {
  const inner = page.width - page.left - page.right;
  const [start, room] = { page: [0, page.width], margin: [page.left, inner], leftMargin: [0, page.left], rightMargin: [page.width - page.right, page.right] }[from] ?? [column.left, column.width];
  return start + (align ? ({ center: (room - w) / 2, right: room - w, outside: room - w }[align] ?? 0) : off);
}
/** How far something of height `h` is from the top of the paper. `text` is where its paragraph is. */
export function topOf({ from, align, off = 0 }: Spot, h: number, page: Section, text: number) {
  const inner = page.height - page.top - page.bottom;
  const [start, room] = { page: [0, page.height], margin: [page.top, inner], topMargin: [0, page.top], bottomMargin: [page.height - page.bottom, page.bottom] }[from] ?? [text, 0];
  return start + (align ? ({ center: (room - h) / 2, bottom: room - h, outside: room - h }[align] ?? 0) : off);
}
const byText = ({ from }: Spot) => !/^(page|margin|topMargin|bottomMargin)$/.test(from);

type Look = Record<string, Record<string, string>>;
type Style = { base?: string; p: Look; r: Look; table: Look; cell: Look; row: Look; parts: Map<string, { p: Look; r: Look; cell: Look; table: Look }> };
type Level = { start: number; format: string; text: string; after: string; align: string; restart?: number; legal: boolean; p: Look; r: Look };
type Links = Map<string, { target: string; outside: boolean }>;
/** Where a text is: its links, what it takes from the table around it, and how things with their own place are put. */
type Place = { links: Links; folder: string; in: "flow" | "page" | "box"; section: number; p?: Look; r?: Look; ink?: string; note?: string; width: number };
type Field = { code: string; result: boolean; link?: string; done?: boolean };

const MOST = 500 * 1024 ** 2; // bytes, unpacked
const FLAT = /^(pBdr|numPr|tblBorders|tcBorders|tblCellMar|tcMar|pgBorders)$/;
const tw = (twips: string | undefined) => (parseFloat(twips ?? "") || 0) / 20;
const n = (value: number) => String(Math.round(value * 100) / 100);
const isOn = (value: Record<string, string> | undefined) => !!value && !/^(0|false|off|none)$/.test(value.val ?? "1");
const COMPLEX = "\\u0590-\\u109f\\u200c\\u200d\\ufb1d-\\ufdff\\ufe70-\\ufefc"; // scripts that Word calls complex, and gives a font and size of their own
const BY_SCRIPT = new RegExp(`(?:[${COMPLEX}]+(?:\\s+(?=[${COMPLEX}]))?)+|[^${COMPLEX}]+`, "g");

/** How high a row is, in letter heights, in fonts that we don't have. */
const ROWS: [RegExp, number][] = [[/calibri|carlito/i, 1.2207], [/courier|cousine/i, 1.1328], [/cambria|caladea/i, 1.1724], [/georgia/i, 1.1362], [/verdana/i, 1.2153], [/tahoma/i, 1.207], [/segoe/i, 1.3301], [/trebuchet/i, 1.1611], [/aptos/i, 1.2207]];
const SAME = /^(calibri( light)?|carlito|arial|arimo|helvetica|liberation (sans|serif|mono)|times( new roman)?|tinos|courier( new)?|cousine|symbol|wingdings( [23])?|webdings|noto (sans|serif) bengali|ms gothic|segoe ui (symbol|emoji)|cambria math)$/i;

// Letters of the fonts Symbol and Wingdings, which draw signs in place of letters.
const SYMBOL: Record<number, string> = { 0x44: "Δ", 0x46: "Φ", 0x47: "Γ", 0x4c: "Λ", 0x50: "Π", 0x51: "Θ", 0x53: "Σ", 0x57: "Ω", 0x59: "Ψ", 0x61: "α", 0x62: "β", 0x63: "χ", 0x64: "δ", 0x65: "ε", 0x66: "φ", 0x67: "γ", 0x68: "η", 0x69: "ι", 0x6b: "κ", 0x6c: "λ", 0x6d: "μ", 0x6e: "ν", 0x70: "π", 0x71: "θ", 0x72: "ρ", 0x73: "σ", 0x74: "τ", 0x77: "ω", 0x78: "ξ", 0x79: "ψ", 0x7a: "ζ", 0xa3: "≤", 0xa5: "∞", 0xac: "←", 0xad: "↑", 0xae: "→", 0xaf: "↓", 0xb0: "°", 0xb1: "±", 0xb3: "≥", 0xb4: "×", 0xb7: "•", 0xb8: "÷", 0xb9: "≠", 0xba: "≡", 0xbb: "≈", 0xce: "∈", 0xd6: "√", 0xd7: "·", 0xde: "⇒", 0xe5: "∑", 0xf2: "∫" };
const WINGDINGS: Record<number, string> = { 0x28: "☎", 0x2a: "✉", 0x46: "☞", 0x4a: "☺", 0x6c: "●", 0x6d: "○", 0x6e: "■", 0x6f: "□", 0x71: "❑", 0x72: "❒", 0x73: "⬧", 0x74: "⧫", 0x75: "◆", 0x76: "❖", 0x77: "⬥", 0x9e: "·", 0x9f: "•", 0xa1: "○", 0xa7: "▪", 0xa8: "◻", 0xab: "★", 0xd8: "➢", 0xdf: "←", 0xe0: "→", 0xe1: "↑", 0xe2: "↓", 0xe8: "➔", 0xf0: "⇨", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑" };
const signOf = (font: string, text: string) =>
  text.replace(/[\u0021-\u00ff\uf020-\uf0ff]/g, (letter) => {
    const code = letter.charCodeAt(0) & 0xff;
    return (/wingdings|webdings/i.test(font) ? WINGDINGS : SYMBOL)[code] ?? (letter.charCodeAt(0) > 0xff ? "•" : letter);
  });
const isSigns = (font: string | undefined) => /^(symbol|wingdings|webdings)/i.test(font ?? "");

/** A number as Word writes it in lists and on pages. */
export function numberIn(format: string, count: number) {
  if (/roman/i.test(format)) return format === "upperRoman" ? asRoman(count).toUpperCase() : asRoman(count);
  if (/Letter/.test(format) && count > 0) {
    const letters = String.fromCharCode(97 + ((count - 1) % 26)).repeat(Math.ceil(count / 26));
    return format === "upperLetter" ? letters.toUpperCase() : letters;
  }
  if (format === "decimalZero") return String(count).padStart(2, "0");
  if (format === "ordinal") return `${count}${/1\d$/.test(String(count)) ? "th" : (["th", "st", "nd", "rd"][count % 10] ?? "th")}`;
  if (format === "numberInDash") return `- ${count} -`;
  return format === "none" ? "" : String(count);
}

/** Later ones win. For places, fonts and space, they add up. */
function merge(...all: (Look | undefined)[]): Look {
  const out: Look = {};
  for (const look of all) {
    for (const name in look) {
      if (name === "ind" || name === "spacing" || name === "rFonts") {
        const old = { ...out[name] };
        if (look[name].firstLine) delete old.hanging;
        if (look[name].hanging) delete old.firstLine;
        out[name] = { ...old, ...look[name] };
      } else out[name] = look[name];
    }
  }
  return out;
}

const hexIn = (value: string | undefined) => /^#?([0-9a-f]{6})$/i.exec(value ?? "")?.[1].replace(/^/, "#");
/** What `shd` paints. */
function shade(shd: Record<string, string> | undefined) {
  if (!shd || shd.val === "nil") return undefined;
  const hex = (value: string | undefined, other: string) => hexIn(value)?.slice(1) ?? other;
  const share = shd.val === "solid" ? 1 : parseInt(/^pct(\d+)/.exec(shd.val ?? "")?.[1] ?? "0") / 100;
  if (!share && !hexIn(shd.fill)) return undefined;
  const [back, front] = [hex(shd.fill, "ffffff"), hex(shd.color, "000000")];
  return `#${[0, 2, 4].map((at) => Math.round(parseInt(back.slice(at, at + 2), 16) * (1 - share) + parseInt(front.slice(at, at + 2), 16) * share).toString(16).padStart(2, "0")).join("")}`;
}
/** Text without a color of its own is white on something dark. */
const inkOn = (color: string) => ([1, 3, 5].reduce((sum, at, i) => sum + parseInt(color.slice(at, at + 2), 16) * [0.3, 0.59, 0.11][i], 0) < 64 ? "#ffffff" : "#000000");

function line(side: Record<string, string> | undefined) {
  if (!side || /^(nil|none)$/.test(side.val ?? "none")) return "none";
  const kind = /double|triple|thinThick|thickThin/i.test(side.val) ? "double" : /dot/i.test(side.val) && !/dash/i.test(side.val) ? "dotted" : /dash/i.test(side.val) ? "dashed" : "solid";
  const thick = Math.max(0.5, (parseFloat(side.sz) || 4) / 8) * (kind === "double" ? 3 : 1);
  return `${n(thick)}pt ${kind} ${hexIn(side.color) ?? "#000"}`;
}
const thickness = (css: string) => parseFloat(css) || 0;

function unpack(bytes: Uint8Array): Unzipped {
  let size = 0;
  try {
    const parts = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!/\.(xml|rels)$|\/media\//i.test(name) || size > MOST) return false;
        size += originalSize;
        return size <= MOST;
      },
    });
    if (size <= MOST) return parts;
  } catch {
    throw new PdfError("This file is damaged, or isn't really a Word file.");
  }
  throw new PdfError("This file is too large when it's unpacked. Make its pictures smaller in Word, then try again.");
}

/** Checks a file without reading all of it. */
export async function checkWord(file: File) {
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (start[0] === 0x50 && start[1] === 0x4b) return;
  if (start[0] !== 0xd0 || start[1] !== 0xcf) throw new PdfError("This file is damaged, or isn't really a Word file.");
  const locked = strFromU8(new Uint8Array(await file.arrayBuffer()), true).includes("E\0n\0c\0r\0y\0p\0t\0e\0d\0P\0a\0c\0k\0a\0g\0e");
  throw new PdfError(locked ? "This file is locked with a password. Open it in Word, remove the password, save it, and use the new file." : "This is the old Word format (DOC). Open the file in Word, choose “Save as” and “Word Document (.docx)”, and use the new file.");
}

export async function openWord(file: File): Promise<Word> {
  await checkWord(file);
  const parts = unpack(new Uint8Array(await file.arrayBuffer()));
  const parser = new DOMParser();
  const xml = (path: string | undefined) => {
    const bytes = path === undefined ? undefined : (parts[path] ?? parts[Object.keys(parts).find((name) => name.toLowerCase() === path.toLowerCase()) ?? ""]);
    const root = bytes && parser.parseFromString(new TextDecoder(bytes[0] === 0xff ? "utf-16le" : bytes[0] === 0xfe ? "utf-16be" : "utf-8").decode(bytes), "text/xml").documentElement;
    return root && !root.getElementsByTagName("parsererror").length ? root : undefined;
  };
  const linksOf = (path: string): Links => {
    const [, folder, name] = /^(.*\/)?([^/]*)$/.exec(path)!;
    return new Map(kids(xml(`${folder ?? ""}_rels/${name}.rels`), "Relationship").map((one) => {
      const { Id, Target = "", TargetMode, Type = "" } = attrs(one);
      const target = TargetMode === "External" ? Target : new URL(Target, `file:///${folder ?? ""}`).pathname.slice(1);
      return [Id, { target, outside: TargetMode === "External", kind: Type.split("/").pop() }];
    }));
  };
  const main = [...linksOf("")].map(([, link]) => link as { target: string; kind?: string }).find(({ kind }) => kind === "officeDocument")?.target ?? "word/document.xml";
  const body = kid(xml(main), "body");
  if (!body) throw new PdfError("This file is damaged, or isn't really a Word file.");
  const links = linksOf(main);
  const partOf = (kind: string) => [...links.values()].map((link) => link as { target: string; kind?: string }).find((link) => link.kind === kind)?.target;
  const theme = themeOf(xml(partOf("theme")));

  /** What an element says about the look of a text, a table or a page. */
  function lookOf(one: Element | undefined | null): Look {
    const out: Look = {};
    for (const part of one?.children ?? []) {
      const name = part.localName;
      const side = (word: string) => ({ start: "left", end: "right" })[word] ?? word;
      if (FLAT.test(name)) for (const more of part.children) out[`${name}.${side(more.localName)}`] = attrs(more);
      else if (name === "tabs") for (const tab of part.children) out[`tab@${attrs(tab).pos}`] = attrs(tab);
      else if (name === "ind") out.ind = Object.fromEntries(Object.entries(attrs(part)).map(([word, value]) => [side(word), value]));
      else if (name === "rFonts") {
        const said = attrs(part);
        for (const [word, way] of [["ascii", "asciiTheme"], ["hAnsi", "hAnsiTheme"], ["cs", "cstheme"]]) if (said[way]) said[word] = (theme.fonts[/^major/.test(said[way]) ? "major" : "minor"] ?? {})[word === "cs" ? "cs" : "latin"] || said[word];
        out.rFonts = Object.fromEntries(Object.entries(said).filter(([word, value]) => /^(ascii|hAnsi|cs)$/.test(word) && value));
      } else out[name] = attrs(part);
    }
    return out;
  }

  // Styles
  const sheet = xml(partOf("styles"));
  const defaults = { p: lookOf(kid(kid(kid(sheet, "docDefaults"), "pPrDefault"), "pPr")), r: lookOf(kid(kid(kid(sheet, "docDefaults"), "rPrDefault"), "rPr")) };
  const styles = new Map<string, Style>();
  const usual: Record<string, string> = {};
  for (const one of kids(sheet, "style")) {
    const { styleId, type, default: first } = attrs(one);
    if (first === "1" || first === "true") usual[type] = styleId;
    const part = (from: Element) => ({ p: lookOf(kid(from, "pPr")), r: lookOf(kid(from, "rPr")), cell: lookOf(kid(from, "tcPr")), table: lookOf(kid(from, "tblPr")) });
    styles.set(styleId, { base: attrs(kid(one, "basedOn")).val, ...part(one), row: lookOf(kid(one, "trPr")), parts: new Map(kids(one, "tblStylePr").map((more) => [attrs(more).type, part(more)])) });
  }
  const chains = new Map<string, Style>();
  /** A style with everything it takes from others. */
  function styleOf(id: string | undefined, seen: string[] = []): Style | undefined {
    const own = id === undefined ? undefined : styles.get(id);
    if (!own || seen.includes(id!)) return undefined;
    if (!chains.has(id!)) {
      const base = styleOf(own.base, [...seen, id!]);
      const numbered = own.p["numPr.numId"] && levelOf(own.p["numPr.numId"].val, own.p["numPr.ilvl"]?.val);
      const names = new Set([...(base?.parts.keys() ?? []), ...own.parts.keys()]);
      const part = (name: string) => {
        const [a, b] = [base?.parts.get(name), own.parts.get(name)];
        return { p: merge(a?.p, b?.p), r: merge(a?.r, b?.r), cell: merge(a?.cell, b?.cell), table: merge(a?.table, b?.table) };
      };
      chains.set(id!, { p: merge(base?.p, numbered ? numbered.p : undefined, own.p), r: merge(base?.r, own.r), table: merge(base?.table, own.table), cell: merge(base?.cell, own.cell), row: merge(base?.row, own.row), parts: new Map([...names].map((name) => [name, part(name)])) });
    }
    return chains.get(id!);
  }

  // Lists
  const lists = xml(partOf("numbering"));
  const levelIn = (one: Element): Level => {
    const say = (name: string) => attrs(kid(one, name)).val as string | undefined;
    return { start: parseInt(say("start") ?? "1"), format: say("numFmt") ?? "decimal", text: say("lvlText") ?? "", after: say("suff") ?? "tab", align: say("lvlJc") ?? "left", restart: say("lvlRestart") === undefined ? undefined : parseInt(say("lvlRestart")!), legal: isOn(kid(one, "isLgl") && attrs(kid(one, "isLgl"))), p: lookOf(kid(one, "pPr")), r: lookOf(kid(one, "rPr")) };
  };
  const abstract = new Map(kids(lists, "abstractNum").map((one) => [attrs(one).abstractNumId, one]));
  const nums = new Map(kids(lists, "num").map((one) => {
    let id = attrs(kid(one, "abstractNumId")).val;
    const linked = attrs(kid(abstract.get(id), "numStyleLink")).val;
    if (linked) id = [...abstract].find(([, other]) => attrs(kid(other, "styleLink")).val === linked)?.[0] ?? id;
    const levels = new Map(kids(abstract.get(id), "lvl").map((level) => [attrs(level).ilvl, levelIn(level)]));
    const again = new Map<string, number>();
    for (const change of kids(one, "lvlOverride")) {
      const { ilvl } = attrs(change);
      if (kid(change, "lvl")) levels.set(ilvl, levelIn(kid(change, "lvl")!));
      if (kid(change, "startOverride")) again.set(ilvl, parseInt(attrs(kid(change, "startOverride")).val));
    }
    return [attrs(one).numId, { id, levels, again }];
  }));
  const levelOf = (num: string | undefined, level = "0") => nums.get(num ?? "")?.levels.get(level);
  const counts = new Map<string, (number | undefined)[]>();
  const begun = new Set<string>();
  /** Counts on in a list, and says what stands before the text. */
  function markOf(num: string, level: string) {
    const { id, levels, again } = nums.get(num)!;
    const at = parseInt(level);
    if (!counts.has(id)) counts.set(id, []);
    const count = counts.get(id)!;
    if (again.has(level) && !begun.has(`${num} ${level}`)) count[at] = again.get(level)! - 1;
    begun.add(`${num} ${level}`);
    count[at] = (count[at] ?? levels.get(level)!.start - 1) + 1;
    for (let below = at + 1; below < 9; below++) if (levels.get(String(below))?.restart !== 0) count[below] = undefined;
    const { text, legal, format } = levels.get(level)!;
    if (format === "bullet") return text;
    return text.replace(/%(\d)/g, (_, digit) => {
      const one = levels.get(String(digit - 1));
      return numberIn(legal && digit - 1 !== at ? "decimal" : (one?.format ?? "decimal"), count[digit - 1] ?? one?.start ?? 1);
    });
  }

  // The rest of what the file says about itself
  const settings = xml(partOf("settings"));
  const evenOdd = isOn(kid(settings, "evenAndOddHeaders") && attrs(kid(settings, "evenAndOddHeaders")));
  const adds = isOn(kid(kid(settings, "compat"), "doNotUseHTMLParagraphAutoSpacing") && attrs(kid(kid(settings, "compat"), "doNotUseHTMLParagraphAutoSpacing"))); // else the larger of two spaces counts, as in HTML
  const mode = parseInt(attrs(kids(kid(settings, "compat"), "compatSetting").find((one) => attrs(one).name === "compatibilityMode")).val ?? "12");
  const kinds = new Map(kids(xml(partOf("fontTable")), "font").map((one) => [attrs(one).name, attrs(kid(one, "family")).val]));
  const back = isOn(kid(settings, "displayBackgroundShape") && attrs(kid(settings, "displayBackgroundShape"))) ? attrs(kid(body.parentElement, "background")).color : undefined;

  const word: Word = { css: "", sections: [], notes: [], loose: [], evenOdd, background: hexIn(back), title: "", fonts: [], missing: { pictures: 0, charts: 0 }, usualTab: tw(attrs(kid(settings, "defaultTabStop")).val) || 36, changed: false };
  word.title = [...(xml("docProps/core.xml")?.children ?? [])].find(({ localName }) => localName === "title")?.textContent?.trim() ?? "";
  const fonts = new Set<string>();
  const classes = new Map<string, string>();
  const classFor = (css: string) => classes.get(css) ?? classes.set(css, `r${classes.size}`).get(css)!;
  const pictures = new Map<string, string | undefined>();
  let ids = 0;

  function pictureAt(place: Pick<Place, "links">, id: string | undefined) {
    const link = place.links.get(id ?? "");
    if (!link || link.outside) return void word.missing.pictures++;
    if (!pictures.has(link.target)) {
      const bytes = parts[link.target];
      const kind = { png: "png", jpg: "jpeg", jpeg: "jpeg", jpe: "jpeg", gif: "gif", bmp: "bmp", webp: "webp", svg: "svg+xml" }[link.target.split(".").pop()!.toLowerCase()];
      let letters = "";
      if (bytes && kind) for (let at = 0; at < bytes.length; at += 0x8000) letters += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      pictures.set(link.target, letters ? `data:image/${kind};base64,${btoa(letters)}` : undefined);
    }
    const src = pictures.get(link.target);
    if (!src) word.missing.pictures++; // such as EMF drawings, which browsers can't show
    return src;
  }

  type Lines = { rule: string; value: number };
  const linesOf = (look: Look): Lines => ({ rule: look.spacing?.lineRule ?? "auto", value: look.spacing?.line ? parseFloat(look.spacing.line) : 240 });

  /** The CSS of a text. */
  function cssOf(look: Look, complex: boolean, lines: Lines, ink: string | undefined, small = false) {
    let font = (complex ? look.rFonts?.cs : (look.rFonts?.ascii ?? look.rFonts?.hAnsi)) ?? "Times New Roman";
    if (complex && !/sans|nirmala|siliguri|arial|calibri|segoe|tahoma/i.test(font)) fonts.add(font), (font = "Noto Serif Bengali"); // the most like Nikosh, SolaimanLipi and Vrinda
    else if (isSigns(font)) font = "Times New Roman"; // its dots are the most alike
    else fonts.add(font);
    let size = (parseFloat((complex ? look.szCs : look.sz)?.val ?? "20") || 20) / 2;
    const rows = complex ? 1.2 : (ROWS.find(([known]) => known.test(font))?.[1] ?? 1.1499);
    const lift = look.vertAlign?.val;
    const raised = lift === "superscript" || lift === "subscript";
    const full = size;
    if (raised) size *= 0.65;
    if (small) size *= 0.8;
    const high = raised ? "0" : lines.rule === "exact" ? `${n(lines.value / 20)}pt` : lines.rule === "atLeast" ? `${n(Math.max(lines.value / 20, rows * full))}pt` : `${n((lines.value / 240) * rows * full)}pt`;
    const behind = look.highlight && look.highlight.val !== "none" ? ({ darkYellow: "#808000", lightGray: "#c0c0c0", darkGray: "#808080", green: "#00ff00", darkGreen: "#008000", cyan: "#00ffff", darkCyan: "#008080", magenta: "#ff00ff", darkMagenta: "#800080" }[look.highlight.val] ?? look.highlight.val) : shade(look.shd);
    const color = hexIn(look.color?.val) ?? (behind?.startsWith("#") ? inkOn(behind) : (ink ?? "#000"));
    const under = [look.u && !/^none$/.test(look.u.val ?? "single") && "underline", (isOn(look.strike) || isOn(look.dstrike)) && "line-through"].filter(Boolean).join(" ");
    const kind = { swiss: "sans-serif", modern: "monospace", roman: "serif" }[kinds.get(font) ?? ""] ?? (/sans|gothic|aptos|grotesk/i.test(font) ? "sans-serif" : "serif");
    return [
      `font:${isOn(complex ? look.iCs : look.i) ? "italic " : ""}${isOn(complex ? look.bCs : look.b) ? 700 : 400} ${n(size)}pt/${high} '${font.replace(/['"\\;{}]/g, "")}',${kind}`,
      `color:${color}`,
      under && `text-decoration:${under}`,
      behind && `background:${behind}`,
      look.spacing?.val && parseFloat(look.spacing.val) !== 0 && `letter-spacing:${n(tw(look.spacing.val))}pt`,
      raised && `vertical-align:${lift === "superscript" ? 0.5 : -0.2}em`,
      look.position?.val && `vertical-align:${n(parseFloat(look.position.val) / 2)}pt`,
      isOn(look.caps) && "text-transform:uppercase",
      (complex || (look.kern && parseFloat(look.kern.val) <= full * 2 && parseFloat(look.kern.val) > 0)) || "font-kerning:none",
      complex || (look.ligatures && look.ligatures.val !== "none") || "font-variant-ligatures:none",
    ].filter((css) => typeof css === "string" && css).join(";");
  }

  /** Text in its look, split where the script changes. */
  function span(text: string, look: Look, lines: Lines, ink: string | undefined) {
    if (isSigns(look.rFonts?.ascii)) text = signOf(look.rFonts.ascii, text);
    const all = isOn(look.cs) || isOn(look.rtl);
    const pieces = all ? [text] : (text.match(BY_SCRIPT) ?? []);
    return pieces.map((piece) => {
      const complex = all || new RegExp(`[${COMPLEX}]`).test(piece);
      const small = isOn(look.smallCaps) && !isOn(look.caps);
      return (small ? piece.split(/(\p{Ll}+)/u) : [piece]).filter(Boolean).map((part) => {
        const low = small && /^\p{Ll}/u.test(part);
        const css = cssOf(look, complex, lines, ink, low);
        // Lines under blanks, as in forms. Rows of words get theirs from the browser.
        if (/^\s{2,}$/.test(part) && css.includes("underline")) return `<span class="${classFor(css.replace(/text-decoration:[^;]*;?/, ""))}"><span style="display:inline-block;white-space:pre;line-height:1;border-bottom:.6pt solid;vertical-align:-.12em">${part.replace(/ /g, "\u00a0")}</span></span>`;
        return `<span class="${classFor(css)}">${safe(low ? part.toUpperCase() : part)}</span>`;
      }).join("");
    }).join("");
  }

  const fields: Field[] = [];
  /** Reads what a field does from its code. */
  function linkIn(code: string) {
    const [, address, more] = /^\s*HYPERLINK\s+(?:"([^"]*)")?(.*)$/i.exec(code.replace(/\s+/g, " ")) ?? [];
    const inside = /\\l\s+"?([^"\s]+)"?/.exec(more ?? "")?.[1];
    return address ? address + (inside ? `#${inside}` : "") : inside && `#${inside}`;
  }
  const counted = (code: string) => (/^\s*PAGE\b/i.test(code) ? PAGE : /^\s*(NUMPAGES|SECTIONPAGES)\b/i.test(code) ? PAGES : undefined);

  type Paragraph = { place: Place; look: Look; run: Look; lines: Lines; ink?: string; /** What stands at its own place, and needs to know where the paragraph is. */ id?: string; before: string };
  const PAGE_BREAK = '<div style="break-before:page"></div>';
  const NEW_PAGE = "\u0002";
  const NEW_COLUMN = "\u0003";

  function inline(from: Element, at: Paragraph): string {
    let out = "";
    for (const one of from.children) {
      const name = one.localName;
      if (name === "r") out += run(one, at);
      else if (name === "hyperlink") {
        const { id, anchor } = attrs(one);
        const link = at.place.links.get(id ?? "");
        const to = link?.outside ? link.target + (anchor ? `#${anchor}` : "") : anchor && `#${anchor}`;
        out += to ? `<a href="${safe(to)}">${inline(one, at)}</a>` : inline(one, at);
      } else if (name === "fldSimple") {
        const number = at.place.in !== "flow" && counted(attrs(one).instr ?? "");
        const first = kid(one, "r");
        out += number ? span(number, runLook(first, at), at.lines, at.ink) : inline(one, at);
      } else if (name === "bookmarkStart") out += attrs(one).name && attrs(one).name !== "_GoBack" ? `<a id="${safe(attrs(one).name)}"></a>` : "";
      else if (name === "oMath" || name === "oMathPara") {
        const css = cssOf(merge(at.run, { rFonts: { ascii: "Times New Roman" } }), false, at.lines, at.ink);
        out += `<span class="${classFor(css)}"${name === "oMathPara" ? ' style="display:block;text-align:center"' : ""}>${mathOf(one)}</span>`;
      } else if (name === "del" || name === "moveFrom") word.changed = true;
      else if (name === "ins" || name === "moveTo") {
        word.changed = true;
        out += inline(one, at);
      } else if (name === "AlternateContent") out += alternate(one, (part) => inline(part, at));
      else if (/^(smartTag|sdt|sdtContent|customXml|dir|bdo|subDoc)$/.test(name)) out += inline(one, at);
    }
    return out;
  }
  /** The same thing in a new and an old way: the new one, if it gives something. */
  const alternate = (one: Element, read: (part: Element) => string) => {
    for (const part of [...kids(one, "Choice"), ...kids(one, "Fallback")]) {
      const { pictures, charts } = word.missing;
      const made = read(part);
      if (made) return made;
      if (kid(one, "Fallback") !== part) word.missing = { pictures, charts };
    }
    return "";
  };

  function runLook(one: Element | undefined, { run }: Paragraph) {
    const own = lookOf(kid(one, "rPr"));
    return merge(run, styleOf(own.rStyle?.val)?.r, own);
  }

  function run(one: Element, at: Paragraph): string {
    const look = runLook(one, at);
    if (isOn(look.vanish)) return "";
    const write = (text: string) => {
      const link = fields.findLast((field) => field.result && field.link)?.link;
      const made = span(text, look, at.lines, at.ink);
      return link ? `<a href="${safe(link)}">${made}</a>` : made;
    };
    const read = (from: Element): string => {
      let out = "";
      for (const part of from.children) {
        const name = part.localName;
        const field = fields.at(-1);
        if (name === "fldChar") {
          const { fldCharType: type } = attrs(part);
          if (type === "begin") fields.push({ code: "", result: false });
          else if (field && type === "separate") {
            field.result = true;
            field.link = linkIn(field.code);
          }
          if (field && type !== "begin" && !field.done && at.place.in !== "flow" && counted(field.code)) {
            field.done = true;
            out += write(counted(field.code)!);
          }
          if (type === "end") fields.pop();
          continue;
        }
        if (name === "instrText" && field) field.code += part.textContent;
        if (fields.some((field) => !field.result || field.done)) continue; // its code, or a number that's counted again
        if (name === "t") out += write(part.textContent ?? "");
        else if (name === "tab" || name === "ptab") {
          const { alignment, leader } = attrs(part);
          const css = cssOf(look, false, at.lines, at.ink);
          const lined = css.includes("underline") ? ";border-bottom:.6pt solid;vertical-align:-.12em" : "";
          out += `<span class="${classFor(css.replace(/text-decoration:[^;]*;?/, ""))}"><span class="tab"${alignment ? ` data-to="${alignment}" data-leader="${leader ?? ""}"` : ""} style="${lined.slice(1)}"></span></span>`;
        } else if (name === "br" || name === "cr") {
          const { type } = attrs(part);
          out += type === "page" ? NEW_PAGE : type === "column" ? NEW_COLUMN : `<span class="${classFor(cssOf(look, false, at.lines, at.ink))}"><br></span>`;
        } else if (name === "noBreakHyphen") out += write("\u2011");
        else if (name === "softHyphen") out += "\u00ad";
        else if (name === "sym") {
          const { font, char } = attrs(part);
          out += span(signOf(font, String.fromCharCode(parseInt(char, 16))), merge(look, { rFonts: { ascii: "Arial" } }), at.lines, at.ink);
        } else if (name === "footnoteReference" || name === "endnoteReference") {
          const number = noteFor(name, attrs(part).id, at.place);
          if (!isOn({ val: attrs(part).customMarkFollows ?? "0" }) && number) out += `<a id="word:ref:${number.id}"></a>${write(number.text)}`;
        } else if (name === "footnoteRef" || name === "endnoteRef") out += write(at.place.note ?? "");
        else if (name === "drawing" || name === "pict" || name === "object") out += drawn(part, at);
        else if (name === "AlternateContent") out += alternate(part, read);
        else if (name === "ruby") out += inline(kid(part, "rubyBase") ?? part, at);
      }
      return out;
    };
    return read(one);
  }

  // Notes at the bottom of the page, and at the end of the text
  const noteParts = Object.fromEntries((["footnote", "endnote"] as const).map((kind) => [kind, { root: xml(partOf(`${kind}s`)), links: partOf(`${kind}s`) ? linksOf(partOf(`${kind}s`)!) : links, format: attrs(kid(kid(settings, `${kind}Pr`), "numFmt")).val ?? (kind === "endnote" ? "lowerRoman" : "decimal"), count: 0 }]));
  const endnotes: string[] = [];
  function noteFor(name: string, id: string, place: Place) {
    const kind = name === "endnoteReference" ? "endnote" : "footnote";
    const part = noteParts[kind];
    const note = kids(part.root, kind).find((one) => attrs(one).id === id);
    if (!note) return undefined;
    const text = numberIn(part.format, ++part.count);
    const html = blocks(note, { links: part.links, folder: place.folder, in: "box", section: place.section, note: text, width: place.width });
    if (kind === "endnote") {
      endnotes.push(html);
      return { text, id: `end${part.count}` };
    }
    word.notes.push({ section: place.section, html });
    return { text, id: String(word.notes.length - 1) };
  }

  /** A picture, a drawing or a box with text. */
  function drawn(one: Element, at: Paragraph): string {
    const { place } = at;
    const shape = drawShape(one, theme, {
      picture: (id) => pictureAt(place, id),
      chart: () => void word.missing.charts++,
      text: (content, ink) => blocks(content, { ...place, in: "box", p: undefined, r: undefined, ink }),
    });
    if (!shape) return "";
    const { html, w, h, spot } = shape;
    const size = `width:${n(w)}pt;height:${n(h)}pt`;
    if (!spot) return `<span style="display:inline-block;position:static;${size};line-height:0;vertical-align:baseline">${html}</span>`;
    const { x, y, wrap, behind, around } = spot;
    const page = word.sections[place.section];
    const room = place.width;
    const boxed = place.in === "box";
    const from = leftOf(x, w, page, { left: page.left, width: room }) - page.left; // from the left of the text
    if (wrap === "none" || (place.in !== "flow" && !byText(y))) {
      if (place.in === "flow") {
        at.id ??= `word:p:${ids++}`;
        word.loose.push({ by: at.id, behind, w, h, x, y, html });
        return "";
      }
      const down = byText(y) || boxed ? `margin-top:${n(y.off ?? 0)}pt` : `top:${n(topOf(y, h, page, 0))}pt`;
      return `<span style="position:absolute;display:block;${boxed ? `margin-left:${n(from)}pt` : `left:${n(from + page.left)}pt`};${down};${size};z-index:${behind ? -1 : 1};line-height:0">${html}</span>`;
    }
    const down = byText(y) && !y.align ? Math.max(0, y.off ?? 0) : 0;
    const [t, r, b, l] = around;
    if (wrap === "top") at.before += `<div style="float:left;width:100%;padding:${n(t + down)}pt 0 ${n(b)}pt;line-height:0"><div style="margin-left:${n(from)}pt;${size}">${html}</div></div>`;
    else {
      const right = from + w / 2 > room / 2;
      const edge = right ? `margin-right:${n(Math.min(room - from - w, room - w))}pt;padding-left:${n(l)}pt` : `margin-left:${n(from)}pt;padding-right:${n(r)}pt`;
      at.before += `<div style="float:${right ? "right" : "left"};${edge};padding-top:${n(t)}pt;margin-top:${n(down)}pt;padding-bottom:${n(b)}pt;line-height:0${down > 1 ? `;shape-outside:inset(${n(down)}pt 0 0 0)` : ""}"><div style="${size}">${html}</div></div>`;
    }
    return "";
  }

  /** Paragraphs and tables, wherever they are. */
  const flat = (from: Element): Element[] =>
    [...from.children].flatMap((one) => {
      if (one.localName === "p" || one.localName === "tbl" || one.localName === "bookmarkStart") return [one];
      if (/^(ins|moveTo)$/.test(one.localName)) word.changed = true;
      if (/^(sdt|sdtContent|customXml|ins|moveTo)$/.test(one.localName)) return flat(one);
      if (one.localName === "AlternateContent") return flat(kid(one, "Choice") ?? one);
      return [];
    });

  function paragraphLook(one: Element, place: Place) {
    const own = lookOf(kid(one, "pPr"));
    const style = styleOf(own.pStyle?.val ?? usual.paragraph);
    const listed = own["numPr.numId"] ? levelOf(own["numPr.numId"].val, own["numPr.ilvl"]?.val ?? style?.p["numPr.ilvl"]?.val) : undefined;
    return { look: merge(defaults.p, place.p, style?.p, listed?.p, own), run: merge(defaults.r, place.r, style?.r), mark: lookOf(kid(kid(one, "pPr"), "rPr")), style: own.pStyle?.val ?? usual.paragraph };
  }

  function blocks(from: Element | Element[], place: Place, last = true): string {
    const all = (Array.isArray(from) ? from : flat(from)).map((one) => ({ one, ...(one.localName === "p" ? paragraphLook(one, place) : undefined) }));
    let out = "";
    let gap = 0; // the space after the last paragraph
    let rest = 0; // the space under its last row
    all.forEach(({ one, look, run: base, mark, style }, i) => {
      if (one.localName === "bookmarkStart") return void (out += `<a id="${safe(attrs(one).name ?? "")}"></a>`);
      if (!look) {
        out += table(one, place, gap + rest);
        gap = rest = 0;
        return;
      }
      const [above, below] = [all[i - 1], all[i + 1]];
      if (place.in === "box" && !below && above && !above.look && !kids(one, "r").length) return; // Word doesn't show the empty line that has to follow a table in a cell
      const near = (other: typeof above) => isOn(look.contextualSpacing) && other?.style === style && !!other?.look;
      const auto = (side: "before" | "after") => isOn(look.spacing?.[`${side}Autospacing`] ? { val: look.spacing[`${side}Autospacing`] } : undefined);
      const before = near(above) ? 0 : auto("before") ? 14 : tw(look.spacing?.before);
      if (near(above)) gap = 0;
      const lines = linesOf(look);
      const fill = shade(look.shd);
      const at: Paragraph = { place, look, run: base!, lines, ink: fill ? inkOn(fill) : place.ink, before: "" };

      // What stands before the text of a list
      let sign = "";
      const [num, level] = [look["numPr.numId"]?.val, look["numPr.ilvl"]?.val ?? "0"];
      const listed = num && num !== "0" ? levelOf(num, level) : undefined;
      const inside = inline(one, at);
      if (listed) {
        const text = markOf(num!, level);
        const css = merge(base, mark, { u: { val: "none" } }, listed.r);
        if (text) sign = `<span class="sign"${/^(right|end)$/.test(listed.align) ? ' data-side="right"' : ""}>${span(text, css, lines, at.ink)}</span>`;
        if (listed.after === "tab") sign += '<span class="tab"></span>';
        else if (listed.after === "space") sign += span(" ", css, lines, at.ink);
      }

      const { ind = {} } = look;
      const [left, right] = [tw(ind.left), tw(ind.right)];
      const first = ind.hanging ? -tw(ind.hanging) : tw(ind.firstLine);
      const lined = (["top", "right", "bottom", "left"] as const).map((side) => line(look[`pBdr.${side}`]));
      const boxed = lined.some((css) => css !== "none");
      const alike = (other: typeof above) => !!other?.look && boxed && JSON.stringify(Object.entries(other.look).filter(([name]) => /^(pBdr|ind)/.test(name))) === JSON.stringify(Object.entries(look).filter(([name]) => /^(pBdr|ind)/.test(name)));
      if (alike(above)) lined[0] = line(look["pBdr.between"]);
      if (alike(below)) lined[2] = "none";
      const room = (["top", "right", "bottom", "left"] as const).map((side, k) => (lined[k] === "none" ? 0 : parseFloat(look[`pBdr.${side}`]?.space ?? "0") || 0));
      const tabs = Object.entries(look).filter(([name, { val }]) => name.startsWith("tab@") && val !== "clear").map(([, { pos, val, leader }]) => `${n(tw(pos))} ${val} ${leader ?? "none"}`);
      const size = (parseFloat((/[\u0980-\u09ff]/.test(one.textContent ?? "") ? base!.szCs : base!.sz)?.val ?? "20") || 20) / 2;
      const spare = lines.rule === "auto" && !fill && !boxed ? ((lines.value / 240 - 1) * 1.17 * size) / 2 : 0; // Word puts it under a row, CSS half of it above
      const css = [
        `text-align:${{ both: "justify", distribute: "justify", center: "center", right: "right", end: "right" }[look.jc?.val ?? ""] ?? "left"}`,
        `padding:${n(room[0])}pt ${n(room[1])}pt ${n(room[2])}pt ${n(room[3])}pt`,
        first && `text-indent:${n(first)}pt`,
        boxed && ["top", "right", "bottom", "left"].map((side, k) => `border-${side}:${lined[k]}`).join(";"),
        fill && `background:${fill}`,
        isOn(look.keepNext) && "break-after:avoid",
        isOn(look.keepLines) && "break-inside:avoid",
        look.widowControl && !isOn(look.widowControl) && "orphans:1",
      ].filter(Boolean).join(";");
      const outline = place.in === "flow" && look.outlineLvl ? parseInt(look.outlineLvl.val) : 9;
      const tag = outline < 9 ? `h${Math.min(6, outline + 1)}` : "p";
      const paper = (top: number) => `margin:${n(top)}pt ${n(right - room[1] - thickness(lined[1]))}pt 0 ${n(left - room[3] - thickness(lined[3]))}pt`;
      const empty = `<span class="${classFor(cssOf(merge(base, mark), !!mark?.rFonts?.cs && !mark.rFonts.ascii, lines, at.ink))}"><br></span>`;
      const drop = lookOf(kid(one, "pPr")).framePr?.dropCap;

      if (isOn(look.pageBreakBefore) && place.in === "flow") out += PAGE_BREAK;
      const rows = (sign + inside).split(/([\u0002\u0003])/);
      if (rows.length > 1 && !rows.at(-1)) rows.pop(); // the break is the last thing: what follows starts on the new page
      rows.forEach((row, k) => {
        if (row === NEW_PAGE) return void (out += PAGE_BREAK);
        if (row === NEW_COLUMN) return void (out += `<div id="word:column:${ids++}"></div>`);
        if (k > 0 && !row) return;
        const started = k === 0;
        const id = started && at.id ? ` id="${at.id}"` : "";
        if (started && !row && rows.length > 1 && !out.endsWith(PAGE_BREAK)) return; // only the break is in it
        out += `${started ? at.before : ""}<${tag}${id} class="p" data-left="${n(left)}" data-tabs="${tabs.join(",")}" style="${css};${paper(started ? (adds ? gap + before : Math.max(gap, before)) + rest - spare : 0)}${started ? "" : ";text-indent:0"}${drop ? ";float:left;padding-right:3pt" : ""}">${row || empty}</${tag}>`;
      });
      gap = near(below) ? 0 : auto("after") ? 14 : tw(look.spacing?.after);
      rest = spare;
    });
    if (last && gap + rest > 0) out += `<div style="height:${n(gap + rest)}pt"></div>`;
    return out;
  }

  function table(one: Element, place: Place, gap: number): string {
    const own = lookOf(kid(one, "tblPr"));
    const style = styleOf(own.tblStyle?.val ?? usual.table);
    const look = merge(style?.table, own);
    const flags = own.tblLook ?? {};
    const bits = parseInt(flags.val ?? "0000", 16);
    const wants = (name: string, bit: number) => (flags[name] === undefined ? !!(bits & bit) : isOn({ val: flags[name] }));
    const uses = { firstRow: wants("firstRow", 0x20), lastRow: wants("lastRow", 0x40), firstCol: wants("firstColumn", 0x80), lastCol: wants("lastColumn", 0x100), rows: !wants("noHBand", 0x200), cols: !wants("noVBand", 0x400) };
    const unwrap = (from: Element, name: string): Element[] => [...from.children].flatMap((part) => (part.localName === name ? [part] : /^(sdt|sdtContent|customXml|ins)$/.test(part.localName) ? unwrap(part, name) : []));

    type Cell = { one: Element; look: Look; at: number; span: number; rows: number; skip: boolean };
    const rows = unwrap(one, "tr").map((row) => {
      const said = lookOf(kid(row, "trPr"));
      let at = parseInt(said.gridBefore?.val ?? "0");
      const cells = unwrap(row, "tc").map((cell): Cell => {
        const look = lookOf(kid(cell, "tcPr"));
        const span = Math.min(200, parseInt(look.gridSpan?.val ?? "1") || 1);
        const made = { one: cell, look, at, span, rows: 1, skip: !!look.vMerge && look.vMerge.val !== "restart" };
        at += span;
        return made;
      });
      return { said, cells, end: at };
    }).filter(({ said }) => !said.del && !isOn(said.hidden));
    if (!rows.length) return "";
    rows.forEach(({ cells }, r) => cells.forEach((cell) => {
      if (cell.look.vMerge?.val !== "restart") return;
      while (rows[r + cell.rows]?.cells.some(({ at, skip }) => skip && at === cell.at)) cell.rows++;
    }));

    // Widths: the file has the ones that Word last used. If not, the cells say them.
    const count = Math.max(...rows.map(({ end }) => end));
    const said = kids(kid(one, "tblGrid"), "gridCol").map((column) => tw(attrs(column).w));
    let widths = Array.from({ length: count }, (_, i) => said[i] ?? 0);
    for (const { cells } of rows) for (const { look, at, span } of cells) if (span === 1 && !widths[at] && look.tcW?.type !== "pct") widths[at] = tw(look.tcW?.w);
    const known = widths.filter(Boolean);
    const spare = known.length ? known.reduce((sum, width) => sum + width, 0) / known.length : place.width / count;
    widths = widths.map((width) => width || spare);
    let total = widths.reduce((sum, width) => sum + width, 0);
    const asked = look.tblW?.type === "pct" ? (place.width * (/%/.test(look.tblW.w) ? parseFloat(look.tblW.w) * 50 : parseFloat(look.tblW.w))) / 5000 : look.tblW?.type === "dxa" ? tw(look.tblW.w) : 0;
    const goal = asked > 1 && look.tblW?.type === "pct" ? asked : look.tblLayout?.type !== "fixed" && total > place.width * 1.1 && (place.in !== "flow" || word.sections[place.section].columns > 1) ? place.width : 0;
    if (goal) {
      widths = widths.map((width) => (width * goal) / total);
      total = goal;
    }

    const headed = rows.findIndex(({ said }) => !isOn(said.tblHeader));
    const pad = (cell: Look, side: string) => (cell[`tcMar.${side}`] ? tw(cell[`tcMar.${side}`].w) : look[`tblCellMar.${side}`] ? tw(look[`tblCellMar.${side}`].w) : /left|right/.test(side) ? 5.4 : 0);
    const html = rows.map(({ said, cells, end }, r) => {
      const line1 = uses.firstRow ? 1 : 0;
      const parts = (at: number, span: number) => {
        const [top, bottom, left, right] = [uses.firstRow && r === 0, uses.lastRow && r === rows.length - 1, uses.firstCol && at === 0, uses.lastCol && at + span === count];
        return [
          "wholeTable",
          uses.cols && !left && !right && ((at - (uses.firstCol ? 1 : 0)) % 2 ? "band2Vert" : "band1Vert"),
          uses.rows && !top && !bottom && ((r - line1) % 2 ? "band2Horz" : "band1Horz"),
          left && "firstCol",
          right && "lastCol",
          top && "firstRow",
          bottom && "lastRow",
          top && left && "nwCell",
          top && right && "neCell",
          bottom && left && "swCell",
          bottom && right && "seCell",
        ].flatMap((name) => (name && style?.parts.has(name) ? [{ name, ...style.parts.get(name)! }] : []));
      };
      const row = cells.filter(({ skip }) => !skip).map((cell) => {
        const { at, span, rows: tall } = cell;
        const from = parts(at, span);
        const its = merge(style?.cell, ...from.map((part) => part.cell), cell.look);
        const [top, bottom, left, right] = [r === 0, r + tall === rows.length, at === 0, at + span === count];
        const sideOf = (side: "top" | "right" | "bottom" | "left", edge: boolean) => {
          const inner = /top|bottom/.test(side) ? "insideH" : "insideV";
          let found = look[`tblBorders.${edge ? side : inner}`];
          for (const part of from) {
            // Inside a part of the table, such as its first row, other lines apply than at its edge.
            const within = { top: /Row|Cell/.test(part.name) || (/Horz/.test(part.name)) || r === 0, bottom: /Row|Cell|Horz/.test(part.name) || bottom, left: /Col|Cell|Vert/.test(part.name) || left, right: /Col|Cell|Vert/.test(part.name) || right }[side];
            const more = part.cell[`tcBorders.${within ? side : inner}`] ?? part.table[`tblBorders.${within ? side : inner}`];
            if (more) found = more;
          }
          return line(cell.look[`tcBorders.${side}`] ?? found);
        };
        const edges = [sideOf("top", top), sideOf("right", right), sideOf("bottom", bottom), sideOf("left", left)];
        const fill = shade(its.shd);
        const width = widths.slice(at, at + span).reduce((sum, one) => sum + one, 0) - pad(its, "left") - pad(its, "right");
        const inside = blocks(cell.one, { ...place, in: "box", p: merge(place.p, style?.p, ...from.map(({ p }) => p)), r: merge(place.r, style?.r, ...from.map((part) => part.r)), ink: fill ? inkOn(fill) : place.ink, width: Math.max(10, width) });
        const exact = said.trHeight?.hRule === "exact" ? tw(said.trHeight.val) : 0;
        const css = [
          `padding:${["top", "right", "bottom", "left"].map((side) => `${n(pad(its, side))}pt`).join(" ")}`,
          ["top", "right", "bottom", "left"].map((side, k) => `border-${side}:${edges[k]}`).join(";"),
          fill && `background:${fill}`,
          its.vAlign && `vertical-align:${{ center: "middle", bottom: "bottom" }[its.vAlign.val] ?? "top"}`,
        ].filter(Boolean).join(";");
        return `<td${span > 1 ? ` colspan="${span}"` : ""}${tall > 1 ? ` rowspan="${tall}"` : ""} style="${css}">${exact && tall === 1 ? `<div style="height:${n(exact)}pt;overflow:hidden">${inside}</div>` : inside}</td>`;
      });
      const blank = (span: number) => (span > 0 ? `<td colspan="${span}"></td>` : "");
      const high = said.trHeight ? tw(said.trHeight.val) : 0;
      return `<tr style="${high ? `height:${n(high)}pt;` : ""}${isOn(said.cantSplit) ? "break-inside:avoid" : ""}">${blank(cells[0]?.at ?? 0)}${row.join("")}${blank(count - end)}</tr>`;
    });
    const top = headed > 0 ? headed : 0;
    const side = look.jc?.val;
    const shift = tw(look.tblInd?.w) - (mode < 15 ? pad({}, "left") : 0);
    const margin = side === "center" ? "auto" : /^(right|end)$/.test(side ?? "") ? "0 0 0 auto" : undefined;
    const float = kid(kid(one, "tblPr"), "tblpPr");
    const across = margin === "auto" ? `margin:${n(gap)}pt auto 0` : margin ? `margin:${n(gap)}pt 0 0 auto` : `margin:${n(gap)}pt 0 0 ${n(place.in === "box" && place.width < total ? 0 : shift)}pt`;
    // Text goes on beside a table only if there's room for it.
    const beside = float && total < place.width * 0.7 && place.in === "flow" ? `;float:${/right/.test(attrs(float).tblpXSpec ?? "") || tw(attrs(float).tblpX) > place.width / 2 ? "right" : "left"}` : "";
    return `<table style="width:${n(total)}pt;${across}${beside}"><colgroup>${widths.map((width) => `<col style="width:${n(width)}pt">`).join("")}</colgroup>${top ? `<thead>${html.slice(0, top).join("")}</thead>` : ""}<tbody>${html.slice(top).join("")}</tbody></table>`;
  }

  // Sections: each ends with a paragraph that says how its pages look.
  const cuts: { blocks: Element[]; said: Element | undefined }[] = [{ blocks: [], said: undefined }];
  for (const one of flat(body)) {
    cuts.at(-1)!.blocks.push(one);
    const said = one.localName === "p" ? kid(kid(one, "pPr"), "sectPr") : undefined;
    if (said) {
      cuts.at(-1)!.said = said;
      cuts.push({ blocks: [], said: undefined });
    }
  }
  cuts.at(-1)!.said = kid(body, "sectPr");
  for (const { blocks } of cuts) if (blocks.length > 1 && kid(kid(blocks.at(-1), "pPr"), "sectPr") && !kids(blocks.at(-1), "r", "hyperlink").length) blocks.pop(); // Word shows no line for it
  if (!cuts.at(-1)!.blocks.length && cuts.length > 1) cuts.pop();
  let before: { headers: Slots; footers: Slots } = { headers: {}, footers: {} };
  for (const [index, { said }] of cuts.entries()) {
    const look = lookOf(said);
    const { pgSz = {}, pgMar = {}, cols = {}, pgNumType = {} } = look;
    const [width, height] = [tw(pgSz.w) || 612, tw(pgSz.h) || 792];
    const own = kids(kid(said, "cols"), "col").map((column) => tw(attrs(column).w));
    const columns = Math.min(10, Math.max(1, parseInt(cols.num ?? "1") || 1));
    const sides = ["top", "right", "bottom", "left"].map((side) => line(look[`pgBorders.${side}`]));
    const [edge = {}] = kids(said, "pgBorders").map(attrs);
    const margins = { top: tw(pgMar.top ?? "1440"), right: tw(pgMar.right ?? "1440"), bottom: tw(pgMar.bottom ?? "1440"), left: tw(pgMar.left ?? "1440") + tw(pgMar.gutter) };
    const spaces = ["top", "right", "bottom", "left"].map((side) => parseFloat(look[`pgBorders.${side}`]?.space ?? "0") || 0);
    const from = edge.offsetFrom === "page" ? spaces : [margins.top, margins.right, margins.bottom, margins.left].map((margin, k) => margin - spaces[k] - thickness(sides[k]));
    const section: Section = {
      width, height, ...margins,
      header: tw(pgMar.header ?? "720"),
      footer: tw(pgMar.footer ?? "720"),
      columns,
      gap: columns > 1 ? (own.length > 1 && !isOn({ val: cols.equalWidth ?? "1" }) ? (width - margins.left - margins.right - own.reduce((sum, one) => sum + one, 0)) / (columns - 1) : tw(cols.space ?? "720")) : 0,
      starts: (look.type?.val as Section["starts"]) ?? "nextPage",
      headers: {},
      footers: {},
      titled: isOn(look.titlePg),
      firstNumber: pgNumType.start === undefined ? undefined : parseInt(pgNumType.start),
      numbers: pgNumType.fmt ?? "decimal",
      frame: sides.some((css) => css !== "none") ? `position:absolute;top:${n(from[0])}pt;right:${n(from[1])}pt;bottom:${n(from[2])}pt;left:${n(from[3])}pt;${["top", "right", "bottom", "left"].map((side, k) => `border-${side}:${sides[k]}`).join(";")}` : undefined,
      html: "",
    };
    word.sections.push(section);
    for (const kind of ["header", "footer"] as const) {
      const slots: Slots = { ...before[`${kind}s`] };
      for (const { id, type } of kids(said, `${kind}Reference`).map(attrs)) {
        const target = links.get(id)?.target;
        const root = xml(target);
        if (root) slots[(type ?? "default") as "default"] = blocks(root, { links: linksOf(target!), folder: "", in: "page", section: index, width: width - margins.left - margins.right });
      }
      section[`${kind}s`] = slots;
    }
    before = section;
  }
  for (const [index, { blocks: some }] of cuts.entries()) {
    const section = word.sections[index];
    if ((section.starts as string) === "nextColumn" && word.sections[index - 1]?.columns === section.columns) {
      // Goes on in the section before it.
      let first = index - 1;
      while (first > 0 && !word.sections[first].html) first--;
      word.sections[first].html += `<div id="word:column:${ids++}"></div>${blocks(some, { links, folder: "", in: "flow", section: first, width: columnOf(section) })}`;
      section.starts = "continuous";
      continue;
    }
    section.html = blocks(some, { links, folder: "", in: "flow", section: index, width: columnOf(section) });
  }
  if (endnotes.length) word.sections.at(-1)!.html += `<div style="width:144pt;border-top:.75pt solid #000;margin:12pt 0 6pt"></div>${endnotes.join("")}`;

  word.css = `html{overflow:hidden}body{margin:0}.p,h1,h2,h3,h4,h5,h6{margin:0;font:400 10pt/0 serif;white-space:pre-wrap;overflow-wrap:break-word}a{color:inherit;text-decoration:none}body img,body svg{max-width:none!important}
    table{border-collapse:collapse;table-layout:fixed}td{padding:0;vertical-align:top;font-size:1pt}.tab,.sign{display:inline-block;text-indent:0;white-space:pre}.tab{height:0;line-height:0;text-align:right;overflow:visible}.sign{display:inline}
    ${[...classes].map(([css, name]) => `.${name}{${css}}`).join("\n")}`;
  word.fonts = [...fonts].filter((font) => !SAME.test(font));
  return word;
}
