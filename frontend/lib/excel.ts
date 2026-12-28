import { getFormatFromId } from "numfmt";
import { chartHtml, chartIn, drawSparkline, type Data } from "./office-chart";
import { damaged, openOffice, type Links } from "./office-file";
import { isSigns, signOf } from "./office-fonts";
import { isIn, joined, openLooks, rulesIn, TABLE_PARTS, type Extra, type Font, type Look, type Range } from "./excel-looks";
import { colorOf as shapeColor, modern, themeOf, within } from "./word-shapes";
import { attrs, kid, kids, safe } from "./word-xml";

// Reads an Excel file: what's in its cells, how they look, and how its sheets are printed. Rows and columns count from 0, lengths are points.
export type Run = { text: string; font: Font };
export type Cell = { look: Look; value?: number | string | boolean | Run[]; error?: boolean };
export type Drawing = { from: Spot; to?: Spot; w: number; h: number; html: (w: number, h: number) => string };
/** A place in a cell, or on the sheet when it has no row. */
type Spot = { row?: number; col?: number; x: number; y: number };
type Slots = Partial<Record<"default" | "first" | "even", string>>;
export type Sheet = {
  name: string;
  rows: Map<number, { cells: Cell[]; look?: Look; high?: number; hidden: boolean }>;
  /** How wide a column is. Zero when it's hidden. */
  wide: (col: number) => number;
  /** How high a row is that doesn't say so. */
  high: number;
  /** Rows that aren't in the file are hidden. */
  hides: boolean;
  /** The first row and column after the last one in use. */
  end: { row: number; col: number };
  merged: Range[];
  /** What a cell looks like, with the styles of tables and the colors that follow the numbers. */
  look: (row: number, col: number) => Look & Pick<Extra, "bar">;
  links: { range: Range; to: string }[];
  drawings: Drawing[];
  areas: Range[];
  /** Rows and columns that are on every page. */
  again: { rows?: [number, number]; cols?: [number, number] };
  breaks: { rows: Set<number>; cols: Set<number> };
  page: { width: number; height: number; top: number; right: number; bottom: number; left: number; header: number; footer: number };
  scale: number;
  /** On how many pages it has to fit. Zero: as many as it takes. */
  fit?: { wide: number; tall: number };
  centered: { across: boolean; down: boolean };
  grid: boolean;
  acrossFirst: boolean;
  firstNumber?: number;
  headers: Slots;
  footers: Slots;
  /** Headers and footers get smaller with the sheet. */
  scaled: boolean;
  zeros: boolean;
};
export type Excel = {
  title: string;
  usual: Font;
  sheets: Sheet[];
  /** Names of places in the file, for links. */
  names: Map<string, string>;
  /** Fonts in use. */
  fonts: Set<string>;
  epoch1904: boolean;
  /** What this can't show. `empty`: results that the file doesn't have. `rules`: colors that follow a formula. */
  missing: { pictures: number; charts: number; empty: number; rules: number };
};

const PAPER: Record<number, [number, number]> = { 1: [612, 792], 3: [792, 1224], 5: [612, 1008], 6: [396, 612], 7: [522, 756], 8: [841.89, 1190.55], 9: [595.28, 841.89], 11: [419.53, 595.28], 12: [728.5, 1031.8], 13: [515.9, 728.5], 14: [612, 936], 66: [1190.55, 1683.78], 70: [297.64, 419.53] };
const isOn = (value: string | undefined) => value === "1" || value === "true";
const number = (value: string | null | undefined, usual = 0) => (Number.isFinite(parseFloat(value ?? "")) ? parseFloat(value!) : usual);

const colOf = (letters: string) => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
/** Reads "A1:B2", "$C:$C" or "'My sheet'!1:2", and several with commas between them. */
export function rangesOf(text: string): Range[] {
  return text.replace(/'(?:[^']|'')*'!|[^,!'(]+!|\$/g, "").split(",").flatMap((part) => {
    const [, a, b, c = a, d = b] = /^([A-Z]{0,3})(\d*)(?::([A-Z]{0,3})(\d*))?$/i.exec(part.trim()) ?? [];
    if (!a && !b) return [];
    const [one, other] = [[a, b], [c, d]].map(([letters, digits]) => ({ col: letters ? colOf(letters.toUpperCase()) : undefined, row: digits ? Number(digits) - 1 : undefined }));
    return [{ top: one.row ?? 0, left: one.col ?? 0, bottom: (other.row ?? 1048575) + 1, right: (other.col ?? 16383) + 1 }];
  });
}
const decoded = (text: string) => text.replace(/_x([0-9a-f]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16))).replace(/\r\n?/g, "\n");

/** How this device writes a date. Some formats in Excel follow the settings of the computer that shows them. */
const localDate = () => new Intl.DateTimeFormat(undefined, { year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(2003, 0, 2)).map(({ type, value }) => ({ day: "d".repeat(value.length), month: "m".repeat(value.length), year: "yyyy" })[type as "day"] ?? (/^[-/. ]+$/.test(value) ? value : "")).join("");
const DIGIT: Record<Font["family"], number> = { calibri: 0.507, sans: 0.556, serif: 0.5, mono: 0.6 }; // how wide it is, in letter heights

const plainIn = (value: Cell["value"]) => (typeof value === "object" ? value.map(({ text }) => text).join("") : value);
/** Whether an empty cell shows anything. */
export const visible = ({ fill, sides }: Look) => (!!fill && fill !== "#ffffff") || !!(sides.top ?? sides.right ?? sides.bottom ?? sides.left);

export async function openExcel(file: File): Promise<Excel> {
  const office = await openOffice(file, "Excel");
  const { xml, linksOf, partOf, main, links, pictureAt, title } = office;
  const book = xml(main);
  if (!kid(book, "sheets")) throw damaged("Excel");
  const theme = themeOf(xml(partOf(links, "theme")));
  const system = { date: localDate(), time: "h:mm:ss AM/PM" };
  const looks = openLooks(xml(partOf(links, "styles")), theme, (id) => (id === 14 ? system.date : id === 22 ? `${system.date} h:mm` : getFormatFromId(id)));
  for (const look of looks.looks) look.format = look.format.replace(/^\[\$-F800\].*/i, "dddd, mmmm d, yyyy").replace(/^\[\$-F400\].*/i, system.time);
  const missing: Excel["missing"] = { pictures: 0, charts: 0, empty: 0, rules: 0 };
  const fonts = new Set<string>();
  const epoch1904 = isOn(attrs(kid(book, "workbookPr")).date1904);
  const usual = looks.usual;
  // Columns are as wide as so many digits of the usual font, in whole pixels.
  const digit = Math.max(1, Math.round((DIGIT[usual.family] * usual.size) / 0.75));
  const widthFor = (letters: number) => Math.trunc(((256 * letters + Math.trunc(128 / digit)) / 256) * digit) * 0.75;

  /** The text in a cell, or its parts when they look different. */
  function textIn(one: Element, look: Look): string | Run[] {
    const runs = kids(one, "r");
    const words = (one: Element, font: Font) => {
      const text = decoded(kids(one, "t").map(({ textContent }) => textContent).join(""));
      return isSigns(font.name) ? signOf(font.name, text) : text;
    };
    if (!runs.length) return words(one, look.font);
    return runs.map((run) => {
      const font = { ...look.font, ...(kid(run, "rPr") && { bold: false, italic: false, under: false, strike: false, color: undefined, ...looks.fontOf(kid(run, "rPr")) }) };
      return { text: words(run, font), font };
    });
  }
  const shared = kids(xml(partOf(links, "sharedStrings")), "si");

  const names = new Map<string, string>();
  const own: { name: string; sheet: number; text: string }[] = [];
  for (const one of kids(kid(book, "definedNames"), "definedName")) {
    const { name, localSheetId } = attrs(one);
    if (localSheetId === undefined) names.set(name.toLowerCase(), one.textContent!);
    else own.push({ name, sheet: Number(localSheetId), text: one.textContent! });
  }

  const sheets = kids(kid(book, "sheets"), "sheet").flatMap((one, index): Sheet[] => {
    const { name, id, state } = attrs(one);
    const link = links.get(id);
    if (!link || /hidden/i.test(state ?? "")) return [];
    const root = xml(link.target);
    if (!root) return [];
    const sheet = readSheet(root, name, linksOf(link.target), (which) => own.find((said) => said.sheet === index && said.name === `_xlnm.${which}`)?.text);
    if (link.kind !== "chartsheet") return [sheet];
    // One chart that fills a page
    const { page, drawings } = sheet;
    if (attrs(kid(root, "pageSetup")).orientation !== "portrait" && page.width < page.height) [page.width, page.height] = [page.height, page.width];
    const [w, h] = [page.width - page.left - page.right, page.height - page.top - page.bottom];
    return [{ ...sheet, wide: () => w, high: h, drawings: drawings.map((one) => ({ ...one, from: { x: 0, y: 0 }, to: undefined, w, h })) }];
  });
  /** What's in a range of cells of any sheet. */
  function cellsAt(range: string): Data {
    const [, quoted, plain] = /'((?:[^']|'')+)'!|([^!'(,]+)!/.exec(range) ?? [];
    const sheet = sheets.find(({ name }) => name.toLowerCase() === (quoted?.replace(/''/g, "'") ?? plain)?.toLowerCase());
    const ranges = rangesOf(range);
    const code = (sheet && ranges[0] && sheet.look(ranges[0].top, ranges[0].left).format) || "General";
    const tables = ranges.map(({ top, left, bottom, right }) =>
      Array.from({ length: Math.max(0, Math.min(bottom, sheet?.end.row ?? 0) - top) }, (_, i) => Array.from({ length: Math.max(0, Math.min(right, sheet!.end.col) - left) }, (_, k) => {
        const value = plainIn(sheet!.rows.get(top + i)?.cells[left + k]?.value);
        return typeof value === "boolean" ? undefined : value;
      })),
    );
    // Categories in groups have a column for each level, or a row if they lie next to each other.
    const [table] = tables;
    if (tables.length !== 1 || table.length < 2 || table[0].length < 2) return { cells: tables.flat(2), code, above: [] };
    const levels = (table.length < table[0].length ? table : table[0].map((_, col) => table.map((row) => row[col]))).reverse();
    return { cells: levels[0], code, above: levels.slice(1).map((level) => level.flatMap((text, at) => (text === undefined || text === "" ? [] : [{ at, text: String(text) }]))) };
  }
  return { title, usual, sheets, names, fonts, epoch1904, missing };

  function readSheet(root: Element, name: string, links: Links, named: (which: string) => string | undefined): Sheet {
    const about = attrs(kid(root, "sheetFormatPr"));
    const cols = kids(kid(root, "cols"), "col").map(attrs).map(({ min, max, width, hidden, style }) => ({ from: Number(min) - 1, to: Number(max), wide: isOn(hidden) ? 0 : Number.isNaN(parseFloat(width)) ? undefined : widthFor(parseFloat(width)), look: style ? looks.looks[Number(style)] : undefined }));
    const usualWide = about.defaultColWidth ? widthFor(number(about.defaultColWidth)) : Math.ceil((number(about.baseColWidth, 8) * digit + 5) / 8) * 8 * 0.75;
    const colAt = (col: number) => cols.find(({ from, to }) => col >= from && col < to);
    const rows: Sheet["rows"] = new Map();
    const end = { row: 0, col: 0 };
    const reach = (row: number, col: number) => void ([end.row, end.col] = [Math.max(end.row, row + 1), Math.max(end.col, col + 1)]);
    const goes: Sheet["links"] = []; // links from cells

    let row = -1;
    for (const line of kid(root, "sheetData")?.children ?? []) {
      const said = line.getAttribute("r");
      row = said ? Number(said) - 1 : row + 1;
      const [style, ht] = [line.getAttribute("s"), line.getAttribute("ht")];
      const cells: Cell[] = [];
      let col = -1;
      for (const one of line.children) {
        const at = one.getAttribute("r");
        col = at ? colOf(/^[A-Z]+/i.exec(at)?.[0].toUpperCase() ?? "A") : col + 1;
        const look = looks.looks[Number(one.getAttribute("s") ?? 0)] ?? looks.looks[0];
        const value = valueIn(one, look, row, col);
        if (value.value === undefined && look === looks.looks[0]) continue;
        cells[col] = { look, ...value };
        if (value.value !== undefined) for (const font of typeof value.value === "object" ? value.value.map(({ font }) => font) : [look.font]) fonts.add(font.name);
        if (value.value !== undefined || visible(look)) reach(row, col);
      }
      rows.set(row, { cells, look: style && isOn(line.getAttribute("customFormat") ?? undefined) ? looks.looks[Number(style)] : undefined, high: ht ? number(ht) : undefined, hidden: isOn(line.getAttribute("hidden") ?? undefined) });
    }

    /** What a cell holds. */
    function valueIn(one: Element, look: Look, row: number, col: number): Pick<Cell, "value" | "error"> {
      const type = one.getAttribute("t") ?? "n";
      if (type === "inlineStr") return { value: kid(one, "is") && textIn(kid(one, "is")!, look) };
      const [text, formula] = [kid(one, "v")?.textContent, kid(one, "f")];
      const web = /^HYPERLINK\("((?:https?:|mailto:)[^"]*)"/i.exec(formula?.textContent ?? "")?.[1];
      if (web) goes.push({ range: { top: row, left: col, bottom: row + 1, right: col + 1 }, to: web });
      if (text === undefined || text === null || (text === "" && type !== "str")) {
        if (formula) missing.empty++;
        return {};
      }
      if (type === "s") return { value: shared[Number(text)] && textIn(shared[Number(text)], look) };
      if (type === "b") return { value: isOn(text) };
      if (type === "e") return one.hasAttribute("vm") ? (missing.pictures++, {}) : { value: text, error: true }; // a picture in a cell is stored as an error
      return { value: type === "n" ? number(text) : decoded(text) };
    }

    const merged = kids(kid(root, "mergeCells"), "mergeCell").flatMap((one) => rangesOf(attrs(one).ref ?? ""));
    for (const { top, left, bottom, right } of merged) if (rows.get(top)?.cells[left] && bottom < 1048576 && right < 16384) reach(bottom - 1, right - 1);

    // Tables and rules
    const tables = [...links.values()].filter(({ kind }) => kind === "table").flatMap(({ target }) => {
      const one = xml(target);
      const { ref, headerRowCount, totalsRowCount } = attrs(one);
      const { name: style, showFirstColumn, showLastColumn, showRowStripes, showColumnStripes } = attrs(kid(one, "tableStyleInfo"));
      const [range] = rangesOf(ref ?? "");
      return range && style ? [{ range, parts: looks.tableStyle(style), heads: number(headerRowCount, 1), totals: number(totalsRowCount), first: isOn(showFirstColumn), last: isOn(showLastColumn), rowStripes: isOn(showRowStripes), colStripes: isOn(showColumnStripes) }] : [];
    });
    const valueAt = (row: number, col: number) => plainIn(rows.get(row)?.cells[col]?.value);
    const { rules, left } = rulesIn(root, looks, rangesOf, valueAt, (ranges) =>
      ranges.flatMap((range) => {
        const values = [];
        for (let row = range.top; row < Math.min(range.bottom, end.row); row++) for (let col = range.left; col < Math.min(range.right, end.col); col++) values.push(valueAt(row, col));
        return values.filter((value) => value !== undefined);
      }),
    );
    missing.rules += left;

    function inTable(row: number, col: number): Extra | undefined {
      const table = tables.find(({ range }) => isIn(range, row, col));
      if (!table) return undefined;
      const { range, parts, heads, totals } = table;
      const body = row - range.top - heads;
      const [head, total] = [body < 0, row >= range.bottom - totals];
      const part: Record<(typeof TABLE_PARTS)[number], Range | false> = {
        wholeTable: range,
        firstColumnStripe: table.colStripes && !head && !total && (col - range.left) % 2 === 0 && { ...range, left: col, right: col + 1 },
        firstRowStripe: table.rowStripes && !head && !total && body % 2 === 0 && { ...range, top: row, bottom: row + 1 },
        lastColumn: table.last && col === range.right - 1 && { ...range, left: col },
        firstColumn: table.first && col === range.left && { ...range, right: col + 1 },
        headerRow: head && { ...range, bottom: range.top + heads },
        totalRow: total && { ...range, top: range.bottom - totals },
      };
      let look: Extra = {};
      for (const name of TABLE_PARTS) {
        const [of, change] = [part[name], table.parts[name]];
        if (!of || !change) continue;
        const { top, right, bottom, left, across, down } = change.sides ?? {};
        const sides = Object.entries({ top: row === of.top ? top : across, bottom: row === of.bottom - 1 ? bottom : across, left: col === of.left ? left : down, right: col === of.right - 1 ? right : down }).filter(([, line]) => line);
        look = joined(look, { ...change, sides: Object.fromEntries(sides) });
      }
      return look;
    }

    function look(row: number, col: number) {
      const line = rows.get(row);
      const own = line?.cells[col]?.look ?? line?.look ?? colAt(col)?.look ?? looks.looks[0];
      const table = tables.length ? inTable(row, col) : undefined;
      let extra: Extra = {};
      for (const rule of rules) {
        if (!rule.ranges.some((range) => isIn(range, row, col))) continue;
        const found = rule.extra(row, col);
        extra = joined(found ?? {}, extra); // the first rule wins
        if (found && rule.stop) break;
      }
      if (!table && !Object.keys(extra).length) return own;
      const font = { ...own.font, ...(table?.font?.color && !own.font.color && { color: table.font.color }), ...(table?.font?.bold && { bold: true }), ...(table?.font?.italic && { italic: true }), ...extra.font };
      return { ...own, font, fill: extra.fill ?? own.fill ?? table?.fill, sides: { ...table?.sides, ...own.sides, ...extra.sides }, format: extra.format ?? own.format, bar: extra.bar };
    }
    for (const { range } of tables) reach(range.bottom - 1, range.right - 1);

    const drawings = [...drawingsIn(partOf(links, "drawing")), ...sparklinesIn(root, merged)];
    for (const { from, to } of drawings) if (from.row !== undefined) reach(to?.row ?? from.row, to?.col ?? from.col!);
    for (const one of kids(kid(root, "hyperlinks"), "hyperlink")) {
      const { ref, id, location } = attrs(one);
      const target = links.get(id)?.target;
      for (const range of rangesOf(ref ?? "")) if (target || location) goes.push({ range, to: target ? target + (location ? `#${location}` : "") : `#${location}` });
    }

    // How it's printed
    const setup = attrs(kid(root, "pageSetup"));
    const margins = attrs(kid(root, "pageMargins"));
    const [narrow, long] = PAPER[number(setup.paperSize, 9)] ?? PAPER[9];
    const [width, height] = setup.orientation === "landscape" ? [long, narrow] : [narrow, long];
    const inch = (side: string, usual: number) => Math.max(0, number(margins[side], usual)) * 72;
    const options = attrs(kid(root, "printOptions"));
    const texts = kid(root, "headerFooter");
    const slots = (kind: "Header" | "Footer"): Slots => {
      const text = (slot: string) => kid(texts, slot + kind)?.textContent ?? "";
      const { differentFirst, differentOddEven } = attrs(texts);
      return { default: text("odd"), first: isOn(differentFirst) ? text("first") : text("odd"), even: isOn(differentOddEven) ? text("even") : text("odd") };
    };
    const breaks = (kind: string) => new Set(kids(kid(root, kind), "brk").map((one) => number(attrs(one).id)));
    const titles = rangesOf(named("Print_Titles") ?? "");
    const [rowsAgain, colsAgain] = [titles.find(({ right }) => right === 16384), titles.find(({ bottom }) => bottom === 1048576)];
    if (/&G/.test(kids(texts, "oddHeader", "oddFooter").map(({ textContent }) => textContent).join(""))) missing.pictures++;
    const usualHigh = number(about.defaultRowHeight, usual.size * 1.36);
    return {
      name, rows, end, merged, look, links: goes, drawings,
      wide: (col) => colAt(col)?.wide ?? usualWide,
      high: usualHigh,
      hides: isOn(about.zeroHeight),
      areas: rangesOf(named("Print_Area") ?? ""),
      again: { rows: rowsAgain && [rowsAgain.top, rowsAgain.bottom], cols: colsAgain && [colsAgain.left, colsAgain.right] },
      breaks: { rows: breaks("rowBreaks"), cols: breaks("colBreaks") },
      page: { width, height, top: inch("top", 0.75), right: inch("right", 0.7), bottom: inch("bottom", 0.75), left: inch("left", 0.7), header: inch("header", 0.3), footer: inch("footer", 0.3) },
      scale: Math.min(400, Math.max(10, number(setup.scale, 100))) / 100,
      fit: isOn(attrs(kid(kid(root, "sheetPr"), "pageSetUpPr")).fitToPage) ? { wide: number(setup.fitToWidth, 1), tall: number(setup.fitToHeight, 1) } : undefined,
      centered: { across: isOn(options.horizontalCentered), down: isOn(options.verticalCentered) },
      grid: isOn(options.gridLines),
      acrossFirst: setup.pageOrder === "overThenDown",
      firstNumber: isOn(setup.useFirstPageNumber) ? number(setup.firstPageNumber, 1) : undefined,
      headers: slots("Header"),
      footers: slots("Footer"),
      scaled: attrs(texts).scaleWithDoc !== "0",
      zeros: attrs(kid(kid(root, "sheetViews"), "sheetView")).showZeros !== "0",
    };
  }

  function chartAt(links: Links, data: Element | undefined, w: number, h: number) {
    const chart = chartIn(office, links, data, w, h, { app: "Excel", theme, fonts, epoch1904, cells: cellsAt });
    return chart ? chartHtml(chart, w, h) : (missing.charts++, "");
  }
  /** Small charts in cells. */
  function sparklinesIn(root: Element, merged: Range[]): Drawing[] {
    const known = new Map<Element, Data["cells"][]>(); // the values of each group
    return [...root.getElementsByTagNameNS("*", "sparkline")].flatMap((one) => {
      const [range] = rangesOf(kid(one, "sqref")?.textContent ?? "");
      const from = kid(one, "f")?.textContent;
      if (!range || !from) return [];
      const group = one.parentElement!.parentElement!;
      const { bottom, right } = merged.find(({ top, left }) => top === range.top && left === range.left) ?? range;
      const all = () => known.get(group) ?? known.set(group, kids(one.parentElement!, "sparkline").map((other) => cellsAt(kid(other, "f")?.textContent ?? "").cells)).get(group)!;
      return [{ from: { row: range.top, col: range.left, x: 0, y: 0 }, to: { row: bottom, col: right, x: 0, y: 0 }, w: 0, h: 0, html: (w, h) => chartHtml(drawSparkline(group, cellsAt(from).cells, all, w, h, looks.colorOf), w, h) }];
    });
  }
  /** The pictures and shapes that lie on a sheet. */
  function drawingsIn(path: string | undefined): Drawing[] {
    const links = path ? linksOf(path) : undefined;
    const point = (value: string | null | undefined) => number(value) / 12700;
    return kids(xml(path), "twoCellAnchor", "oneCellAnchor", "absoluteAnchor").flatMap((anchor): Drawing[] => {
      if (attrs(kid(anchor, "clientData")).fPrintsWithSheet === "0") return [];
      const place = (name: string): Spot | undefined => {
        const one = kid(anchor, name);
        const said = (what: string) => kid(one, what)?.textContent;
        return one && { row: number(said("row")), col: number(said("col")), x: point(said("colOff")), y: point(said("rowOff")) };
      };
      const [at, size] = [attrs(kid(anchor, "pos")), attrs(kid(anchor, "ext"))];
      const inside = [...anchor.children, ...(kid(kid(anchor, "AlternateContent"), "Choice")?.children ?? [])];
      return inside.filter((one) => /^(pic|sp|cxnSp|grpSp|graphicFrame)$/.test(one.localName) && attrs(within(one, "cNvPr")).hidden !== "1").map((one) => ({
        from: place("from") ?? { x: point(at.x), y: point(at.y) },
        to: place("to"),
        w: point(size.cx),
        h: point(size.cy),
        html: (w, h) => modern(one, w, h, theme, { picture: (id) => pictureAt(links!, id) ?? void missing.pictures++, chart: (data, w, h) => chartAt(links!, data, w, h), text: words }),
      }));
    });
  }
  /** The text in a shape. */
  function words(body: Element, ink = "#000000") {
    return kids(body, "p").map((one) => {
      const align = { ctr: "center", r: "right", just: "justify" }[attrs(kid(one, "pPr")).algn] ?? "left";
      const runs = kids(one, "r", "fld", "br").map((run) => {
        if (run.localName === "br") return "<br>";
        const look = kid(run, "rPr");
        const { sz, b, i, u, strike } = attrs(look);
        const said = attrs(kid(look, "latin")).typeface ?? "+mn-lt";
        const font = said.startsWith("+") ? theme.fonts[said.startsWith("+mj") ? "major" : "minor"].latin || usual.name : said;
        const lines = [u && u !== "none" && "underline", strike && strike !== "noStrike" && "line-through"].filter(Boolean).join(" ");
        return `<span style="font:${isOn(i) ? "italic" : "normal"} ${isOn(b) ? 700 : 400} ${number(sz, 1100) / 100}pt/1.2 '${safe(font.replace(/['\\]/g, ""))}';color:${shapeColor(kid(look, "solidFill"), theme)?.color ?? ink}${lines && `;text-decoration:${lines}`}">${safe(kid(run, "t")?.textContent ?? "")}</span>`;
      });
      return `<p style="margin:0;font-size:11pt;line-height:1.2;white-space:pre-wrap;text-align:${align}">${runs.join("") || "<br>"}</p>`;
    }).join("");
  }
}
