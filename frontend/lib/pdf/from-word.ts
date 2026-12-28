import { PDFDocument } from "@cantoo/pdf-lib";
import type { Bookmark } from "@/lib/bookmarks";
import type { LinkItem } from "@/lib/editor";
import { readPage, type Reading } from "@/lib/page-reader";
import { columnOf, leftOf, numberIn, openWord, PAGE, PAGES, topOf, type Section } from "@/lib/word";
import { savePdf, type WorkOptions } from "./document";
import { n, rgb } from "./edit";
import { openCutter } from "./from-html";
import { saveNavigation } from "./navigation";
import { openPainter } from "./paint";

const POINT = 0.75; // in one CSS pixel
const LINE = 12 / POINT; // for the line above the notes

/** A piece of the text on a page. `from` and `to` are heights in the reading. */
type Piece = { from: number; to: number; /** The rows of a table that stand above it again. */ head?: { top: number; bottom: number }; column: number };
type Slot = "default" | "first" | "even";
type Sheet = { section: number; slot: Slot; number: number; /** Where text may start and end, in pixels from the top. */ top: number; bottom: number; /** Where the next text goes. */ y: number; pieces: (Piece & { left: number; top: number })[]; notes: number[]; noted: number };
/** What went where: a part of a reading, on a page. */
type Zone = { from: number; to: number; page: number; left: number; top: number };

type Cell = { top: number; bottom: number; left: number; width: number; thick: number; color: string };
/** Where paragraphs and tables are, from the top down, and the cells with a line under them. */
function boxesIn(page: Document) {
  const top = page.documentElement.getBoundingClientRect().top;
  const blocks: { top: number; bottom: number }[] = [];
  const range = page.createRange();
  /** Pages start with letters, not with the space that wide rows have above them. */
  const lettersIn = (one: Element) => {
    const { borderTopStyle, backgroundColor } = getComputedStyle(one);
    range.selectNodeContents(one);
    const [first, ...others] = one.localName === "table" || borderTopStyle !== "none" || backgroundColor !== "rgba(0, 0, 0, 0)" ? [] : range.getClientRects();
    return first && Math.min(first.top, ...others.filter(({ top }) => top < first.bottom).map(({ top }) => top));
  };
  let part: Element | null = null; // a section, a note, a header or a footer
  for (const one of page.querySelectorAll(".p, table")) {
    const box = one.getBoundingClientRect();
    const last = part === (part = one.closest("[id^='word:']:not(.p)")) ? blocks.at(-1) : undefined;
    if (last && box.top - top < last.bottom + 0.1) last.bottom = Math.max(last.bottom, box.bottom - top);
    else blocks.push({ top: Math.max(box.top, lettersIn(one) ?? 0) - top, bottom: box.bottom - top });
  }
  const cells = [...page.querySelectorAll("td")].flatMap((one): Cell[] => {
    const { borderBottomWidth, borderBottomStyle, borderBottomColor } = getComputedStyle(one);
    const box = one.getBoundingClientRect();
    return borderBottomStyle === "none" || box.height < 20 ? [] : [{ top: box.top - top, bottom: box.bottom - top, left: box.left, width: box.width, thick: parseFloat(borderBottomWidth), color: borderBottomColor }];
  });
  return { blocks, cells };
}

/** Tabs have no width in HTML. Gives each the one that takes it to its stop. */
export function fitTabs(page: Document, usual: number) {
  for (const sign of page.querySelectorAll<HTMLElement>(".sign[data-side=right]")) sign.style.marginLeft = `${-sign.getBoundingClientRect().width}px`;
  const dots = new Map<string, number>();
  const all = [...page.querySelectorAll<HTMLElement>(".p")].flatMap((one) => {
    const marks = [...one.querySelectorAll<HTMLElement>(".tab, br")].filter((mark) => mark.closest(".p") === one);
    const tabs = marks.filter(({ localName }) => localName !== "br");
    if (!tabs.length) return [];
    const range = page.createRange();
    const after = tabs.map((tab) => {
      range.setStartAfter(tab);
      const next = marks[marks.indexOf(tab) + 1];
      if (next) range.setEndBefore(next);
      else range.setEndAfter(one.lastChild!);
      return range.getBoundingClientRect().width;
    });
    const look = getComputedStyle(one);
    const left = parseFloat(one.dataset.left!) / POINT;
    const stops = one.dataset.tabs!.split(",").filter(Boolean).map((stop) => stop.split(" ")).map(([at, kind, leader]) => ({ at: parseFloat(at) / POINT, kind, leader }));
    return [{ one, tabs, after, left, stops, usual: parseFloat(one.dataset.usual!) / POINT || usual, width: one.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight), inset: parseFloat(look.borderLeftWidth) + parseFloat(look.paddingLeft) }];
  });
  // All first tabs, then all second ones: measuring and changing in turn would lay out the page for each.
  for (let i = 0; all.some(({ tabs }) => tabs[i]); i++) {
    const wide = all.map(({ one, tabs, after, left, stops, usual, width, inset }) => {
      const tab = tabs[i];
      if (!tab) return undefined;
      const x = tab.getBoundingClientRect().left - one.getBoundingClientRect().left - inset + left;
      const end = left + width;
      const { to, leader } = tab.dataset;
      const next = to
        ? { at: { left: 0, center: end / 2, right: end }[to] ?? end, kind: to, leader }
        : [...stops, ...(left > 0 ? [{ at: left, kind: "left", leader: "none" }] : [])].filter(({ at }) => at > x + 0.5).sort((a, b) => a.at - b.at)[0];
      const at = Math.min(next?.at ?? (Math.floor((x + 0.5) / usual) + 1) * usual, Math.max(end, x));
      const share = { right: 1, end: 1, decimal: 1, center: 0.5 }[next?.kind ?? ""] ?? 0;
      return { tab, leader: next?.leader, width: Math.max(0, at - x - after[i] * share - (share ? 0.1 : 0)) };
    });
    for (const one of wide) {
      if (!one) continue;
      const { tab, leader, width } = one;
      tab.style.width = `${width}px`;
      const sign = { dot: ".", hyphen: "-", underscore: "_", middleDot: "·" }[leader ?? ""];
      if (!sign) continue;
      const key = sign + tab.parentElement!.className;
      if (!dots.has(key)) {
        const probe = tab.parentElement!.appendChild(Object.assign(page.createElement("span"), { textContent: sign.repeat(50) }));
        dots.set(key, probe.getBoundingClientRect().width / 50);
        probe.remove();
      }
      tab.textContent = sign.repeat(Math.max(0, Math.floor((width - 2) / dots.get(key)!)));
    }
  }
}

const hexOf = (color: string) => `#${(color.match(/\d+/g) ?? ["0", "0", "0"]).slice(0, 3).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;

/** Makes a PDF from a Word file (DOCX). The browser lays out the text, and this puts it on pages. */
export async function wordToPdf(file: File, name: string, work: WorkOptions = {}) {
  const { signal, onProgress } = work;
  const pause = async () => {
    await new Promise((resolve) => setTimeout(resolve)); // lets the page show the progress, and lets someone cancel
    signal?.throwIfAborted();
  };
  onProgress?.({ label: "Reading the file" });
  await pause();
  const word = await openWord(file);
  onProgress?.({ label: "Laying out the pages" });
  await pause();

  const { sections } = word;
  const [widest, tallest] = [Math.max(...sections.map(({ width }) => width)) / POINT, Math.max(...sections.map(({ height }) => height)) / POINT];
  let boxes: ReturnType<typeof boxesIn> | undefined;
  const read = (html: string) => readPage(`<!doctype html><html data-from="word"><head><style>${word.css}</style></head><body>${html}</body></html>`, Math.ceil(widest), Math.ceil(tallest), signal, (page) => {
    fitTabs(page, word.usualTab / POINT);
    boxes ??= boxesIn(page);
  });
  const wrap = ({ left, right }: Section, wide: number, html: string, top = 0) => `<div style="display:flow-root;box-sizing:border-box;width:${n(wide)}pt;padding:${n(top)}pt ${n(right)}pt 0 ${n(left)}pt">${html}</div>`;
  const column = (section: Section, html: string) => wrap(section, section.left + section.right + columnOf(section), html);

  // The text, and below it everything whose height has to be known before the pages are cut.
  const more = [
    ...word.notes.map(({ section, html }, i) => [`note:${i}`, column(sections[section], html)]),
    ...sections.flatMap((section, i) => (["headers", "footers"] as const).flatMap((kind) => Object.entries(section[kind]).map(([slot, html]) => [`${kind}:${i}:${slot}`, `<div style="position:relative">${wrap(section, section.width, html.replaceAll(PAGE, "1").replaceAll(PAGES, "1"))}</div>`]))),
  ];
  const order = [...sections.map((section, i) => [`section:${i}`, column(section, section.html)]), ["end", ""], ...more, ["stop", ""]];
  const reading = await read(order.map(([id, html]) => `<div id="word:${id}">${html}</div>`).join(""));
  const at = (id: string) => reading.places.get(`word:${id}`) ?? 0;
  const next = new Map(order.map(([id], i) => [id, order[i + 1]?.[0]]));
  const highOf = (id: string) => (next.has(id) ? at(next.get(id)!) - at(id) : 0);

  // Pages
  const cutter = openCutter(reading);
  const { blocks, cells } = boxes!;
  /** Where the next text or table starts: a new page doesn't start with the space above it. */
  let block = 0;
  const startAt = (y: number) => {
    while (block > 0 && !(blocks[block]?.top <= y)) block--;
    while (blocks[block]?.bottom <= y + 0.5) block++;
    return Math.max(y, blocks[block]?.top ?? y);
  };
  const refs = word.notes.map((_, i) => at(`ref:${i}`) + 8); // in the row, not at its edge
  const columnBreaks = [...reading.places].filter(([id]) => id.startsWith("word:column:")).map(([, y]) => y);
  const sheets: Sheet[] = [];
  const startSheet = (index: number, starts: boolean) => {
    const section = sections[index];
    const before = sheets.at(-1);
    const number = starts && section.firstNumber !== undefined ? section.firstNumber : (before?.number ?? 0) + 1;
    const slot: Slot = starts && section.titled ? "first" : word.evenOdd && number % 2 === 0 ? "even" : "default";
    const [head, foot] = [highOf(`headers:${index}:${slot}`), highOf(`footers:${index}:${slot}`)];
    const top = Math.max(section.top / POINT, head ? section.header / POINT + head : 0);
    const bottom = (section.height - section.bottom) / POINT;
    const sheet: Sheet = { section: index, slot, number, top, bottom: Math.max(top + 50, Math.min(bottom, foot ? (section.height - section.footer) / POINT - foot : bottom)), y: top, pieces: [], notes: [], noted: 0 };
    sheets.push(sheet);
    return sheet;
  };

  for (const [index, section] of sections.entries()) {
    const [start, end] = [at(`section:${index}`), at(sections[index + 1] ? `section:${index + 1}` : "end")];
    const last = sheets.at(-1);
    let sheet: Sheet;
    if (last && section.starts === "continuous" && sections[last.section].width === section.width && sections[last.section].height === section.height) sheet = last;
    else {
      sheet = startSheet(index, true);
      if ((section.starts === "evenPage" && sheet.number % 2) || (section.starts === "oddPage" && sheet.number % 2 === 0 && last)) sheet = startSheet(index, false);
    }
    const wide = columnOf(section) + section.gap;
    let from = section.columns > 1 ? Math.min(end, startAt(start)) : start; // all columns start at the same height
    while (from < end - 0.5) {
      const room = sheet.bottom - sheet.top;
      const fresh = sheet.y < sheet.top + 0.5;
      /** Fills the columns of a page with text, each up to `limit` high. */
      const fill = (limit: number) => {
        const pieces: Piece[] = [];
        let to = from;
        for (let one = 0; one < section.columns && to < end - 0.5; one++) {
          const head = cutter.headAt(to, room);
          const more = head ? head.bottom - head.top : 0;
          if (one > 0) to = Math.min(end, startAt(to));
          let stop = Math.min(end, cutter.end(to, limit - more, end, room, fresh));
          stop = columnBreaks.find((y) => y > to + 0.5 && y < stop) ?? stop;
          if (stop <= to) break;
          pieces.push({ from: to, to: stop, head, column: one });
          to = stop;
          if (cutter.isBreak(to)) break;
        }
        return { pieces, to };
      };
      const free = sheet.bottom - sheet.y - sheet.noted;
      const notesIn = (to: number) => refs.flatMap((y, i) => (y >= from && y < to && !sheet.notes.includes(i) ? [i] : []));
      const highOfNotes = (notes: number[]) => notes.reduce((sum, i) => sum + highOf(`note:${i}`), notes.length && !sheet.notes.length ? LINE : 0);
      let kept = 0; // for the notes of this text
      let made = fill(free);
      for (let tries = 0; tries < 8; tries++) {
        const need = Math.min(highOfNotes(notesIn(made.to)), free * 0.8); // shortcut: notes that fill more than a page's end run over its edge, split them when someone has such a file
        if (need <= kept + 0.5) break;
        kept = need;
        made = fill(free - kept);
      }
      // Columns that end on this page get the same height.
      if (section.columns > 1 && made.to >= end - 0.5 && sections[index + 1]?.starts === "continuous") {
        let [low, high] = [0, free - kept];
        for (let i = 0; i < 14; i++) {
          const middle = (low + high) / 2;
          if (fill(middle).to >= end - 0.5) high = middle;
          else low = middle;
        }
        made = fill(high);
      }
      if (made.to > from) {
        sheet.pieces.push(...made.pieces.map((piece) => ({ ...piece, left: piece.column * wide, top: sheet.y })));
        const notes = notesIn(made.to);
        sheet.noted += highOfNotes(notes);
        sheet.notes.push(...notes);
        sheet.y += Math.max(...made.pieces.map(({ from, to, head }) => Math.min(end, startAt(to)) - from + (head ? head.bottom - head.top : 0))); // with the space under it
        from = made.to;
        if (from < end - 0.5 && startAt(from) >= from && !(blocks[block]?.top < end - 0.5)) from = end; // only the space after the last text is left
      }
      if (from < end - 0.5) {
        sheet = startSheet(index, false);
        from = Math.min(end, startAt(from));
      }
    }
  }

  // Headers, footers and what has its own place on a page: behind the text, and in front of it.
  const zones: Zone[] = sheets.flatMap(({ pieces, notes, noted, bottom, section }, page) => {
    let y = bottom - noted + LINE;
    return [
      ...pieces.map(({ from, to, left, top, head }) => ({ from, to, page, left, top: top + (head ? head.bottom - head.top : 0) })),
      ...notes.map((i) => {
        const zone = { from: at(`note:${i}`), to: at(`note:${i}`) + highOf(`note:${i}`), page, left: 0, top: y };
        y += zone.to - zone.from;
        return zone;
      }),
    ].map((zone) => ({ ...zone, section }));
  });
  const zoneAt = (list: Zone[], y: number) => list.find(({ from, to }) => y >= from - 0.5 && y < to);
  const over = sheets.map(() => ({ behind: "", front: "" }));
  for (const { by, behind, w, h, x, y, html } of word.loose) {
    const place = (reading.places.get(by) ?? 0) + 8;
    const zone = zoneAt(zones, place);
    if (!zone) continue;
    const section = sections[sheets[zone.page].section];
    const text = (zone.top + place - 8 - zone.from) * POINT;
    over[zone.page][behind ? "behind" : "front"] += `<div style="position:absolute;left:${n(leftOf(x, w, section, { left: section.left + zone.left, width: columnOf(section) }))}pt;top:${n(topOf(y, h, section, text))}pt;width:${n(w)}pt;height:${n(h)}pt;line-height:0">${html}</div>`;
  }
  const layers = sheets.flatMap(({ section: index, slot, number }, page) => {
    const section = sections[index];
    const { width, height, headers, footers, header, footer, numbers, frame } = section;
    const numbered = (html: string) => html.replaceAll(PAGE, numberIn(numbers, number)).replaceAll(PAGES, String(sheets.length));
    const [top, bottom] = [headers[slot], footers[slot]];
    const lay = (html: string) => `<div style="height:0">${html}</div>`;
    const behind = [
      top && lay(wrap(section, width, numbered(top), header)),
      bottom && lay(wrap(section, width, numbered(bottom), height - footer - highOf(`footers:${index}:${slot}`) * POINT)),
      over[page].behind,
      frame && `<div style="${frame}"></div>`,
    ].filter(Boolean).join("");
    return ([["behind", behind], ["front", over[page].front]] as const).flatMap(([kind, html]) => (html ? [{ id: `word:${kind}:${page}`, page, html: `<div id="word:${kind}:${page}" style="position:relative;overflow:hidden;width:${n(width)}pt;height:${n(height)}pt">${html}</div>` }] : []));
  });
  await pause();
  const around: Reading | undefined = layers.length ? await read(layers.map(({ html }) => html).join("")) : undefined;
  const zonesAround = layers.map(({ id, page }): Zone => ({ from: around!.places.get(id)!, to: around!.places.get(id)! + sections[sheets[page].section].height / POINT, page, left: 0, top: 0 }));
  const layerOf = new Map(layers.map(({ id }, i) => [id, zonesAround[i]]));

  const doc = await PDFDocument.create();
  const painter = await openPainter(doc);
  for (const [i, { section: index, pieces, notes, noted, bottom }] of sheets.entries()) {
    onProgress?.({ step: i, steps: sheets.length, label: `Writing page ${i + 1} of ${sheets.length}` });
    await pause();
    const { width, height, left } = sections[index];
    const page = doc.addPage([width, height]);
    let commands = word.background ? `${rgb(word.background).join(" ")} rg 0 0 ${n(width)} ${n(height)} re f\n` : "";
    const layer = async (kind: string) => {
      const zone = layerOf.get(`word:${kind}:${i}`);
      if (zone) commands += await painter.part(page, around!.marks, { from: zone.from, to: zone.to, left: 0, top: 0, scale: POINT });
    };
    await layer("behind");
    for (const { head, top, left: across } of pieces) if (head) commands += await painter.part(page, reading.marks, { from: head.top, to: head.bottom, left: across, top: top * POINT, scale: POINT });
    for (const { from, to, left: across, top } of zones.filter((zone) => zone.page === i)) commands += await painter.part(page, reading.marks, { from, to, left: across, top: top * POINT, scale: POINT });
    // Where a row of a table goes on on another page, its cells get a line at the end and at the start.
    for (const { from, to, left: across, top, head } of pieces) {
      const start = top + (head ? head.bottom - head.top : 0);
      for (const at of [from, to]) {
        for (const cell of cells) {
          if (cell.top > at - 2 || cell.bottom < at + 2) continue;
          commands += `${rgb(hexOf(cell.color)).join(" ")} rg ${n(across + cell.left * POINT)} ${n(height - (start + at - from) * POINT - (cell.thick * POINT) / 2)} ${n(cell.width * POINT)} ${n(cell.thick * POINT)} re f\n`;
        }
      }
    }
    if (notes.length) commands += `0 g ${n(left)} ${n(height - (bottom - noted) * POINT - 7)} 144 0.5 re f\n`;
    await layer("front");
    painter.put(page, commands);
  }
  await painter.finish();
  doc.setTitle(word.title || name);
  const { blob, pages } = await savePdf(doc, signal);

  const linksIn = (one: Reading, list: Zone[]) =>
    one.links.flatMap(({ x, y, w, h, to }) => {
      const zone = zoneAt(list, y + h / 2);
      const target = to.startsWith("#") ? reading.places.get(to.slice(1)) : undefined;
      const goal = target === undefined ? undefined : zoneAt(zones, target + 8);
      if (!zone || (to.startsWith("#") && !goal)) return [];
      return [{ kind: "link" as const, sheet: zone.page + 1, turn: 0 as const, x: zone.left + x * POINT, y: (zone.top + y - zone.from) * POINT, w: w * POINT, h: h * POINT, goal: goal ? { page: goal.page } : { url: to } }];
    });
  const links = [...linksIn(reading, zones), ...(around ? linksIn(around, zonesAround) : [])].map((link, i): LinkItem => ({ id: i + 1, ...link }));
  let level = -1;
  const bookmarks = reading.headings.flatMap(({ y, title, level: deep }, i): Bookmark[] => {
    const zone = zoneAt(zones, y + 8);
    return zone ? [{ id: i + 1, title, level: (level = Math.min(deep, level + 1)), page: zone.page }] : [];
  });
  const linked = links.length || bookmarks.length ? await saveNavigation(new File([blob], `${name}.pdf`), { links, bookmarks }, { signal }) : { blob };
  return { blob: linked.blob, pages, pictured: painter.pictured, fonts: word.fonts, missing: word.missing, changed: word.changed };
}
