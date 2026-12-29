import { around, type Box } from "./editor";
import { clusters, FOOT, isLarge, MOST, NUMBER, showBoxes, type Flow, type Part } from "./flow";
import type { PageText } from "./pdf/read-page";
import { ABOVE, HIGH } from "./type";

/** What stands side by side on a page, such as a row of a text or a whole table. It only moves together. */
export type Band = { y: number; h: number; shows: number[]; parts: number[]; pictures: number[]; text: string; /** The height of its letters. */ size: number; /** Where its words start and end. */ left: number; right: number; /** Only a short line, such as the one over footnotes. */ rule?: boolean; /** Texts stand beside each other. */ columns?: boolean };
type Drawing = { n: number; box: Box; picture?: number; straight?: boolean };
/** A page before it's compared with others: every row and drawing by itself, and the texts of several rows. */
export type Bands = { size: [number, number]; rows: Band[]; drawings: Drawing[]; texts: Box[]; gaps: number[]; /** Its background. */ back: number[]; /** From the bottom of a row to the top of the next one, and of the next paragraph. */ row?: number; paragraph?: number; /** It can't be divided, such as a scan. */ whole: boolean };
/** What's between the header and the footer of a page, and can go on over several pages. */
export type Body = {
  size: [number, number];
  bands: Band[];
  /** Which band each command that writes text, each part and each picture is in. Those of a header or a footer are in none. */
  shows: ReadonlyMap<number, number>;
  parts: ReadonlyMap<number, number>;
  pictures: ReadonlyMap<number, number>;
  /** What an added page gets too: the background, and what's the same on the pages around it, but no page numbers. */
  common: { shows: ReadonlySet<number>; parts: ReadonlySet<number> };
  /** Where text starts and ends on it, and on a page that's added after it. */
  own: [top: number, end: number];
  usual: [top: number, end: number];
  /** Where the footer begins. */
  foot: number;
  /** It goes on where the page before it ends: how far under the last thing there its first one would stand. */
  after?: number;
  whole: boolean;
  /** How far each command that writes text moves the next. */
  gaps: number[];
};
/** What's known of the pages so far. Those that can't be read have none. */
export type Bodies = ReadonlyMap<number, Body | undefined>;

const bottomOf = ({ y, h }: { y: number; h: number }) => y + h;
const lowest = (bands: Band[]) => Math.max(0, ...bands.map(bottomOf));
const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1];
const aside = (a: Box, b: Box) => Math.min(bottomOf(a), bottomOf(b)) - Math.max(a.y, b.y) > Math.min(a.h, b.h) * 0.35;

const none = { shows: [], parts: [], pictures: [], text: "", size: 0, left: Infinity, right: -Infinity };
/** Finds what stands on a page. */
export function bandsOf({ lines, cells, shows, gaps, hidden, pictured }: PageText, parts: Part[], size: [number, number]): Bands {
  const texts: string[] = [];
  const turned = new Set<number>();
  for (const { piece, text, turned: aslant } of cells) {
    const show = piece === undefined ? undefined : shows[piece];
    if (show === undefined) continue;
    texts[show] = (texts[show] ?? "") + text;
    if (aslant) turned.add(show);
  }
  const heights = new Map(lines.flatMap(({ shows, look }) => shows.map((show) => [show, look.size])));
  const long = lines.filter(({ rows }) => rows.length > 1);
  const steps = long.map(({ leading, look }) => (leading - HIGH) * look.size);
  const between = long.slice(1).flatMap((line, i) => {
    const gap = line.y - long[i].rows.reduce((sum, { step }) => sum + step, long[i].y) - line.look.size * HIGH;
    return Math.abs(line.x - long[i].x) < line.look.size * 3 && gap > -line.look.size * 0.3 && gap < line.look.size * 3 ? [gap] : [];
  });
  return {
    size, gaps, row: median(steps), paragraph: median(between),
    rows: showBoxes({ cells, shows, gaps }).flatMap((box, show) => (box && !turned.has(show) ? [{ ...none, y: box.y, h: box.h, shows: [show], text: texts[show] ?? "", size: heights.get(show) ?? 0, ...(texts[show]?.trim() ? { left: box.x, right: box.x + box.w } : {}) }] : [])),
    drawings: parts.length > MOST ? [] : parts.flatMap(({ kind, box, picture, straight }, n) => (kind === "clip" || isLarge(box, size) || bottomOf(box) < 0 || box.y > size[1] ? [] : [{ n, box, picture, straight }])),
    texts: long.map(({ x, y, width, rows, look }) => ({ x, y: y - look.size * ABOVE, w: width, h: rows.reduce((sum, { step }) => sum + step, look.size * HIGH) })),
    back: parts.flatMap(({ kind, box }, n) => (kind !== "clip" && isLarge(box, size) ? [n] : [])),
    whole: parts.length > MOST || pictured > 0.6 || hidden.some(Boolean) || !lines.length,
  };
}

/** Finds watermarks: they're at the same place on all these pages, and words stand on at least one of them. Lines are more likely part of a table. */
function watermarksOf({ rows, drawings }: Bands, others: Bands[]) {
  const same = drawings.filter(({ box, straight }) => !straight && others.length && others.every((page) => page.drawings.some((one) => !one.straight && alike([one.box.x, one.box.y], [box.x, box.y]) && alike([one.box.w, one.box.h], [box.w, box.h]))));
  const all = around(same.map(({ box }) => box));
  return [rows, ...others.map((page) => page.rows)].some((rows) => rows.some(({ text, y, h, left, right }) => text.trim() && y > all.y && y + h < bottomOf(all) && left < all.x + all.w && right > all.x)) ? same.map(({ n }) => n) : [];
}

/** Puts together what stands side by side on a page. */
function banded({ rows, drawings, texts, size }: Bands, marks: number[]) {
  const groups = clusters(drawings.filter(({ n }) => !marks.includes(n)));
  // Two texts beside each other, such as columns or addresses, stay together. So does a text beside a picture.
  const beside = (columns: boolean, others: (one: Box, i: number) => Box[]) => texts.flatMap((one, i) => others(one, i).filter((other) => aside(one, other)).map((other): Band => { const { y, h } = around([one, other]); return { ...none, y, h, columns }; }));
  const things: Band[] = [
    ...rows,
    ...groups.map(({ box, members }) => ({ ...none, y: box.y, h: box.h, parts: members.map(({ n }) => n), pictures: members.flatMap(({ picture }) => picture ?? []), rule: box.h < 3 && box.w < size[0] * 0.5 })),
    ...beside(true, (_, i) => texts.slice(i + 1)),
    ...beside(false, (one) => groups.map(({ box }) => box).filter(({ x, w, h }) => h > 20 && (x > one.x + one.w - 5 || x + w < one.x + 5))),
  ];
  const bands: Band[] = [];
  for (const one of things.sort((a, b) => a.y - b.y)) {
    const last = bands.at(-1);
    // A thin line goes with what it's right under.
    if (last && Math.min(bottomOf(last), bottomOf(one)) - one.y > (one.h < 3 ? -4 : Math.min(last.h, one.h) * 0.35)) {
      last.h = Math.max(last.h, bottomOf(one) - last.y);
      for (const key of ["shows", "parts", "pictures"] as const) last[key].push(...one[key]);
      last.text += one.text;
      last.columns ||= one.columns;
      [last.size, last.left, last.right, last.rule] = [Math.max(last.size, one.size), Math.min(last.left, one.left), Math.max(last.right, one.right), false];
    } else bands.push({ ...one, shows: [...one.shows], parts: [...one.parts], pictures: [...one.pictures] });
  }
  return bands.filter(({ shows, parts, text }) => parts.length || (shows.length && text.trim()));
}

const plain = (text: string) => text.replace(/\p{Nd}+/gu, "0").replace(/\s+/g, "");
const near = (a: number, b: number) => Math.abs(a - b) < 2;
const isSame = (a: Band, b: Band) => near(a.y, b.y) && near(a.h, b.h) && plain(a.text) === plain(b.text) && !!a.parts.length === !!b.parts.length;

/** Cuts off the header and the footer: what's the same on another page, page numbers, and what stands apart at the edge of the page. */
function cut({ bands, size }: { bands: Band[]; size: [number, number] }, others: { bands: Band[] }[]): { inner: Band[]; from: number; to: number; repeats: (band: Band) => boolean } {
  const height = size[1];
  const repeats = (band: Band) => others.some((page) => page.bands.some((one) => isSame(band, one)));
  const gap = (n: number) => bands[n].y - bottomOf(bands[n - 1]);
  let [from, to] = [0, bands.length];
  while (from < to && (repeats(bands[from]) || (NUMBER.test(bands[from].text) && bottomOf(bands[from]) < height * (1 - FOOT)) || (from + 1 < to && bottomOf(bands[from]) < height * 0.045 && gap(from + 1) > bands[from].h * 1.2))) from++;
  for (let n = to - 1; n > from; n--) {
    // Several rows can stand below each other here.
    const { y, h, text, size } = bands[n];
    if (repeats(bands[n]) || (NUMBER.test(text) && y > height * (FOOT - 0.1) && gap(n) > size) || (h < 3 && y > height * (FOOT - 0.03) && gap(n) > 10) || (y > height * FOOT && gap(n) > Math.max(size, 6) * 1.6)) to = n;
    else if (y < height * FOOT) break;
  }
  // Then it's a copy of the other page, such as a second receipt.
  if (others.length && ((from && bottomOf(bands[from - 1]) > height * 0.4) || bands[to]?.y < height * 0.6)) return cut({ bands, size }, []);
  // Footnotes stay on their page. They're smaller than the rest, and a short line stands over them.
  const usual = median(bands.slice(from, to).filter(({ size }) => size).map(({ size }) => size));
  const notes = bands.findIndex(({ rule, y }, n) => rule && n > from && n < to - 1 && y > height * 0.4 && bands.slice(n + 1, to).every(({ size }) => size && size < usual * 0.95));
  if (notes > 0) to = notes;
  return { from, to, inner: bands.slice(from, to), repeats };
}

/** Finds the body of the middle one of these pages, which come after each other. Those that aren't there are missing. */
export function bodyOf(pages: (Bands | undefined)[]): Body {
  const at = pages.length >> 1;
  const [, height] = pages[at]!.size;
  const same = pages.filter((one) => !!one).filter(({ size }) => alike(size, pages[at]!.size));
  const peers = same.map((one) => {
    const marks = watermarksOf(one, same.filter((other) => other !== one));
    const bands = banded(one, marks);
    // What's at the end of a column belongs at the top of the next one, not on the next page.
    return { ...one, marks, bands, whole: one.whole || bands.reduce((sum, { columns, h }) => sum + (columns ? h : 0), 0) > height * 0.35 };
  });
  const page = peers[same.indexOf(pages[at]!)];
  const previous = same.indexOf(pages[at - 1]!);
  const all = peers.map((one) => cut(one, peers.filter((other) => other !== one)));
  const { from, to, inner, repeats } = all[peers.indexOf(page)];

  // Two pages that start or end at the same height tell where text does. If there are none, the margin beside it goes for all sides.
  const margin = Math.min(height * 0.12, Math.max(36, ...[Math.min(...inner.map(({ left }) => left))].filter(Number.isFinite)));
  const tops = all.flatMap(({ inner }) => inner[0]?.y ?? []).sort((a, b) => a - b);
  const top = tops.find((y, i) => near(y, tops[i + 1])) ?? Math.max(margin, Math.min(height * 0.2, tops[0] ?? 0));
  const ends = all.flatMap(({ inner }) => (inner.length ? [lowest(inner)] : [])).sort((a, b) => b - a);
  const end = ends.length > 1 && ends[0] > height * 0.7 && ends[0] - ends[1] < 40 ? ends[0] : Math.max(ends[0] ?? 0, height - margin);
  const foot = page.bands[to]?.y ?? Infinity;
  const size = median(inner.filter(({ size }) => size).map(({ size }) => size)) ?? 10;
  const own: Body["own"] = [inner[0]?.y ?? top, Math.max(lowest(inner), Math.min(end, foot - size * 0.5))];

  const [shows, parts, pictures] = (["shows", "parts", "pictures"] as const).map((key) => new Map(inner.flatMap((band, n) => band[key].map((one) => [one, n] as const))));
  const common = [...page.bands.slice(0, from), ...page.bands.slice(to)].filter((band) => repeats(band) && !/\p{Nd}/u.test(band.text));
  return {
    size: page.size, bands: inner, shows, parts, pictures, own, foot, whole: page.whole, gaps: page.gaps,
    common: { shows: new Set(common.flatMap(({ shows }) => shows)), parts: new Set([...page.back, ...page.marks, ...common.flatMap(({ parts }) => parts)]) },
    usual: [top, Math.max(top + size * 3, end)],
    after: previous < 0 ? undefined : goesOn({ ...peers[previous], inner: all[previous].inner }, { ...page, inner }, end, size),
  };
}
export const alike = (a: [number, number], b: [number, number]) => near(a[0], b[0]) && near(a[1], b[1]);

/** A page goes on where the one before it ends when that one was full. If it wasn't, something new starts here. */
function goesOn(before: Bands & { inner: Band[] }, page: Bands & { inner: Band[] }, end: number, size: number) {
  const [last, first] = [before.inner.at(-1), page.inner[0]];
  if (!last || !first || before.whole || page.whole || page.inner.some(({ h }) => h > (end - first.y) * 0.6)) return;
  const row = page.row ?? before.row ?? size * 0.2;
  const wide = Math.max(...page.inner.map(({ right }) => right)) - Math.min(...page.inner.map(({ left }) => left));
  const sentence = near(last.size, first.size) && last.size > 0 && last.right - last.left > wide * 0.88 && !/[.!?:;।॥”"’')\]]\s*$/.test(last.text);
  const gap = sentence ? row : (page.paragraph ?? before.paragraph ?? row + size * 0.6);
  const free = end - lowest(before.inner);
  const start = bottomOf(page.inner[Math.min(2, page.inner.length - 1)]) - first.y; // a heading and two rows
  return free < start + gap && !(first.size > size * 1.5 && free > size * 1.5) ? gap : undefined;
}

const flows = new WeakMap<Body, Flow[]>();
/** What moves when everything from one band on goes somewhere else. */
export function from(body: Body, at: number): Flow {
  const known = flows.get(body) ?? flows.set(body, []).get(body)!;
  const { bands, foot } = body;
  const all = <K extends "shows" | "parts" | "pictures">(key: K) => new Set(bands.slice(at).flatMap((band) => band[key]));
  return (known[at] ??= { high: 0, edge: 0, cut: bands[at].y - 1, left: -Infinity, right: Infinity, across: Infinity, until: foot, shows: all("shows"), parts: all("parts"), pictures: all("pictures"), tall: new Set(), room: Infinity });
}
