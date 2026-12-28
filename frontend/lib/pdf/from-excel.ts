import { PDFDocument } from "@cantoo/pdf-lib";
import type { Bookmark } from "@/lib/bookmarks";
import type { LinkItem } from "@/lib/editor";
import { openExcel, rangesOf, visible, type Cell, type Excel, type Run, type Sheet } from "@/lib/excel";
import { familyFor, isIn, type Font, type Line, type Look, type Range } from "@/lib/excel-looks";
import { addressOf } from "@/lib/links";
import { FILL, shown } from "@/lib/number-format";
import { replaced } from "@/lib/office-fonts";
import { readPage, type Mark, type Reading } from "@/lib/page-reader";
import { loadStyle, widthOf, wrap, type Style } from "@/lib/type";
import { savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";
import { saveNavigation } from "./navigation";
import { openPainter } from "./paint";

const MOST = 2000; // pages
const PAD = 2.2; // between the edge of a cell and its text
const INDENT = 6.75;
const OVER = 12; // how far a text may stand out after the last column, before it gets a column of its own
const POINT = 0.75; // in one CSS pixel, for drawings
/** How far a row of letters goes up and down from its baseline, in letter heights. */
const REACH: Record<Font["family"], [number, number]> = { calibri: [0.952, 0.269], sans: [0.93, 0.22], serif: [0.91, 0.24], mono: [0.833, 0.3] };
const BANGLA: [number, number] = [0.98, 0.37];
const isBangla = (text: string) => /[\u0980-\u09ff]/.test(text);

type Row = { parts: { text: string; font: Font; x: number }[]; w: number; up: number; down: number };
/** Breaks a text into rows no wider than `room`. */
function rowsOf(runs: Run[], room: number | undefined, scale = 1): Row[] {
  const text = runs.map((run) => run.text).join("");
  const partsIn = (from: number, to: number) => {
    const parts: Row["parts"] = [];
    let [at, x] = [0, 0];
    for (const run of runs) {
      const part = run.text.slice(Math.max(0, from - at), Math.max(0, to - at));
      if (part) {
        parts.push({ text: part, font: run.font, x });
        x += widthOf(part, run.font) * run.font.size * scale * (run.font.raise ? 0.65 : 1);
      }
      at += run.text.length;
    }
    return { parts, w: x };
  };
  const rows = room === undefined && !text.includes("\n") ? [[0, text.length]] : wrap(text, room ?? Infinity, (from, to) => partsIn(from, to).w);
  return rows.map(([from, to]) => {
    const { parts, w } = partsIn(from, from + text.slice(from, to).trimEnd().length);
    const reach = (parts.length ? parts : [{ text: "", font: runs[0].font }]).map(({ text, font }) => (isBangla(text) ? BANGLA : REACH[font.family]).map((part) => part * font.size * scale));
    return { parts, w, up: Math.max(...reach.map(([up]) => up)), down: Math.max(...reach.map(([, down]) => down)) };
  });
}
const highOf = (rows: Row[]) => rows.reduce((sum, { up, down }) => sum + up + down, 0);

const plain = { alpha: 1, round: 0 };
/** The marks of rows of text. `left` says where a row starts, by its width. */
function writeRows(rows: Row[], left: (w: number) => number, top: number, ink: string, scale: number, more: Pick<Mark, "clip"> = {}) {
  const marks: Mark[] = [];
  let y = top;
  for (const { parts, w, up, down } of rows) {
    for (const { text, font, x } of parts) {
      const size = font.size * scale * (font.raise ? 0.65 : 1);
      const at = left(w) + x;
      const base = y + up - (font.raise ?? 0) * font.size * scale * (font.raise === 1 ? 0.35 : 0.12);
      const wide = widthOf(text, font) * size;
      const color = font.color ?? ink;
      for (const down of [...(font.under ? [0.1] : []), ...(font.strike ? [-0.3] : [])]) marks.push({ ...plain, ...more, kind: "box", x: at, y: base + down * size, w: wide, h: Math.max(0.5, size * 0.06), color });
      if (text.trim()) marks.push({ ...more, kind: "text", x: at, y, w: wide, h: up + down, base, size, style: font, color, alpha: 1, text, spacing: 0 });
    }
    y += up + down;
  }
  return marks;
}

/** A sheet with the places of its rows and columns, in points from its top left. */
type Laid = Sheet & Pick<Excel, "epoch1904"> & { x: number[]; y: number[]; /** The joined cells in each row. */ joins: Map<number, Range[]>; reading?: Reading };
const key = (row: number, col: number) => row * 16384 + col;
const heldBy = ({ joins }: Pick<Laid, "joins">, row: number, col: number) => joins.get(row)?.find(({ left, right }) => col >= left && col < right);

function placesOf(sheet: Sheet, { usual, epoch1904 }: Excel): Laid {
  const { rows, end, merged } = sheet;
  const x = [0];
  for (let col = 0; col < end.col; col++) x[col + 1] = x[col] + sheet.wide(col);
  const joins = new Map<number, Range[]>();
  for (const range of merged) for (let row = range.top; row < Math.min(range.bottom, end.row); row++) joins.set(row, [...(joins.get(row) ?? []), range]);
  const y = [0];
  for (let row = 0; row < end.row; row++) {
    const line = rows.get(row);
    let high = line?.high ?? sheet.high;
    // Files that weren't saved by Excel don't say how high their rows have to be.
    if (line && line.high === undefined) {
      line.cells.forEach(({ look, value }, col) => {
        const range = heldBy({ joins }, row, col);
        if (value === undefined || (range && (range.bottom > row + 1 || range.left !== col)) || (!look.wrap && look.font.size <= usual.size && !look.turn)) return;
        const rows = rowsOf(typeof value === "object" ? value : [{ text: String(value), font: look.font }], look.wrap && typeof value !== "number" && !look.turn ? x[range ? Math.min(range.right, end.col) : col + 1] - x[col] - PAD * 2 - look.indent * INDENT + 1 : undefined);
        high = Math.max(high, look.turn === 90 || look.turn === 180 ? Math.max(...rows.map(({ w }) => w)) + PAD * 2 : highOf(rows) + 1.6);
      });
    }
    y[row + 1] = y[row] + ((line ? line.hidden : sheet.hides) ? 0 : Math.min(409.5, high));
  }
  const laid: Laid = { ...sheet, epoch1904, x, y, joins };
  // Pictures and long texts can reach further than the last cell in use.
  let [right, bottom] = [0, 0];
  for (const [row, { cells }] of rows) {
    const col = cells.findLastIndex((cell) => cell?.value !== undefined);
    if (y[row + 1] > y[row] && !cells[col]?.look.turn && goesTo(laid, col, cells[col] ?? {}, x[end.col] + OVER, Infinity)) for (const { x, w, clip } of textOf(laid, row, col, cells[col])) right = Math.max(right, (clip ? clip.x + clip.w : x + w) - OVER);
  }
  for (const one of sheet.drawings) {
    const box = boxOf(laid, one);
    [right, bottom] = [Math.max(right, box.x + box.w), Math.max(bottom, box.y + box.h)];
  }
  while (x[x.length - 1] < right - 1.5 && x.length <= 16384) x.push(x[x.length - 1] + sheet.wide(x.length - 1));
  while (y[y.length - 1] < bottom - 1.5 && y.length <= 1048576) y.push(y[y.length - 1] + (sheet.hides ? 0 : sheet.high));
  laid.end = { row: y.length - 1, col: x.length - 1 };
  return laid;
}

/** Cuts rows or columns into pages with `room` for each. `again` are on every page after their own. */
function cut(at: number[], from: number, to: number, room: number, breaks: Set<number> | undefined, again: [number, number] | undefined) {
  const pages: [number, number][] = [];
  let start = from;
  for (let i = from; i < to; i++) {
    const more = moreFor(at, start, again);
    if (i > start && (breaks?.has(i) || at[i + 1] - at[start] + more > room + 0.05) && at[i] > at[start]) {
      pages.push([start, i]);
      start = i;
    }
  }
  pages.push([start, to]);
  return pages;
}
const moreFor = (at: number[], start: number, again: [number, number] | undefined) => (again && start >= again[1] ? at[Math.min(at.length - 1, again[1])] - at[Math.min(at.length - 1, again[0])] : 0);

type Page = { sheet: Laid; rows: [number, number]; cols: [number, number]; scale: number };
/** What's on each page of a sheet, in order. Empty pages are left out. */
function pagesOf(sheet: Laid, fitColumns: boolean): Page[] {
  const { page, x, y, again, end } = sheet;
  const [width, height] = [page.width - page.left - page.right, page.height - page.top - page.bottom];
  if (width < 20 || height < 20) throw new PdfError(`The margins of the sheet “${sheet.name}” leave no room on the page. Make them smaller in Excel, then try again.`);
  const fit = fitColumns && sheet.fit?.wide !== 1 ? { wide: 1, tall: 0 } : sheet.fit;
  const own = fit && fit === sheet.fit; // then Excel forgets the breaks that someone added
  const areas = sheet.areas.length ? sheet.areas : [{ top: 0, left: 0, bottom: end.row, right: end.col }];
  return areas.flatMap(({ top, left, bottom, right }) => {
    const [lastRow, lastCol] = [Math.min(bottom, end.row), Math.min(right, end.col)];
    if (top >= lastRow || left >= lastCol) return [];
    const across = (scale: number) => cut(x, left, lastCol, width / scale, fit ? undefined : sheet.breaks.cols, again.cols);
    const down = (scale: number) => cut(y, top, lastRow, height / scale, own ? undefined : sheet.breaks.rows, again.rows);
    let scale = fit ? 1 : sheet.scale;
    if (fit) {
      const fits = (percent: number) => (!fit.wide || (across(percent / 100).length <= fit.wide && x[lastCol] - x[left] <= (width / percent) * 100 * fit.wide)) && (!fit.tall || down(percent / 100).length <= fit.tall);
      let [low, high] = [5, 100];
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (fits(middle)) low = middle;
        else high = middle - 1;
      }
      scale = low / 100;
    }
    const cols = across(scale);
    const rows = down(scale).filter(([from, to]) => {
      for (let row = from; row < to; row++) if (sheet.rows.has(row)) return true;
      return sheet.drawings.some((one) => isOver(sheet, one, [from, to], [left, lastCol]));
    });
    const found: Page[] = [];
    for (const one of sheet.acrossFirst ? rows : cols)
      for (const other of sheet.acrossFirst ? cols : rows) {
        const [row, col] = sheet.acrossFirst ? [one, other] : [other, one];
        if (!isUsed(sheet, row, col)) continue;
        // One column or row that's larger than the page makes the page smaller, so nothing is cut off.
        const [wide, high] = [x[col[1]] - x[col[0]] + moreFor(x, col[0], again.cols), y[row[1]] - y[row[0]] + moreFor(y, row[0], again.rows)];
        found.push({ sheet, rows: row, cols: col, scale: Math.min(scale, width / wide, height / high) });
        if (found.length > MOST) throw tooMany();
      }
    return found;
  });
}
const tooMany = () => new PdfError(`This file would become more than ${MOST} pages, the most this tool can make. In Excel, select the part you need, set it as the print area, then try again.`);
/** Whether there's anything to see in a part of a sheet. */
function isUsed(sheet: Laid, [top, bottom]: [number, number], [left, right]: [number, number]) {
  const { rows, x, y, drawings } = sheet;
  if (x[right] - x[left] < 0.5 || y[bottom] - y[top] < 0.5) return false;
  for (let row = top; row < bottom; row++) {
    const line = rows.get(row);
    if (!line || y[row + 1] === y[row]) continue;
    for (let col = left; col < right; col++) {
      const cell = line.cells[col];
      if (cell && x[col + 1] > x[col] && (cell.value !== undefined || visible(cell.look))) return true;
    }
    for (const col of around(line.cells, left, right)) {
      const cell = line.cells[col];
      if (goesTo(sheet, col, cell, x[left], x[right]) && textOf(sheet, row, col, cell).some(({ x: at, w, clip }) => Math.min(at + w, clip ? clip.x + clip.w : Infinity) > x[left] + 1 && Math.max(at, clip?.x ?? 0) < x[right] - 1)) return true;
    }
  }
  return drawings.some((one) => isOver(sheet, one, [top, bottom], [left, right]));
}
function isOver(sheet: Laid, one: Sheet["drawings"][number], [top, bottom]: [number, number], [left, right]: [number, number]) {
  const { x, y, w, h } = boxOf(sheet, one);
  return x < sheet.x[right] && x + w > sheet.x[left] && y < sheet.y[bottom] && y + h > sheet.y[top];
}

/** The nearest cells with something in them, on both sides. Only their texts can go on into the columns between. */
function around(cells: Cell[], left: number, right: number) {
  let [before, after] = [left - 1, right];
  while (before >= 0 && cells[before]?.value === undefined) before--;
  while (after < cells.length && cells[after]?.value === undefined) after++;
  return [...(before >= 0 ? [before] : []), ...(after < cells.length ? [after] : [])];
}
/** Whether the text of a cell could be long enough to go on between two places. Quick, so that most cells needn't be measured. */
function goesTo({ x }: Laid, col: number, { value, look }: Partial<Cell>, from: number, to: number) {
  if (value === undefined || !look || typeof value === "number" || typeof value === "boolean" || look.wrap) return false;
  const most = typeof value === "string" ? value.length * look.font.size * 1.2 : value.reduce((sum, { text, font }) => sum + text.length * font.size * 1.2, 0);
  return x[col + 1] + most > from && x[col] - most < to;
}

/** Where a drawing is. */
function boxOf({ x, y }: Laid, { from, to, w, h }: Sheet["drawings"][number]) {
  const place = (at: number[], index: number | undefined, more: number) => (index === undefined ? more : Math.min(at[Math.min(at.length - 1, index)] + more, at[Math.min(at.length - 1, index + 1)] || Infinity));
  const [left, top] = [place(x, from.col, from.x), place(y, from.row, from.y)];
  return { x: left, y: top, w: to ? place(x, to.col, to.x) - left : w, h: to ? place(y, to.row, to.y) - top : h };
}

/** The room of a cell, or of the cells that are joined to it. */
const rectOf = ({ x, y }: Laid, { top, left, bottom, right }: Range) => {
  const [one, other] = [Math.min(x.length - 1, left), Math.min(y.length - 1, top)];
  return { x: x[one], y: y[other], w: x[Math.min(x.length - 1, right)] - x[one], h: y[Math.min(y.length - 1, bottom)] - y[other] };
};

/** The text of a cell, on the sheet. */
function textOf(sheet: Laid, row: number, col: number, { value, error }: Cell): Mark[] {
  const { x, end, rows } = sheet;
  const range = heldBy(sheet, row, col) ?? { top: row, left: col, bottom: row + 1, right: col + 1 };
  if (range.top !== row || range.left !== col) return [];
  const look = sheet.look(row, col);
  const box = rectOf(sheet, range);
  if (box.w < 0.5 || box.h < 0.5 || value === undefined || (value === 0 && !sheet.zeros)) return [];
  const { text: said, color } = typeof value === "object" ? { text: "", color: undefined } : shown(value, look.format, sheet.epoch1904);
  const ink = color ?? "#000000";
  const isText = (typeof value === "string" || typeof value === "object") && !error;
  const align = look.align !== "general" ? look.align : isText ? "left" : typeof value === "number" ? "right" : "center";
  const busy = (at: number) => rows.get(row)?.cells[at]?.value !== undefined || !!heldBy(sheet, row, at);
  if (align === "centerContinuous") for (let next = col + 1; next < end.col && !busy(next) && rows.get(row)?.cells[next]?.look.align === align; next++) box.w += x[next + 1] - x[next];

  const inset = look.indent * INDENT;
  const [padLeft, padRight] = [PAD + (align === "right" ? 0 : inset), PAD + (align === "right" ? inset : 0)];
  const room = Math.max(1, box.w - padLeft - padRight + 1); // letters of similar fonts can be a little wider
  const font = color ? { ...look.font, color } : look.font;
  const flat = (text: string) => (look.wrap || look.turn === 255 ? text : text.replace(/\n/g, " ")).replace(/\t/g, " ");
  let runs: Run[] = typeof value === "object" ? value.map((run) => ({ ...run, text: flat(run.text) })) : [{ text: flat(said), font }];
  if (look.turn && look.turn !== 255) return turned(look, box, rowsOf(runs, look.wrap && look.turn % 90 === 0 ? box.h - PAD * 2 : undefined), ink, isText);
  if (look.turn === 255) runs = runs.map((run) => ({ ...run, text: [...new Intl.Segmenter().segment(run.text)].map(({ segment }) => segment).join("\n") }));

  // In pieces, so that a page only gets the ones that are on it.
  if (!look.wrap) runs = runs.flatMap((run) => (run.text.length > 200 ? run.text.match(/[^]{1,150}(?=\s|$)|[^]{150}/gu)!.map((text) => ({ ...run, text })) : run));

  const widest = (scale: number) => Math.max(...rowsOf(runs, undefined, scale).map(({ w }) => w));
  const place = (w: number) => ({ right: box.x + box.w - padRight - w, center: box.x + (box.w - w) / 2, centerContinuous: box.x + (box.w - w) / 2, distributed: box.x + (box.w - w) / 2 })[align] ?? box.x + padLeft;
  const top = (high: number) => ({ top: box.y + 0.6, justify: box.y + 0.6, distributed: box.y + (box.h - high) / 2, center: box.y + (box.h - high) / 2 })[look.upright] ?? box.y + box.h - 0.6 - high;

  if (typeof value === "number" && look.turn !== 255) {
    const [before, after] = said.split(FILL);
    if (after !== undefined) {
      // As in accounting: the sign of the money on the left, the amount on the right.
      const [one, other] = [before, after].map((text) => rowsOf([{ text, font }], undefined));
      const scale = Math.min(1, room / (one[0].w + other[0].w));
      if (scale > 0.5) {
        const [left, right] = [before, after].map((text) => rowsOf([{ text, font }], undefined, scale));
        return [...writeRows(left, () => box.x + PAD, top(highOf(left)), ink, scale), ...writeRows(right, (w) => box.x + box.w - PAD - w, top(highOf(right)), ink, scale)];
      }
    }
    let text = said.replace(FILL, "");
    let scale = Math.min(1, room / (widthOf(text, font) * font.size));
    if (scale < 1 && look.format === "General") {
      const fits = generalIn(value, (text) => widthOf(text, font) * font.size <= room);
      if (fits) [text, scale] = [fits, 1];
    }
    if (scale < 0.5) [text, scale] = ["#".repeat(Math.max(1, Math.floor(room / (widthOf("#", font) * font.size)))), 1];
    const rows = rowsOf([{ text, font }], undefined, scale);
    return writeRows(rows, place, top(highOf(rows)), ink, scale);
  }

  let scale = look.shrink && !look.wrap ? Math.min(1, room / widest(1)) : 1;
  const wrapped = (scale: number) => rowsOf(runs, look.wrap || look.turn === 255 ? room : undefined, scale);
  let made = wrapped(scale);
  // Our fonts can need one more row than the ones in the file. Then the letters get a little smaller.
  if (look.wrap) for (let next = 0.95; next > 0.68 && highOf(made) > box.h + 1; next -= 0.05) made = wrapped((scale = next));
  if (align === "fill" && made[0].w) runs = runs.length === 1 ? [{ ...runs[0], text: runs[0].text.repeat(Math.max(1, Math.floor(room / made[0].w))) }] : runs, (made = wrapped(scale));
  const widestRow = Math.max(...made.map(({ w }) => w));
  let [from, to] = [box.x, box.x + box.w];
  const free = !look.wrap && isText && range.right === col + 1 && range.bottom === row + 1 && align !== "fill" && align !== "centerContinuous";
  if (free) {
    const start = place(widestRow);
    for (let next = col + 1; to < start + widestRow && !busy(next); next++) {
      if (next >= end.col) to = Infinity;
      else to = x[next + 1];
    }
    for (let next = col - 1; from > start && next >= 0 && !busy(next); next--) from = x[next];
  }
  const start = place(widestRow);
  const tall = highOf(made) > box.h + 2;
  const over = tall || start < from - 1 || start + widestRow > to + 1;
  const [left, right] = [Math.max(from, start - 1000), Math.min(to, start + widestRow + 1000)];
  return writeRows(made, place, top(highOf(made)), ink, scale, over ? { clip: { x: left, w: right - left, y: tall ? box.y : box.y - 20, h: tall ? box.h : box.h + 40 } } : {});
}
/** Text that was turned. `turn` is as in Excel: up to 90 degrees to the left, and from 91 on to the right. */
function turned({ turn, align, upright }: Look, box: { x: number; y: number; w: number; h: number }, rows: Row[], ink: string, isText: boolean): Mark[] {
  const degrees = turn > 90 ? 90 - turn : turn;
  const angle = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const [w, h] = [Math.max(...rows.map((row) => row.w)), highOf(rows)];
  const [wide, tall] = [w * cos + h * Math.abs(sin), w * Math.abs(sin) + h * cos];
  const side = align === "general" ? (Math.abs(degrees) === 90 || !isText ? "right" : "left") : align;
  const middle = { x: { left: box.x + PAD + wide / 2, right: box.x + box.w - PAD - wide / 2 }[side] ?? box.x + box.w / 2, y: { top: box.y + PAD + tall / 2, bottom: box.y + box.h - PAD - tall / 2 }[upright] ?? box.y + box.h / 2 };
  return writeRows(rows, (wide) => -wide / 2, -h / 2, ink, 1).flatMap((mark): Mark[] => {
    if (mark.kind !== "text") return []; // shortcut: turned text has no line under it, turn boxes too when someone needs it
    const [x, y] = [mark.x, mark.base];
    return [{ ...mark, x: middle.x + x * cos + y * sin, base: middle.y - x * sin + y * cos, y: middle.y - 1, h: 2, turn: degrees }];
  });
}

/** A number without a format, with as many digits as there's room for. */
function generalIn(value: number, fits: (text: string) => boolean) {
  const whole = Math.trunc(value).toString().length;
  for (let digits = Math.max(0, 11 - whole); digits >= 0 && Math.abs(value) < 1e11; digits--) {
    const text = String(Number(value.toFixed(digits)));
    if (fits(text) && (Number(text) || !value)) return text;
  }
  for (let digits = 5; digits >= 0; digits--) {
    const text = value.toExponential(digits).replace(/e([+-])(\d)$/, "E$10$2").replace("e", "E");
    if (fits(text)) return text;
  }
  return undefined;
}

/** Everything in a part of a sheet: colors with the texts on them, and the lines. */
function cellsIn(sheet: Laid, [top, bottom]: [number, number], [left, right]: [number, number]) {
  const { x, y, rows } = sheet;
  const looks = new Map<number, ReturnType<Sheet["look"]>>();
  const lookAt = (row: number, col: number) => {
    const id = key(row, col);
    if (!looks.has(id)) looks.set(id, sheet.look(row, col));
    return looks.get(id)!;
  };
  const holder = (row: number, col: number) => heldBy(sheet, row, col);

  const fills: (Mark & { kind: "box" })[] = [];
  const open = new Map<string, Mark>(); // colors that can go on in the next row
  const bars: Mark[] = [];
  for (let row = top; row < bottom; row++) {
    if (y[row + 1] === y[row]) continue;
    for (let col = left; col < right; ) {
      const colorAt = (col: number) => {
        const held = holder(row, col);
        return (held ? lookAt(held.top, held.left) : lookAt(row, col)).fill;
      };
      const color = colorAt(col);
      let next = col + 1;
      while (next < right && colorAt(next) === color) next++;
      if (color && color !== "#ffffff" && x[next] > x[col]) {
        const id = `${col} ${next} ${color}`;
        const above = open.get(id);
        if (above && Math.abs(above.y + above.h - y[row]) < 0.01) above.h = y[row + 1] - above.y;
        else {
          const mark = { ...plain, kind: "box" as const, x: x[col], y: y[row], w: x[next] - x[col], h: y[row + 1] - y[row], color };
          open.set(id, mark);
          fills.push(mark);
        }
      }
      col = next;
    }
    for (let col = left; col < right; col++) {
      const { bar } = rows.get(row)?.cells[col] ? lookAt(row, col) : {};
      if (bar?.share) bars.push({ ...plain, kind: "box", x: x[col] + 1, y: y[row] + 1, w: Math.max(0, x[col + 1] - x[col] - 2) * bar.share, h: Math.max(0, y[row + 1] - y[row] - 2), color: bar.color });
    }
  }

  const texts: Mark[] = [];
  const [from, to] = [x[left], x[right]];
  const add = (marks: Mark[]) => {
    for (const mark of marks) {
      const [start, end] = mark.kind === "text" && mark.turn ? [mark.x - 1, mark.x + 1] : [Math.max(mark.x, mark.clip?.x ?? -Infinity), Math.min(mark.x + mark.w, mark.clip ? mark.clip.x + mark.clip.w : Infinity)];
      if (end <= from + 0.2 || start >= to - 0.2) continue;
      if (start >= from - 1 && end <= (right === sheet.end.col ? to + OVER : to + 1)) texts.push(mark);
      else {
        const [one, other] = [Math.max(from, start), Math.min(to, end)];
        texts.push({ ...mark, clip: { x: one, w: other - one, y: mark.clip?.y ?? mark.y - 20, h: mark.clip?.h ?? mark.h + 40 } });
      }
    }
  };
  for (let row = top; row < bottom; row++) {
    const line = rows.get(row);
    if (!line || y[row + 1] === y[row]) continue;
    for (let col = left; col < right; col++) if (line.cells[col]) add(textOf(sheet, row, col, line.cells[col]));
    for (const col of around(line.cells, left, right)) if (goesTo(sheet, col, line.cells[col], from, to)) add(textOf(sheet, row, col, line.cells[col]));
  }
  // Joined cells that start on another page
  for (const held of sheet.merged) {
    if (isIn({ top, left, bottom, right }, held.top, held.left) || held.top >= bottom || held.bottom <= top || held.left >= right || held.right <= left) continue;
    const cell = rows.get(held.top)?.cells[held.left];
    if (cell && (held.top < top || held.top >= bottom || cell.look.wrap || typeof cell.value === "number")) add(textOf(sheet, held.top, held.left, cell));
  }

  // Lines. Two cells share the one between them, and the thicker one wins.
  const lines: Mark[] = [];
  const stronger = (one: Line | undefined, other: Line | undefined) => (one && other ? (other.thick > one.thick ? other : one) : (one ?? other));
  const pale: Line | undefined = sheet.grid ? { thick: 0.25, color: "#808080", kind: "solid" } : undefined;
  const sideOf = (row: number, col: number, side: "top" | "right" | "bottom" | "left") => (row < 0 || col < 0 || row >= sheet.end.row || col >= sheet.end.col ? undefined : lookAt(row, col).sides[side]);
  const inOne = (row: number, col: number, other: number, next: number) => {
    const held = holder(row, col);
    return held !== undefined && held === holder(other, next);
  };
  const draw = (across: boolean, at: number, start: number, end: number, { thick, color, kind }: Line) => {
    const put = (off: number, thick: number, from: number, to: number) => lines.push({ ...plain, kind: "box", color, ...(across ? { x: from, y: at + off - thick / 2, w: to - from, h: thick } : { x: at + off - thick / 2, y: from, w: thick, h: to - from }) });
    const [one, other] = [start - (kind === "solid" ? thick / 2 : 0), end + (kind === "solid" ? thick / 2 : 0)];
    if (kind === "double") for (const off of [-0.8, 0.8]) put(off, 0.5, one, other);
    else if (kind === "solid") put(0, thick, one, other);
    else {
      const step = Math.max(0.6, thick) * (kind === "dotted" ? 1.5 : 4);
      for (let from = one; from < other; from += step * 2) put(0, thick, from, Math.min(other, from + step));
    }
  };
  const same = (one: Line | undefined, other: Line | undefined) => one === other || (!!one && !!other && one.thick === other.thick && one.color === other.color && one.kind === other.kind);
  for (const across of [true, false]) {
    const [first, last, begin, stop, at, along] = across ? [top, bottom, left, right, y, x] : [left, right, top, bottom, x, y];
    for (let edge = first; edge <= last; edge++) {
      if (edge > first && edge < last && at[edge] === at[edge - 1]) continue; // hidden
      const lineAt = (i: number) => {
        if (along[i + 1] === along[i]) return undefined;
        const [row, col] = across ? [edge, i] : [i, edge];
        const [before, behind] = across ? [row - 1, col] : [row, col - 1];
        if (inOne(row, col, before, behind)) return undefined;
        return stronger(sideOf(row, col, across ? "top" : "left"), sideOf(before, behind, across ? "bottom" : "right")) ?? pale;
      };
      let [start, line] = [begin, lineAt(begin)];
      for (let i = begin + 1; i <= stop; i++) {
        const next = i < stop ? lineAt(i) : undefined;
        if (i < stop && same(line, next)) continue;
        if (line) draw(across, at[edge], along[start], along[i], line);
        [start, line] = [i, next];
      }
    }
  }
  return { marks: [...fills, ...bars, ...texts], lines };
}

type Said = { page: number; pages: number; sheet: string; file: string };
/** The parts of a header or footer: left, middle and right. */
function headerParts(code: string, usual: Font, { page, pages, sheet, file }: Said) {
  const parts: Record<string, Run[]> = { L: [], C: [], R: [] };
  let [part, font] = ["C", usual];
  const now = new Date();
  const say = (text: string) => void parts[part].push({ text, font });
  for (const [, plain, name, size, color, sign, more] of code.matchAll(/([^&]+)|&(?:"([^"]*)"|(\d+)|K([0-9a-f]{6}|\d\d[+-]\d{3})|([\s\S])([+-]\d+)?)/gi)) {
    if (plain) say(plain.replace(/\r\n?/g, "\n"));
    else if (name !== undefined) {
      const [face, style = ""] = name.split(",");
      font = { ...font, ...(face !== "-" && { name: face, family: familyFor(face) }), bold: /bold/i.test(style), italic: /italic|oblique/i.test(style) };
    } else if (size) font = { ...font, size: Math.min(409, Number(size)) || font.size };
    else if (color) font = { ...font, color: /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : undefined };
    else if (/[LCR]/i.test(sign)) [part, font] = [sign.toUpperCase(), usual];
    else {
      const text = { P: String(page + Number(more ?? 0)), N: String(pages), D: now.toLocaleDateString(), T: now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), F: file, A: sheet, "&": "&" }[sign.toUpperCase()];
      if (text !== undefined) say(text + (more && !/p/i.test(sign) ? more : ""));
      if (/b/i.test(sign)) font = { ...font, bold: !font.bold };
      if (/i/i.test(sign)) font = { ...font, italic: !font.italic };
      if (/[ue]/i.test(sign)) font = { ...font, under: !font.under };
      if (/s/i.test(sign)) font = { ...font, strike: !font.strike };
      if (/x/i.test(sign)) font = { ...font, raise: font.raise === 1 ? undefined : 1 };
      if (/y/i.test(sign)) font = { ...font, raise: font.raise === -1 ? undefined : -1 };
    }
  }
  return parts;
}

/** Loads the fonts of all cells, because everything is measured with them. */
async function loadFonts({ sheets, usual }: Excel, file: string) {
  const styles = new Map<string, Style>();
  let bangla = isBangla([file, ...sheets.map(({ name }) => name)].join()); // headers can show the names
  const add = ({ family, bold, italic }: Style) => void styles.set(`${family} ${bold} ${italic}`, { family, bold, italic });
  add(usual);
  for (const { rows, headers, footers } of sheets) {
    for (const code of [...Object.values(headers), ...Object.values(footers)])
      for (const { font, text } of Object.values(headerParts(code, usual, { page: 1, pages: 1, sheet: "", file: "" })).flat()) add(font), (bangla ||= isBangla(text));
    for (const { cells } of rows.values()) {
      cells.forEach(({ look, value }) => {
        if (value === undefined) return;
        for (const { font, text } of typeof value === "object" ? value : [{ font: look.font, text: String(value) }]) add(font), (bangla ||= isBangla(text));
        bangla ||= /\[\$/.test(look.format); // money, months or digits in Bangla
      });
    }
  }
  for (const style of [...styles.values()]) add({ ...style, bold: true }), add({ ...style, italic: true }); // for tables and rules
  await Promise.all([...styles.values()].map((style) => loadStyle(style, bangla ? "aক" : "a")));
}

/** Makes a PDF from an Excel file (XLSX), with the pages that Excel prints. `fitColumns` makes wide sheets smaller, so that all columns are on one page. */
export async function excelToPdf(file: File, name: string, fitColumns: boolean, work: WorkOptions = {}) {
  const { signal, onProgress } = work;
  let last = 0;
  const pause = async () => {
    if (performance.now() - last > 40) await new Promise((resolve) => setTimeout(resolve)); // lets the page show the progress, and lets someone cancel
    last = performance.now();
    signal?.throwIfAborted();
  };
  onProgress?.({ label: "Reading the file" });
  await pause();
  const book = await openExcel(file);
  onProgress?.({ label: "Laying out the pages" });
  await pause();
  await loadFonts(book, file.name);

  const pages: Page[] = [];
  for (const one of book.sheets) {
    const sheet = placesOf(one, book);
    if (sheet.drawings.length) sheet.reading = await readDrawings(sheet, signal);
    pages.push(...pagesOf(sheet, fitColumns));
    await pause();
  }
  if (!pages.length) throw new PdfError("There's nothing to put in a PDF. All sheets in this file are empty or hidden.");
  if (pages.length > MOST) throw tooMany();

  const doc = await PDFDocument.create();
  const painter = await openPainter(doc);
  const links: LinkItem[] = [];
  let number = 0;
  for (const [i, { sheet, rows, cols, scale }] of pages.entries()) {
    onProgress?.({ step: i, steps: pages.length, label: `Writing page ${i + 1} of ${pages.length}` });
    await pause();
    const { page: paper, x, y, again, centered, reading } = sheet;
    const starts = pages[i - 1]?.sheet !== sheet;
    number = starts && sheet.firstNumber !== undefined ? sheet.firstNumber : number + 1;
    const page = doc.addPage([paper.width, paper.height]);
    const parts = (at: number[], own: [number, number], again: [number, number] | undefined) => (moreFor(at, own[0], again) ? [[again![0], Math.min(at.length - 1, again![1])] as [number, number], own] : [own]);
    const [down, across] = [parts(y, rows, again.rows), parts(x, cols, again.cols)];
    const size = (at: number[], list: [number, number][]) => list.reduce((sum, [from, to]) => sum + (at[to] - at[from]) * scale, 0);
    const [spareX, spareY] = [paper.width - paper.left - paper.right - size(x, across), paper.height - paper.top - paper.bottom - size(y, down)];
    let [commands, lined, drawn] = ["", "", ""];
    let top = paper.top + (centered.down ? spareY / 2 : 0);
    for (const down1 of down) {
      let left = paper.left + (centered.across ? spareX / 2 : 0);
      for (const across1 of across) {
        const { marks, lines } = cellsIn(sheet, down1, across1);
        const at = { left: left - x[across1[0]] * scale, scale };
        const [from, to] = [y[down1[0]], y[down1[1]]];
        commands += await painter.part(page, marks, { ...at, from, to, top });
        lined += await painter.part(page, lines, { ...at, from: from - 2, to: to + 2, top: top - 2 * scale }); // with those at the edges
        if (reading) drawn += await painter.part(page, cutTo(reading.marks, { x: x[across1[0]] / POINT, y: from / POINT, w: (x[across1[1]] - x[across1[0]]) / POINT, h: (to - from) / POINT }), { left: at.left, scale: scale * POINT, from: from / POINT, to: to / POINT, top });
        if (down1 === rows && across1 === cols) {
          for (const { range, to: goal } of sheet.links) {
            const [first, end, start, stop] = [Math.max(range.top, rows[0]), Math.min(range.bottom, rows[1]), Math.max(range.left, cols[0]), Math.min(range.right, cols[1])];
            const found = first < end && start < stop && goalOf(goal);
            if (found) links.push({ id: links.length + 1, kind: "link", sheet: i + 1, turn: 0, x: at.left + x[start] * scale, y: top + (y[first] - from) * scale, w: (x[stop] - x[start]) * scale, h: (y[end] - y[first]) * scale, goal: found });
          }
        }
        left += (x[across1[1]] - x[across1[0]]) * scale;
      }
      top += (y[down1[1]] - y[down1[0]]) * scale;
    }
    painter.put(page, (await headers(page, sheet, scale, starts, number)) + commands + lined + drawn);
  }
  await painter.finish();
  doc.setTitle(book.title || name);
  const { blob, pages: count } = await savePdf(doc, signal);

  const named = [...new Set(pages.map(({ sheet }) => sheet))];
  const bookmarks = named.length > 1 ? named.map((sheet, i): Bookmark => ({ id: i + 1, title: sheet.name, level: 0, page: pages.findIndex((page) => page.sheet === sheet) })) : [];
  const linked = links.length || bookmarks.length ? await saveNavigation(new File([blob], `${name}.pdf`), { links, bookmarks }, { signal }) : { blob };
  /** Whether the columns of a sheet are on more than one page. */
  const split = pages.some(({ sheet, cols, rows }) => pages.some((other) => other.sheet === sheet && other.rows[0] === rows[0] && other.cols[0] === cols[1]));
  return { blob: linked.blob, pages: count, pictured: painter.pictured, fonts: replaced(book.fonts), missing: book.missing, split };

  /** Where a link leads: an address, or the page with a cell. */
  function goalOf(to: string): LinkItem["goal"] {
    if (!to.startsWith("#")) {
      const url = addressOf(to);
      return url ? { url } : undefined;
    }
    const said = book.names.get(to.slice(1).toLowerCase()) ?? to.slice(1);
    const name = /^(?:'((?:[^']|'')*)'|([^!]*))!/.exec(said);
    const [cell] = rangesOf(said);
    const mine = pages.map((page, index) => ({ ...page, index })).filter(({ sheet }) => sheet.name.toLowerCase() === (name?.[1]?.replaceAll("''", "'") ?? name?.[2])?.toLowerCase());
    const found = mine.find(({ rows, cols }) => cell && cell.top >= rows[0] && cell.top < rows[1] && cell.left >= cols[0] && cell.left < cols[1]) ?? mine[0];
    return found && { page: found.index };
  }

  async function headers(page: ReturnType<PDFDocument["addPage"]>, sheet: Laid, scale: number, starts: boolean, number: number) {
    const slot = starts ? "first" : number % 2 ? "default" : "even";
    const { page: paper } = sheet;
    const marks: Mark[] = [];
    for (const [code, above] of [[sheet.headers[slot], true], [sheet.footers[slot], false]] as const) {
      if (!code) continue;
      for (const [part, runs] of Object.entries(headerParts(code, book.usual, { page: number, pages: pages.length, sheet: sheet.name, file: file.name }))) {
        if (!runs.some(({ text }) => text.trim())) continue;
        const size = sheet.scaled ? scale : 1;
        const rows = rowsOf(runs, undefined, size);
        const room = paper.width - paper.left - paper.right;
        marks.push(...writeRows(rows, (w) => paper.left + { L: 0, C: (room - w) / 2, R: room - w }[part as "L"], above ? paper.header : paper.height - paper.footer - highOf(rows), "#000000", size));
      }
    }
    return marks.length ? painter.part(page, marks, { from: 0, to: paper.height, left: 0, top: 0, scale: 1 }) : "";
  }
}

/** The marks that are between two sides, without what sticks out. */
const cutTo = (marks: Mark[], room: { x: number; y: number; w: number; h: number }) =>
  marks.flatMap((mark): Mark[] => {
    const { x, w } = mark.clip ?? mark;
    if (x >= room.x + room.w || x + w <= room.x) return [];
    if (x >= room.x - 1 && x + w <= room.x + room.w + 1) return [mark];
    const [from, to] = [Math.max(x, room.x), Math.min(x + w, room.x + room.w)];
    return [{ ...mark, clip: { x: from, w: to - from, y: mark.clip?.y ?? room.y, h: mark.clip?.h ?? room.h } }];
  });

/** Lets the browser lay out the pictures and shapes of a sheet. */
function readDrawings(sheet: Laid, signal?: AbortSignal) {
  const [width, height] = [sheet.x.at(-1)!, sheet.y.at(-1)!];
  let tallest = 0;
  const html = sheet.drawings.map((one) => {
    const { x, y, w, h } = boxOf(sheet, one);
    tallest = Math.max(tallest, h);
    return w > 0 || h > 0 ? `<div style="position:absolute;left:${x}pt;top:${y}pt;width:${w}pt;height:${h}pt">${one.html(w, h)}</div>` : "";
  });
  return readPage(`<!doctype html><html><head><style>html{overflow:hidden}body img,body svg{max-width:none!important}</style></head><body><div style="position:relative;width:${width}pt;height:${height}pt">${html.join("")}</div></body></html>`, Math.ceil(width / POINT), Math.ceil(tallest / POINT) + 100, signal);
}
