import { PDFDocument, PDFName, type PDFPage } from "@cantoo/pdf-lib";
import { lexer, type Token, type Tokens } from "marked";
import type { Bookmark } from "@/lib/bookmarks";
import type { Family, LinkItem } from "@/lib/editor";
import { addressOf } from "@/lib/links";
import { FAMILIES, loadStyle, ROW, widthOf, wrap, type Style } from "@/lib/type";
import { savePdf, type WorkOptions } from "./document";
import { n, rgb } from "./edit";
import { PdfError } from "./error";
import { PAGE_SIZES } from "./from-images";
import { saveNavigation } from "./navigation";
import { nameFor } from "./stamp";
import { openTypesetter } from "./typeset";

export type ComposeOptions = { /** Used when the text has no title of its own. */ name: string; paper: "a4" | "letter"; family: Family; /** Letter height in points. */ size: number; markdown?: boolean };

/** A text file's words, whatever way they were stored. */
export async function readText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > 2 && !(bytes[0] === 0xff || bytes[0] === 0xfe) && bytes.subarray(0, 1000).includes(0)) throw new PdfError("This isn't a text file.");
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : undefined;
  if (wide) return new TextDecoder(wide).decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes); // older files from Windows
  }
}

const MARGIN = 56; // points, about 2 cm
const [INK, SOFT, LINE, SHADE, BLUE] = ["#111111", "#4b5563", "#c8ccd4", "#f1f2f5", "#1d4ed8"];

/** Words that look the same. */
type Run = { text: string; bold?: boolean; italic?: boolean; code?: boolean; strike?: boolean; /** An address, or a heading of this text after "#". */ to?: string };
type Row = { from: number; to: number; w: number };
type Look = { size: number; color?: string; align?: "left" | "center" | "right" };

const tidy = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\n]*\t[^\n]*/g, (line) => line.replace(/([^\t]*)\t/g, (_, before: string) => before + " ".repeat(4 - (before.length % 4))))
    // eslint-disable-next-line no-control-regex
    .replace(/[\0-\x08\x0b\x0e-\x1f\x7f\ufeff]/g, "");
/** Text as a browser would show it, without tags and with "&amp;" as "&". */
function plain(html: string) {
  if (!/[<&]/.test(html)) return html;
  const { body } = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n"), "text/html");
  body.querySelectorAll("script, style").forEach((one) => one.remove());
  return body.textContent ?? "";
}
/** The name that links use for a heading, as on GitHub. */
const anchor = (title: string) => `#${title.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s/g, "-")}`;
const wordsOf = (runs: Run[]) => runs.map(({ text }) => text).join("");

/** Makes a PDF from plain text or Markdown. The words are real text with bookmarks and links, not a picture. */
export async function composePdf(typed: string, { name, paper, family, size, markdown }: ComposeOptions, work: WorkOptions = {}) {
  const { signal, onProgress } = work;
  let text = tidy(typed);
  if (!text.trim()) throw new PdfError("There's no text to put in a PDF.");
  const doc = await PDFDocument.create();
  const type = await openTypesetter(doc);
  const [width, height] = PAGE_SIZES[paper];
  const [top, bottom, room] = [MARGIN, height - MARGIN, width - MARGIN * 2];

  let page: PDFPage;
  let [under, over] = ["", ""]; // commands for what's behind the words, and for the words
  let y = top;
  let count = 0;
  let pictured = false;
  let images = 0;
  const links: (Omit<LinkItem, "goal"> & { to: string })[] = [];
  const bookmarks: Bookmark[] = [];
  const places = new Map<string, number>(); // the page of each heading
  const panes: { x: number; w: number; color: string; from: number }[] = []; // behind quotes and code, which can go on over several pages
  const marks: ((x: number, base: number) => Promise<void>)[] = []; // of lists, waiting for the first row of their text
  const ready = new Map<string, Promise<unknown>>();

  const box = (x: number, down: number, w: number, h: number, color: string) => `${rgb(color).join(" ")} rg ${[x, height - down - h, w, h].map(n).join(" ")} re f\n`;
  const shade = ({ x, w, color, from }: (typeof panes)[number]) => y > from + 1 && (under += box(x, from, w, y - from, color));
  function close() {
    panes.forEach(shade);
    page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(under + over)));
  }
  async function next() {
    if (count) close();
    signal?.throwIfAborted();
    onProgress?.({ label: `Writing page ${++count}` });
    await new Promise((resolve) => setTimeout(resolve)); // lets the page show that, and lets someone cancel
    page = doc.addPage([width, height]);
    [under, over, y] = ["", "", top];
    for (const pane of panes) pane.from = top;
  }
  /** Starts a new page when something this high doesn't fit any more. */
  const need = async (room: number) => void (y + room > bottom && y > top && (await next()));
  const skip = (gap: number) => (y = y > top ? Math.min(y + gap, bottom) : y);

  const styleOf = ({ bold, italic, code }: Run): Style => ({ family: code ? "mono" : family, bold: !!bold, italic: !!italic });
  const sizeOf = ({ code }: Run, size: number) => (code && family !== "mono" ? size * 0.92 : size);
  const load = (runs: Run[]) =>
    Promise.all(
      runs.map((run) => {
        const style = styleOf(run);
        const key = JSON.stringify(style);
        if (!ready.has(key)) ready.set(key, loadStyle(style));
        return ready.get(key);
      }),
    );
  /** The parts of some runs between two letters of their joined text. */
  const between = (runs: Run[], from: number, to: number) => {
    let at = 0;
    return runs.flatMap((run) => {
      const [start, end] = [Math.max(from, at), Math.min(to, at + run.text.length)];
      const part = run.text.slice(start - at, Math.max(start, end) - at);
      at += run.text.length;
      return part ? [{ ...run, text: part }] : [];
    });
  };
  const measure = (runs: Run[], size: number) => runs.reduce((sum, run) => sum + widthOf(run.text, styleOf(run)) * sizeOf(run, size), 0);
  async function rowsOf(runs: Run[], room: number, size: number): Promise<Row[]> {
    await load(runs);
    const words = wordsOf(runs);
    const wide = (from: number, to: number) => measure(between(runs, from, to), size);
    return wrap(words, room + 0.5, wide).map(([from, to]) => {
      const end = from + words.slice(from, to).trimEnd().length;
      return { from, to: end, w: wide(from, end) };
    });
  }
  /** Writes one row with its top at `y`. */
  async function writeRow(runs: Run[], { from, to, w }: Row, x: number, room: number, { size, color = INK, align = "left" }: Look) {
    const base = y + FAMILIES[family].baseline * size;
    x += (room - w) * { left: 0, center: 0.5, right: 1 }[align];
    for (const run of between(runs, from, to)) {
      const [look, letters] = [styleOf(run), sizeOf(run, size)];
      const wide = widthOf(run.text, look) * letters;
      const ink = run.to ? BLUE : color;
      if (run.code && !panes.some((pane) => pane.color === SHADE)) under += box(x - 1.5, base - letters * 0.85, wide + 3, letters * 1.15, SHADE);
      if (run.text.trim()) {
        const drawn = await type.write(run.text, { ...look, color: ink }, letters, x, height - base, (kind, ref) => nameFor(page, kind, ref));
        pictured ||= / Do Q$/m.test(drawn);
        over += `${rgb(ink).join(" ")} rg\n${drawn}`;
      }
      if (run.strike) over += box(x, base - letters * 0.3, wide, letters * 0.06, ink);
      if (run.to) {
        over += box(x, base + letters * 0.12, wide, letters * 0.05, ink);
        links.push({ id: links.length + 1, kind: "link", sheet: count, turn: 0, x, y: base - letters * 0.9, w: wide, h: letters * 1.2, to: run.to });
      }
      x += wide;
    }
  }
  async function paragraph(runs: Run[], x: number, room: number, look: Look) {
    const high = look.size * ROW;
    for (const row of await rowsOf(runs, room, look.size)) {
      await need(high);
      for (const mark of marks.splice(0)) await mark(x, y + FAMILIES[family].baseline * look.size);
      await writeRow(runs, row, x, room, look);
      y += high;
    }
  }

  let title = name;
  await next();
  if (!markdown) {
    for (const [i, part] of text.split("\f").entries()) {
      if (i) await next();
      for (const line of part.replace(/\n$/, "").split("\n")) await paragraph([{ text: line }], MARGIN, room, { size });
    }
  } else {
    text = text.replace(/\f/g, "\n").replace(/^---\n(?:[\w-]+:.*\n|[ -].*\n|\n)*---\n/, ""); // details for a website, not part of the text
    const tokens = lexer(text, { gfm: true });
    const headings = new Set(tokens.flatMap((token) => (token.type === "heading" ? [anchor(wordsOf(inline(token.tokens)))] : [])));
    await blocks(tokens, MARGIN, room, size * 0.7);

    /** The runs of a paragraph. */
    function inline(tokens: Token[] = [], look: Omit<Run, "text"> = {}): Run[] {
      return tokens.flatMap((token): Run[] => {
        const inner = (more: Omit<Run, "text"> = {}) => inline((token as Tokens.Generic).tokens, { ...look, ...more });
        switch (token.type) {
          case "strong": return inner({ bold: true });
          case "em": return inner({ italic: true });
          case "del": return inner({ strike: true });
          case "codespan": return [{ ...look, text: (token as Tokens.Codespan).text.replace(/\n/g, " "), code: true }];
          case "br": return [{ text: "\n" }];
          case "checkbox": return [];
          case "html": return /^<br\s*\/?>$/i.test(token.raw.trim()) ? [{ text: "\n" }] : [];
          case "image":
            images++;
            return [{ ...look, text: `[Picture${(token as Tokens.Image).text ? `: ${plain((token as Tokens.Image).text)}` : ""}]`, italic: true }];
          case "link": {
            const { href } = token as Tokens.Link;
            const to = href.startsWith("#") ? (headings?.has(decode(href)) ? decode(href) : undefined) : /^(https?:|mailto:|tel:)/i.test(href) ? addressOf(href) : undefined;
            return inner(to ? { to } : {});
          }
          default: return (token as Tokens.Text).tokens ? inner() : [{ ...look, text: plain((token as Tokens.Text).text ?? token.raw).replace(/\s*\n\s*/g, " ") }];
        }
      });
    }

    async function blocks(tokens: Token[], x: number, room: number, gap: number, color = INK) {
      let first = true;
      for (const token of tokens) {
        if (["space", "def", "checkbox"].includes(token.type)) continue;
        if (!first) skip(token.type === "heading" ? size * 1.2 : gap);
        first = false;
        await block(token, x, room, color);
      }
    }

    async function block(token: Token, x: number, room: number, color: string) {
      switch (token.type) {
        case "heading": {
          const { depth, tokens } = token as Tokens.Heading;
          const runs = inline(tokens).map((run) => ({ ...run, bold: true }));
          const big = size * [2, 1.5, 1.25, 1.1, 1, 1][depth - 1];
          const rows = await rowsOf(runs, room, big);
          await need(rows.length * big * ROW + size * ROW * 2); // stays with what follows
          const words = wordsOf(runs).replace(/\s+/g, " ").trim();
          if (words) {
            if (!bookmarks.length || (depth === 1 && title === name)) title = words;
            const before = bookmarks.at(-1)?.level ?? -1;
            bookmarks.push({ id: bookmarks.length + 1, title: words, level: Math.min(depth - 1, before + 1), page: count - 1 });
            if (!places.has(anchor(words))) places.set(anchor(words), count - 1);
          }
          return paragraph(runs, x, room, { size: big });
        }
        case "code": {
          const pad = size * 0.7;
          await need(size * ROW + pad * 2);
          const pane = { x, w: room, color: SHADE, from: y };
          panes.push(pane);
          y += pad;
          await paragraph([{ text: (token as Tokens.Code).text, code: true }], x + pad, room - pad * 2, { size: size * 0.95 });
          y = Math.min(y + pad, bottom);
          panes.pop();
          return void shade(pane);
        }
        case "blockquote": {
          await need(size * ROW);
          const pane = { x, w: 3, color: LINE, from: y };
          panes.push(pane);
          await blocks((token as Tokens.Blockquote).tokens, x + size * 1.4, room - size * 1.4, size * 0.7, SOFT);
          panes.pop();
          return void shade(pane);
        }
        case "list": {
          const { items, ordered, start, loose } = token as Tokens.List;
          const label = (i: number) => (ordered ? `${Number(start || 0) + i}.` : "•");
          await load([{ text: "" }]);
          const indent = Math.max(size * 1.7, measure([{ text: label(items.length - 1) }], size) + size * 0.9);
          for (const [i, item] of items.entries()) {
            if (i) skip(size * (loose ? 0.6 : 0.2));
            marks.push(async (_, base) => {
              const at = x + indent - size * 0.5;
              if (item.task) over += tick(at - size * 0.8, base - size * 0.72, size * 0.8, !!item.checked);
              else {
                const wide = measure([{ text: label(i) }], size);
                over += `${rgb(color).join(" ")} rg\n${await type.write(label(i), { ...styleOf({ text: "" }), color }, size, at - wide, height - base, (kind, ref) => nameFor(page, kind, ref))}`;
              }
            });
            await blocks(item.tokens, x + indent, room - indent, size * (loose ? 0.6 : 0.2), color);
            if (marks.length) await paragraph([{ text: "" }], x + indent, room - indent, { size }); // nothing in it
          }
          return;
        }
        case "table": return table(token as Tokens.Table, x, room, color);
        case "hr":
          await need(size);
          y += size * 0.5;
          over += box(x, y, room, 0.75, LINE);
          y += size * 0.5;
          return;
        case "html": {
          const words = plain((token as Tokens.HTML).text).split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
          images += token.raw.match(/<img\b/gi)?.length ?? 0;
          return words ? paragraph([{ text: words }], x, room, { size, color }) : undefined;
        }
        default: return paragraph(inline((token as Tokens.Paragraph).tokens ?? [token]), x, room, { size, color });
      }
    }

    async function table({ header, rows, align }: Tokens.Table, x: number, room: number, color: string) {
      const cells = [header.map(({ tokens }) => inline(tokens).map((run) => ({ ...run, bold: true }))), ...rows.map((row) => row.map(({ tokens }) => inline(tokens)))];
      let letters = size * 0.95;
      const pad = size * 0.5;
      const free = room - header.length * pad * 2;
      for (const row of cells) await load(row.flat());
      const widest = (parts: (runs: Run[]) => Run[][]) => header.map((_, c) => Math.max(size, ...cells.flatMap((row) => parts(row[c] ?? []).map((part) => measure(part, letters)))));
      const natural = widest((runs) => split(runs, /\n/));
      let least = widest((runs) => split(runs, /\s/));
      const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
      const small = Math.min(1, Math.max(0.65, free / sum(least)));
      letters *= small;
      const share = Math.min(1, free / sum(least = least.map((wide) => wide * small)));
      const spare = Math.max(0, free - sum(least));
      const wanted = natural.map((wide, c) => wide * small - least[c]);
      const widths = least.map((wide, c) => wide * share + wanted[c] * Math.min(1, spare / (sum(wanted) || 1)));
      const all = sum(widths) + header.length * pad * 2;
      const high = letters * ROW;

      const heads = await laid(cells[0]);
      async function laid(row: Run[][]) {
        const made: Row[][] = [];
        for (const [c, runs] of row.entries()) made.push(await rowsOf(runs, widths[c], letters));
        return { row, made, lines: Math.max(...made.map((one) => one.length)) };
      }
      async function write({ row, made, lines }: typeof heads, head: boolean) {
        const tall = lines * high + pad;
        const headTall = head ? 0 : heads.lines * high + pad;
        if (y + tall > bottom && tall + headTall <= bottom - top) {
          await next();
          if (!head) await write(heads, true);
        }
        if (head) under += box(x, y, all, tall, SHADE);
        y += pad / 2;
        for (let k = 0; k < lines; k++) {
          await need(high);
          if (!k) for (const mark of marks.splice(0)) await mark(x, y + FAMILIES[family].baseline * letters);
          let left = x;
          for (const [c, runs] of row.entries()) {
            if (made[c][k]) await writeRow(runs, made[c][k], left + pad, widths[c], { size: letters, color, align: align[c] ?? "left" });
            left += widths[c] + pad * 2;
          }
          y += high;
        }
        y += pad / 2;
        over += box(x, y, all, 0.75, LINE);
      }
      await need(heads.lines * high + high + pad * 2); // the head stays with the first row
      await write(heads, true);
      for (const row of cells.slice(1)) await write(await laid(row), false);
      y = Math.min(y + pad, bottom);
    }
  }
  close();
  await type.finish();

  doc.setTitle(title);
  const { blob, pages } = await savePdf(doc, signal);
  const goals = links.flatMap(({ to, ...link }): LinkItem[] => (!to.startsWith("#") ? [{ ...link, goal: { url: to } }] : places.has(to) ? [{ ...link, goal: { page: places.get(to)! } }] : []));
  const linked = goals.length || bookmarks.length ? await saveNavigation(new File([blob], `${name}.pdf`), { links: goals, bookmarks }, { signal }) : { blob };
  return { blob: linked.blob, pages, /** Some letters aren't in our fonts, so they were drawn as pictures. */ pictured, /** Pictures of a Markdown file that aren't in the PDF. */ images };

  /** A box for a task, ticked when it's done. */
  function tick(x: number, down: number, side: number, done: boolean) {
    const at = (a: number, b: number) => `${n(x + a * side)} ${n(height - down - b * side)}`;
    return `${rgb(SOFT).join(" ")} RG 0.8 w ${n(x)} ${n(height - down - side)} ${n(side)} ${n(side)} re S\n${done ? `${rgb(INK).join(" ")} RG 1.3 w ${at(0.2, 0.52)} m ${at(0.42, 0.75)} l ${at(0.82, 0.25)} l S\n` : ""}`;
  }
  function decode(href: string) {
    try {
      return decodeURIComponent(href).toLowerCase();
    } catch {
      return href.toLowerCase();
    }
  }
  /** Cuts runs at every match. */
  function split(runs: Run[], at: RegExp) {
    const parts: Run[][] = [[]];
    for (const run of runs) {
      run.text.split(at).forEach((text, i) => {
        if (i) parts.push([]);
        parts.at(-1)!.push({ ...run, text });
      });
    }
    return parts;
  }
}
