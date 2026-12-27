import { around, type Box } from "@/lib/editor";
import { baseName } from "@/lib/format";
import { openPdf, type WorkOptions } from "./document";
import { readNavigation } from "./navigation";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { readPage, type Cell, type Fonts } from "./read-page";
import { viewOf } from "./stamp";
import { rowsIn, tablesOf, type TableCell } from "./tables";
import { addRuns, LISTED, partsOf, type Look, type Part, type Run } from "./to-text";

export type { Run } from "./to-text";
export type Grid = { rows: number; columns: number; cells: TableCell[]; /** The first row says what's in each column. */ head: boolean };
export type Block = { box: Box } & (
  | { kind: "heading"; level: number; runs: Run[] }
  | { kind: "paragraph"; runs: Run[] }
  /** `level` counts from 0. `marker` is what stands before it, such as "•" or "2.". */
  | { kind: "item"; level: number; marker: string; runs: Run[] }
  | ({ kind: "table" } & Grid)
  | { kind: "picture"; name: string; blob: Blob }
);
/** `page` counts from 1. */
export type Sheet = { page: number; width: number; height: number; blocks: Block[] };
/** Pages count from 1: `empty` ones have no text, and `wrong` ones store other letters than the ones that show. */
export type Structure = { title: string; author?: string; /** Of the whole file. */ pageCount: number; sheets: Sheet[]; empty: number[]; wrong: number[]; /** How many headers, footers and page numbers were left out. */ dropped: number };

type Read = { page: number; index: number; width: number; height: number; groups: Part[][]; tables: Extract<Block, { kind: "table" }>[]; pictures: Box[] };

export const wordsOf = (runs: Run[]) => runs.map(({ text }) => text).join("");
const letters = (text: string) => text.replace(/[^\p{L}]/gu, "").length;
const rounded = (size: number) => Math.round(size * 2) / 2;
/** A line that runs up or down the page is measured on its side. */
const seen = ({ box, turned }: Part): Box => (turned ? { x: box.y, y: box.x, w: box.h, h: box.w } : box);
const isBold = (runs: Run[]) => runs.every(({ bold, text }) => bold || !text.trim());

/** Reads pages, counted from 0, as headings, paragraphs, lists, tables and pictures. `whole` keeps the words that repeat at the edge of each page. */
export async function readStructure(file: File, pages: number[], { whole, pictures }: { whole?: boolean; pictures?: boolean }, { signal, onProgress }: WorkOptions = {}): Promise<Structure> {
  const doc = await openPdf(file);
  const links = readNavigation(doc).links.flatMap((link) => (link.goal && "url" in link.goal ? [{ ...link, url: link.goal.url }] : []));
  const { doc: shown, close } = await openForDrawing(file, undefined, pictures ? undefined : { maxImageSize: 1 });
  const [read, empty, wrong]: [Read[], number[], number[]] = [[], [], []];
  try {
    const fonts: Fonts = new Map();
    for (const [step, index] of pages.entries()) {
      signal?.throwIfAborted();
      onProgress?.({ step, steps: pages.length, label: `Reading page ${step + 1} of ${pages.length}` });
      const { width, height } = viewOf(doc.getPage(index));
      const { cells, rules, looks, pictures: placed, unclear } = await readPage(await shown.getPage(index + 1), doc, index, fonts, "fields");
      const here = links.filter(({ sheet }) => sheet === index + 1);
      const lookOf = ({ piece, box }: Cell): Look => {
        const [x, y] = [box.x + box.w / 2, box.y + box.h / 2];
        return { ...looks[piece!], url: here.find((link) => x > link.x && x < link.x + link.w && y > link.y && y < link.y + link.h)?.url };
      };
      if (!cells.some(({ text }) => text.trim())) empty.push(index + 1);
      else if (unclear === "wrong") wrong.push(index + 1);
      const tables = tablesOf(cells, rules, [width, height]);
      const used = new Set(tables.flatMap((table) => [...table.letters]));
      const rest = cells.filter((cell) => !used.has(cell));
      read.push({
        page: index + 1, index, width, height,
        groups: partsOf(rest, [width, height], lookOf),
        tables: tables.map(({ box, rows, columns, cells, letters }) => ({ kind: "table", box, rows, columns, cells, head: hasHead(cells, columns, [...letters], (letter) => !!looks[letter.piece ?? -1]?.bold) })),
        pictures: pictures ? picturesOn(placed, rest, tables.map(({ box }) => box), width, height) : [],
      });
    }
    const dropped = whole ? 0 : dropRepeated(read);
    const toBlocks = blocksOf(read);
    const sheets: Sheet[] = [];
    for (const one of read) {
      signal?.throwIfAborted();
      const blocks = toBlocks(one);
      for (const table of one.tables) place(blocks, table);
      if (one.pictures.length) {
        onProgress?.({ label: `Saving the pictures of page ${one.page}` });
        const canvas = await drawPage(shown, one.index, (w, h) => Math.min(2.5, Math.sqrt(MOST_PIXELS / (w * h))));
        const scale = canvas.width / one.width;
        for (const [i, box] of one.pictures.entries()) {
          const blob = await cut(canvas, box, scale);
          if (blob) place(blocks, { kind: "picture", box, blob, name: `page-${one.page}-${i + 1}.${blob.type === "image/png" ? "png" : "jpg"}` });
        }
        canvas.width = canvas.height = 0; // Safari keeps canvas memory until this is done
      }
      sheets.push({ page: one.page, width: one.width, height: one.height, blocks });
    }
    if (!whole) joinPages(sheets);
    const first = sheets[0]?.blocks.find((block) => block.kind === "heading");
    const title = doc.getTitle()?.replace(/^Microsoft Word - |\.(docx?|pdf|rtf|odt|indd|xlsx?|pptx?|tex|dvi)$/gi, "").trim() || (first && "runs" in first && wordsOf(first.runs).trim()) || baseName(file.name);
    return { title, author: doc.getAuthor()?.trim() || undefined, pageCount: doc.getPageCount(), sheets, empty, wrong, dropped };
  } finally {
    close();
  }
}

export type FoundTable = Grid & { /** Counts from 1. */ page: number; box: Box };

/** All tables, from top to bottom. One that goes on over the next page is one table, without its first row again. */
export function tablesIn({ sheets }: Structure) {
  const found: FoundTable[] = [];
  let open: { table: FoundTable; sheet: Sheet } | undefined; // a table that ends its page
  for (const sheet of sheets) {
    const { blocks, page } = sheet;
    blocks.forEach((block, i) => {
      if (block.kind !== "table") return;
      const before = i === 0 && open?.sheet.page === page - 1 && open.table.columns === block.columns && Math.abs(open.table.box.x - block.box.x) < 6 && Math.abs(open.table.box.w - block.box.w) < 6 ? open.table : undefined;
      if (before) {
        const same = [before, block].map((table) => JSON.stringify(rowsIn(table)[0]));
        const skip = same[0] === same[1] && block.rows > 1 ? 1 : 0;
        before.cells.push(...block.cells.filter(({ row }) => row >= skip).map((cell) => ({ ...cell, row: cell.row - skip + before.rows })));
        before.rows += block.rows - skip;
      } else found.push({ ...block, cells: [...block.cells], page });
    });
    open = blocks.at(-1)?.kind === "table" ? { table: found.at(-1)!, sheet } : undefined;
  }
  return found;
}

/** Whether the first row names the columns: it's full, and bold or the only one without numbers. */
function hasHead(cells: TableCell[], columns: number, all: Cell[], isBold: (letter: Cell) => boolean) {
  const first = cells.filter(({ row, text }) => row === 0 && text);
  if (first.reduce((sum, { columns }) => sum + columns, 0) < columns - 1) return false;
  const count = first.reduce((sum, { text }) => sum + text.replace(/\s/g, "").length, 0);
  const top = all.filter(({ piece, text }) => piece !== undefined && text.trim()).sort((a, b) => a.box.y - b.box.y).slice(0, count);
  if (top.filter(isBold).length > count * 0.8) return true;
  return !first.some(({ text }) => /\p{N}/u.test(text)) && cells.some(({ row, text }) => row > 0 && /\p{N}/u.test(text));
}

/** Leaves out what stands at the top or bottom of page after page, such as a title or the page number. */
function dropRepeated(read: Read[]) {
  if (read.length < 2) return 0;
  const edge = ({ height }: Read, part: Part) => {
    const { y, h } = seen(part);
    return y + h < height * 0.12 ? "top" : y > height * 0.88 ? "bottom" : undefined;
  };
  const name = (sheet: Read, part: Part) => `${edge(sheet, part)} ${part.text.replace(/\p{N}+/gu, "#").replace(/\s+/g, " ").toLowerCase()}`;
  const counts = new Map<string, number>();
  for (const sheet of read) for (const key of new Set(sheet.groups.flat().filter((part) => edge(sheet, part)).map((part) => name(sheet, part)))) counts.set(key, (counts.get(key) ?? 0) + 1);
  const least = Math.min(read.length, Math.max(3, read.length * 0.3)); // left and right pages can have different ones
  let dropped = 0;
  for (const sheet of read) {
    sheet.groups = sheet.groups.map((parts) => parts.filter((part) => {
      const repeated = !!edge(sheet, part) && counts.get(name(sheet, part))! >= least;
      if (repeated) dropped++;
      return !repeated;
    })).filter((parts) => parts.length);
  }
  return dropped;
}

/** Tells headings from paragraphs by comparing them with most of the text. */
function blocksOf(read: Read[]) {
  const parts = read.flatMap(({ groups }) => groups.flat());
  const count = (size: number) => parts.reduce((sum, part) => sum + (rounded(part.size) === size ? part.text.length : 0), 0);
  const sizes = [...new Set(parts.map(({ size }) => rounded(size)))];
  const usual = sizes.reduce((best, size) => (count(size) > count(best) ? size : best), sizes[0]);
  const large = parts.filter(({ size, text, turned }) => size > usual * 1.15 && !turned && letters(text) > 1 && text.length < 200);
  const steps: number[] = []; // sizes of headings, from large to small
  for (const size of large.map(({ size }) => size).sort((a, b) => b - a)) if (!steps.length || size < steps.at(-1)! * 0.94) steps.push(size);
  const mostlyBold = parts.reduce((sum, { runs, text }) => sum + (isBold(runs) ? text.length : -text.length), 0) > 0;
  const levelOf = (part: Part, parts: Part[]) => {
    if (large.includes(part)) return Math.min(steps.findIndex((size) => part.size > size * 0.94) + 1, 4);
    const next = parts[parts.indexOf(part) + 1];
    const alone = parts[0] === part && !(next && isBold(next.runs));
    return !mostlyBold && alone && !part.turned && isBold(part.runs) && part.size > usual * 0.95 && letters(part.text) > 1 && part.text.length < 120 && !/[.,;:।]$/.test(part.text) ? Math.min(steps.length + 1, 5) : 0;
  };

  return ({ groups }: Read) => {
    const blocks: Block[] = [];
    for (const parts of groups) {
      let lines: Extract<Block, { kind: "paragraph" }> | undefined; // that belong together, such as an address
      for (const part of parts) {
        const box = seen(part);
        const runs = part.runs.map((run) => ({ ...run, text: run.text.replace(/\s*(?:[.·…]\s?){5,}/g, " … ").replace(/\s+/g, " ") }));
        const level = levelOf(part, parts);
        const marker = LISTED.exec(part.text)?.[1];
        if (level) {
          for (const run of runs) run.bold = false; // headings are bold anyway
          const last = blocks.at(-1);
          if (part !== parts[0] && last?.kind === "heading" && last.level === level) {
            addRuns(last.runs, [{ text: " " }, ...runs]); // one heading over two lines
            last.box = around([last.box, box]);
          } else blocks.push({ kind: "heading", level, runs, box });
          lines = undefined;
        } else if (marker && !/^\p{Lu}\.$/u.test(marker)) { // not a name, such as "A. Rahman"
          const last = blocks.at(-1);
          const indent = last?.kind === "item" ? box.x - last.box.x : 0;
          const back = last?.kind === "item" && indent < -part.size ? blocks.findLast((block, i) => block.kind === "item" && Math.abs(block.box.x - box.x) < part.size && blocks.slice(i).every(({ kind }) => kind === "item")) : undefined;
          const level = last?.kind !== "item" ? 0 : back?.kind === "item" ? back.level : indent < -part.size ? 0 : last.level + (indent > part.size ? 1 : 0);
          blocks.push({ kind: "item", level, marker, runs: without(runs, marker.length), box });
          lines = undefined;
        } else if (lines) {
          lines.box = around([lines.box, box]);
          lines.runs.push({ text: "\n" }, ...runs);
        } else blocks.push((lines = { kind: "paragraph", runs, box }));
      }
    }
    return blocks;
  };
}

/** Takes the first letters off, and the space after them. */
function without(runs: Run[], count: number) {
  const rest: Run[] = [];
  for (const run of runs) {
    const text = run.text.slice(count);
    count = Math.max(0, count - run.text.length);
    const clean = rest.length ? text : text.trimStart();
    if (clean) rest.push({ ...run, text: clean });
  }
  return rest;
}

/** Puts a table or picture under what stands right above it on the page. */
function place(blocks: Block[], block: Block) {
  const { x, y, w, h } = block.box;
  const beside = blocks.map(({ box }, i) => ({ i, box })).filter(({ box }) => box.x < x + w && x < box.x + box.w);
  const nearest = (list: { i: number; far: number }[]) => list.reduce((best, one) => (one.far < best.far ? one : best), { i: -1, far: Infinity }).i;
  const above = nearest(beside.map(({ i, box }) => ({ i, far: box.y + box.h / 2 < y + h * 0.1 ? y - box.y - box.h : Infinity })));
  const below = nearest(beside.map(({ i, box }) => ({ i, far: box.y + box.h / 2 > y + h * 0.5 ? box.y - y : Infinity })));
  blocks.splice(above >= 0 ? above + 1 : below >= 0 ? below : blocks.length, 0, block);
}

/** A paragraph that goes on at the top of the next page is one paragraph. */
function joinPages(sheets: Sheet[]) {
  sheets.slice(1).forEach((sheet, i) => {
    const [last, next] = [sheets[i].blocks.at(-1), sheet.blocks[0]];
    if (last?.kind !== "paragraph" || next?.kind !== "paragraph") return;
    const [before, after] = [wordsOf(last.runs), wordsOf(next.runs)];
    if (!/[\p{Ll}\u0980-\u09ff,-]$/u.test(before) || !/^[\p{Ll}\u0980-\u09ff]/u.test(after) || before.length < 40) return;
    if (before.endsWith("-")) last.runs.at(-1)!.text = last.runs.at(-1)!.text.slice(0, -1);
    else last.runs.at(-1)!.text += " ";
    addRuns(last.runs, next.runs);
    sheet.blocks.shift();
  });
}

/** The pictures worth keeping. Some apps cut one into strips, so parts that touch are one. A background with text over it isn't one. */
function picturesOn(placed: Box[], cells: Cell[], tables: Box[], width: number, height: number) {
  const boxes = placed.slice(0, 2000).flatMap(({ x, y, w, h }) => {
    const [left, top, right, bottom] = [Math.max(0, x), Math.max(0, y), Math.min(width, x + w), Math.min(height, y + h)];
    return right > left && bottom > top ? [{ x: left, y: top, w: right - left, h: bottom - top }] : [];
  });
  const touch = (a: Box, b: Box) => a.x <= b.x + b.w + 1 && b.x <= a.x + a.w + 1 && a.y <= b.y + b.h + 1 && b.y <= a.y + a.h + 1;
  const whole: Box[] = [];
  for (let box of boxes) {
    for (let i; (i = whole.findIndex((other) => touch(other, box))) >= 0; ) box = around([box, ...whole.splice(i, 1)]);
    whole.push(box);
  }
  const inside = (box: Box, { x, y, w, h }: Box) => x + w / 2 > box.x && x + w / 2 < box.x + box.w && y + h / 2 > box.y && y + h / 2 < box.y + box.h;
  return whole.filter((box) => Math.min(box.w, box.h) >= 20 && !tables.some((table) => inside(table, box)) && cells.filter((cell) => cell.text.trim() && inside(box, cell.box)).length < 40);
}

/** One part of a drawn page, in the format that makes the smaller file: PNG for drawings, JPG for photos. */
async function cut(page: HTMLCanvasElement, { x, y, w, h }: Box, scale: number) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
  canvas.getContext("2d")!.drawImage(page, -x * scale, -y * scale);
  const [png, jpg] = await Promise.all(["image/png", "image/jpeg"].map((type) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.88))));
  canvas.width = canvas.height = 0;
  return png && jpg ? (png.size <= jpg.size ? png : jpg) : (png ?? jpg);
}
