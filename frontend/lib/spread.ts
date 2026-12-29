import { alike, from, type Bodies, type Body } from "./body";
import { fromLine, isOwn, GAP, movedOn, picturesIn, seenBox, type Draft, type Item, type Line, type Over, type PictureChange, type Sheet, type TextItem } from "./editor";
import { downAt, downBy, lastOf, starts, type Flow, type Push } from "./flow";
import type { Cell, PageText } from "./pdf/read-page";
import { ABOVE, fitted, HIGH, layOut } from "./type";

type Growing = TextItem & { line: Line; flow: Flow };
/** `short` is when there's less room below than the paragraph `item` needs. */
type Pushing = Push & { item?: TextItem; short?: boolean };
/** Where the things of one page are now. */
type Spread = {
  /** What moves, from the top. What goes on to the next page moves there as if the pages stood below each other. */
  pushes: Pushing[];
  /** Only when the page can be divided, and something on it moves. */
  over?: Over;
  body?: Body;
  /** How far each band of the body moves, and how many pages further on it is. */
  downs: number[];
  ks: number[];
  /** The last of the pages with something of this one, counted from it. */
  far: number;
  /** Likewise, for its own text alone. */
  own: number;
};
export type Spreads = {
  on: ReadonlyMap<number, Spread>;
  /** All pages, with those that had to be added. */
  sheets: Sheet[];
  /** Paragraphs, where they are now. */
  placed: ReadonlyMap<number, TextItem>;
  /** The page that has to be read before it's certain. */
  waits?: number;
};
type Pages = Pick<Draft, "items" | "sheets" | "removed" | "pictures">;

/** What a page shows of one that goes on over several. */
export type Share = {
  body: Body;
  /** How many pages further on each band of the body is, and this page. */
  ks: number[];
  k: number;
  /** From the top of one page to the top of the next. */
  pitch: number;
  /** For a page that was added: also the background, and what's the same on every page. */
  dressed?: boolean;
};
/** What's done to a page's own contents. */
export type Changes = { removed?: Draft["removed"][number]; pictures?: PictureChange[]; pushes?: Push[]; share?: Share };
/** What a page shows of itself, or of one before it that goes on there. */
export type Layer = { sheet: number; page: number; changes: Changes };

const canGrow = (item: Item): item is Growing => item.kind === "text" && !!item.line && !!item.flow;
const pitchOf = ({ size }: Sheet) => size[1] + GAP;
/** The name of a page that was added after another. What someone puts on it stays there, so it must always be the same. */
const addedId = (id: number, k: number) => id + k / 1e6;
const addedAt = (id: number) => Math.round((id % 1) * 1e6);
const same = (a?: Over, b?: Over) => a === b || JSON.stringify(a) === JSON.stringify(b);

const insides = new WeakMap<Flow, Flow>();
/** What moves under a paragraph, without the header and the footer of its page. */
function inside(flow: Flow, body: Body) {
  if (!insides.has(flow)) insides.set(flow, { ...flow, shows: new Set([...flow.shows].filter((n) => body.shows.has(n))), parts: new Set([...flow.parts].filter((n) => body.parts.has(n))), until: Math.min(flow.until, body.foot) });
  return insides.get(flow)!;
}
const moreOf = (item: Growing) => layOut(item, item.flow.edge).h - item.flow.high;

/**
 * Finds out where everything is when paragraphs get longer: further down, and on the next page when there's no room left. That page then moves down as well.
 * `was` is how it was before a change, because that's where the items still are.
 */
export function spread({ items, sheets, removed, pictures }: Pages, bodies: Bodies, was?: Spreads): Spreads {
  const placed = new Map<number, TextItem>();
  const growing = new Map<number, Growing[]>();
  const extra = new Map<number, number>(); // pages that were added, and have something on them
  const later = new Map<number, number>();
  const stays = (item: Item) => item.later && later.set(item.sheet, Math.max(later.get(item.sheet) ?? 0, item.later));
  for (const item of items) {
    const after = Math.floor(item.sheet);
    if (after !== item.sheet) extra.set(after, Math.max(extra.get(after) ?? 0, addedAt(item.sheet)));
    if (!canGrow(item)) {
      stays(item);
      continue;
    }
    let now = item;
    if (was) {
      // One that was moved away doesn't push anything, until it's back.
      const { line, x, y } = item;
      const home = fromLine(line, item);
      const down = item.away ? downBy(was.on.get(item.sheet)?.pushes ?? [], "shows", line.shows[0]) : (item.went?.[0] ?? 0);
      const away = Math.max(Math.abs(x - home.x), Math.abs(y - home.y - down)) > line.look.size;
      if (away !== !!item.away) placed.set(item.id, (now = away ? { ...item, away, over: undefined, went: undefined } : { ...item, away: undefined, went: [down], later: undefined }));
    }
    if (now.away) stays(now);
    else growing.set(item.sheet, [...(growing.get(item.sheet) ?? []), now]);
  }
  const on = new Map<number, Spread>();
  let waits: number | undefined;

  const bodyAt = (i: number) => (sheets[i].page === null ? undefined : bodies.get(sheets[i].page!));
  /** Only one column can be divided, no table where a cell got longer, and nothing that has more below the paragraph, such as a drawing beside it. */
  const divides = (i: number) => {
    const body = bodyAt(i);
    const isLast = ({ line, flow }: Growing) => {
      const band = body!.bands[body!.shows.get(line.shows[0]) ?? -1];
      return !band || band.y + band.h < flow.cut + line.look.size * 1.5 || !(band.shows.some((n) => flow.shows.has(n)) || band.parts.some((n) => flow.parts.has(n)));
    };
    return !!body && !body.whole && (growing.get(sheets[i].id) ?? []).every((item) => (item.flow.left === -Infinity && item.flow.right === Infinity && ![...item.flow.tall].some((n) => body.parts.has(n)) && isLast(item)) || moreOf(item) < 0.1);
  };
  /** Whether the next page goes on where this one ends. */
  const joins = (i: number) => {
    const [one, next] = [sheets[i], sheets[i + 1]];
    if (one.page === null || !next || next.page !== one.page + 1 || !alike(one.size, next.size) || extra.has(one.id)) return false;
    if (!bodies.has(next.page)) waits ??= next.page;
    return bodyAt(i + 1)?.after !== undefined && divides(i + 1);
  };
  /** Where text starts and ends on a page and those after it, at least this many. */
  const pagesFrom = (i: number, count: number) => {
    // The last row of the page still fits when it's opened, however its height is measured.
    const { own: [top, end], foot } = bodyAt(i)!;
    const rows = (growing.get(sheets[i].id) ?? []).map(({ line }) => lastOf(line) + (HIGH - ABOVE) * line.look.size).filter((bottom) => bottom < foot);
    const pages: [number, number][] = [[top, Math.max(end, ...rows)]];
    while (pages.length < count && joins(i)) pages.push(bodyAt(++i)!.own);
    return joins(i) ? pages : [...pages, bodyAt(i)!.usual];
  };

  let rest: number | undefined; // where what comes from the pages before ends on this one
  sheets.forEach((sheet, i) => {
    const { id, page } = sheet;
    const lines = growing.get(id) ?? [];
    const pitch = pitchOf(sheet);
    const now: Spread = { pushes: [], downs: [], ks: [], far: 0, own: 0 };
    on.set(id, now);
    if (lines.length && page !== null && !bodies.has(page)) waits ??= page;
    const put = (item: Growing, over?: Over): Growing => {
      const down = downBy(now.pushes, "shows", item.line.shows[0]);
      const more = down - (item.went?.[0] ?? 0);
      const next = Math.abs(more) < 0.01 && same(item.over, over) ? item : { ...item, y: item.y + more, went: down ? [down] : undefined, over };
      if (next !== item || placed.has(item.id)) placed.set(item.id, next);
      return next;
    };

    const divided = (count: number): boolean => {
      const body = bodyAt(i)!;
      const { bands } = body;
      const over: Over = { pitch, pages: pagesFrom(i, count) };
      Object.assign(now, { pushes: [], downs: [], ks: [], body, over });
      const taken = new Set(removed[page!]?.map(([show]) => show));
      const isGone = ({ shows, parts, pictures: own }: Body["bands"][number]) => shows.every((show) => taken.has(show)) && parts.length === own.length && own.every((n) => pictures?.[page!]?.includes(n));
      let end = rest ?? 0;
      const reach = (bottom: number) => void (end = Math.max(end, bottom));
      /** What's below moves as far as the paragraph got longer. */
      const grow = (item: Growing, moves: boolean) => {
        const next = put(item, moves ? over : undefined);
        const more = moreOf(next);
        if (more > 0.1) now.pushes.push({ by: more, flow: inside(item.flow, body), item: next });
        if (moves) reach(next.y + layOut(next, item.flow.edge).rows.at(-1)!.y + (HIGH - ABOVE) * item.size);
      };
      const bandOf = ({ line }: Growing) => body.shows.get(line.shows[0]) ?? (line.y < (bands[0]?.y ?? 0) ? -1 : bands.length);
      const at = (n: number) => lines.filter((item) => bandOf(item) === n).sort((a, b) => a.line.y - b.line.y);

      if (rest !== undefined && bands.length) now.pushes.push({ by: rest + body.after! - bands[0].y, flow: from(body, 0) });
      for (const item of at(-1)) grow(item, false);
      for (const [n, band] of bands.entries()) {
        const first = at(n);
        const top = band.y + Math.max(...band.shows.map((show) => downBy(now.pushes, "shows", show)), ...band.parts.map((part) => downBy(now.pushes, "parts", part)));
        const h = Math.max(band.h, ...first.map(({ line }) => line.y + (HIGH - ABOVE) * line.look.size - band.y)); // or only its words would go on
        const to = fitted(over, top, h);
        now.downs[n] = to - band.y;
        now.ks[n] = Math.floor(to / pitch);
        // The other rows of a paragraph that was changed go where its words go.
        if (first.length || !isGone(band)) {
          if (to - top > 0.01) now.pushes.push({ by: to - top, flow: from(body, n) });
          if (rest === undefined && fitted(over, to, h) !== to) return false; // it's too high for any page
          reach(to + band.h);
        }
        for (const item of first) grow(item, true);
      }
      for (const item of at(bands.length)) grow(item, false);
      now.far = Math.max(0, Math.floor((end - 1) / pitch));
      if (now.far > count - 2 && over.pages.length === count) return divided(now.far + 2);
      rest = now.far && joins(i) ? end - pitch : undefined;
      return true;
    };

    if ((rest !== undefined || (lines.length && divides(i))) && divided(2)) {
      if (lines.length) joins(i); // so that the next page is known before the text gets there
      return;
    }
    Object.assign(now, { pushes: [], downs: [], ks: [], far: 0, over: undefined, body: undefined });
    for (const item of lines.toSorted((a, b) => a.line.y - b.line.y)) {
      const next = put(item);
      const more = moreOf(next);
      const room = Math.max(0, item.flow.room - downBy(now.pushes, "shows", item.line.shows[0]));
      if (more > 0.1) now.pushes.push({ by: Math.min(more, room), flow: item.flow, item: next, short: more > room });
    }
  });

  for (const now of on.values()) now.own = now.far;
  const reach = (i: number, k: number) => void (on.get(sheets[i].id)!.far = Math.max(on.get(sheets[i].id)!.far, k));
  for (const [id, k] of later) {
    let [i, left] = [sheets.findIndex((sheet) => sheet.id === id), k];
    if (i < 0) continue;
    reach(i, k);
    while (left && joins(i)) [i, left] = [i + 1, left - 1];
    reach(i, left);
  }
  // A page that no other one goes on after gets new ones for what's left.
  const laid = sheets.flatMap((sheet, i) => {
    const now = on.get(sheet.id)!;
    now.far = Math.max(now.far, extra.get(sheet.id) ?? 0);
    if (now.far && !now.body && sheet.page !== null) {
      // No text goes on there now, but the header still does.
      if (!bodies.has(sheet.page)) waits ??= sheet.page;
      const body = bodyAt(i);
      if (body) Object.assign(now, { body, ks: body.bands.map(() => 0) });
    }
    return [sheet, ...Array.from({ length: now.far && !joins(i) ? now.far : 0 }, (_, k) => addedTo(sheet, k + 1))];
  });
  const lifts = new Map<number, Record<number, number>>();
  laid.forEach((sheet, i) => {
    for (let k = 1; k <= (on.get(sheet.id)?.far ?? 0); k++) lifts.set(laid[i + k].id, { ...lifts.get(laid[i + k].id), [sheet.id]: k * pitchOf(sheet) });
  });
  return { on, sheets: laid.map((sheet) => (lifts.has(sheet.id) ? showing(sheet, lifts.get(sheet.id)!) : sheet)), placed, waits };
}

// The same page is always the same object, so that only pages that really changed are drawn again.
const variants = new WeakMap<Sheet, Map<string, Sheet>>();
function kept(sheet: Sheet, key: string, make: () => Sheet) {
  const known = variants.get(sheet) ?? variants.set(sheet, new Map()).get(sheet)!;
  return known.get(key) ?? known.set(key, make()).get(key)!;
}
const addedTo = (sheet: Sheet, k: number) => kept(sheet, `+${k}`, () => ({ id: addedId(sheet.id, k), page: null, turn: sheet.turn, size: sheet.size, added: sheet.id }));
const showing = (sheet: Sheet, lifts: Record<number, number>) => kept(sheet, JSON.stringify(lifts), () => ({ ...sheet, lifts }));

type Place = ReturnType<typeof seenBox>;
const isOn = (band: Body["bands"][number], { y, h }: Place) => y + h / 2 >= band.y && y + h / 2 <= band.y + band.h;
/** How far something in this box moves. What stands on a row stays with it, and what stands between them or under the text goes as far as there's paper. */
function movesBy({ pushes, body, over, downs }: Spread, box: Place, height: number) {
  const n = over && body ? body.bands.findIndex((band) => isOn(band, box)) : -1;
  if (n >= 0) return downs[n];
  const down = downAt(pushes, { ...box, y: box.y + 1.5 });
  return over && down ? fitted({ ...over, pages: over.pages.map(([top]) => [top, height]) }, box.y + down, box.h) - box.y : down;
}
/** How far something moved that's in this box now. */
function movedBy({ pushes, body, over, downs }: Spread, box: Place) {
  const n = over && body ? body.bands.findIndex((band, n) => isOn(band, { ...box, y: box.y - downs[n] })) : -1;
  if (n >= 0) return downs[n];
  const [first, ...rest] = pushes.filter(({ flow }) => starts(flow, { ...box, y: flow.cut + 1 })).sort((a, b) => a.flow.cut - b.flow.cut);
  const sums = rest.reduce((sums, { by }) => [...sums, sums.at(-1)! + by], first ? [first.by] : []);
  const last = sums.findLastIndex((down, i) => starts([first, ...rest][i].flow, { ...box, y: box.y - down + 1.5 }));
  return sums[last] ?? 0;
}

/** Where an item is on its page as the PDF has it. For a paragraph of the PDF that's its first row. */
function boxesOf(item: Item, sheet: Sheet): Place[] {
  if (item.kind === "mark") return item.boxes;
  const box = seenBox(item, { ...sheet, turn: 0, lifts: undefined });
  return [canGrow(item) ? { ...box, h: Math.min(box.h, HIGH * item.size) } : box];
}

/** Which pages an item shows on, counted from its own. Words can go on over several. */
function pagesOf(item: Item, sheet: Sheet, far: number) {
  if (item.later !== undefined) return [Math.min(far, item.later)];
  const pitch = pitchOf(sheet);
  const heights = item.kind === "text" && item.over ? layOut(item, sheet.size[0]).rows.map(({ y }) => item.y + y) : boxesOf(item, sheet).map(({ y, h }) => y + h / 2);
  return [...new Set(heights.map((y) => Math.min(far, Math.max(0, Math.floor(y / pitch)))))];
}

/** Moves what was added or changed along with the rest of its page, when a paragraph above it gets longer or shorter. `known` is what was known of the pages before. */
export function flowing(old: Pages, now: Pages, bodies: Bodies, known = bodies): Item[] {
  if (![...old.items, ...now.items].some(canGrow)) return now.items;
  const was = spread(old, known);
  const next = spread(now, bodies, was);
  const items = new Map(old.items.map((item) => [item.id, item]));
  const sheets = new Map(now.sheets.map((sheet) => [sheet.id, sheet]));
  /** What's put on text of a page before belongs to that page. */
  const onText = (item: Item) => {
    for (const [id, lift] of Object.entries(next.sheets.find((sheet) => sheet.id === item.sheet)?.lifts ?? {})) {
      const [sheet, { over, body, downs }] = [sheets.get(Number(id))!, next.on.get(Number(id))!];
      const there = movedOn({ ...item, sheet: sheet.id }, { ...sheet, turn: 0 }, 0, lift);
      if (over && boxesOf(there, sheet).every((box) => body!.bands.some((band, n) => isOn(band, { ...box, y: box.y - downs[n] })))) return there;
    }
    return item;
  };
  return now.items.map((one) => {
    const before = items.get(one.id);
    const item = next.placed.get(one.id) ?? (before || isOwn(one) || (one.kind === "text" && one.line) ? one : onText(one));
    const [a, b, sheet] = [was.on.get(item.sheet), next.on.get(item.sheet), sheets.get(item.sheet)];
    const isPlaced = canGrow(item) && !item.away; // by spread itself
    if (isPlaced || !b || !sheet || (!a?.pushes.length && !b.pushes.length && item.later === undefined)) return item;
    const boxes = boxesOf(item, sheet);
    // Something new, or that was moved, stays where someone put it.
    const isPut = !before || boxesOf(before, sheet).some(({ x, y }, i) => x !== boxes[i]?.x || y !== boxes[i].y);
    if (!isPut && item.later !== undefined) return item;
    const downs = boxes.map((box, i) => (isPut ? movedBy(b, box) : (item.went?.[i] ?? 0)));
    const most = b.far * pitchOf(sheet) + sheet.size[1]; // nothing goes further than the last page
    const went = boxes.map((box, i) => {
      const home = box.y - downs[i];
      const down = movesBy(b, { ...box, y: home }, sheet.size[1]);
      return home + down + box.h / 2 > most ? Math.max(0, most - (item.kind === "mark" ? box : seenBox(item, { ...sheet, turn: 0 })).h - home) : down;
    });
    const steps = went.map((down, i) => (Math.abs(down - downs[i]) < 0.01 ? 0 : down - downs[i]));
    const k = Math.floor((boxes[0].y + boxes[0].h / 2) / pitchOf(sheet));
    if (isPut && (k > b.own || steps.some(Boolean) || boxes.some(({ y, h }, i) => y - downs[i] + h / 2 > sheet.size[1]))) return { ...item, went: undefined, later: Math.max(0, Math.min(k, Math.max(a?.far ?? 0, b.far))) };
    const kept = { ...item, went: went.some(Boolean) ? went : undefined, later: undefined };
    if (!steps.some(Boolean)) return item.went || kept.went || item.later !== undefined ? kept : item;
    return kept.kind === "mark" ? { ...kept, boxes: kept.boxes.map((box, i) => ({ ...box, y: box.y + steps[i] })) } : movedOn(kept, { ...sheet, turn: 0 }, 0, steps[0]);
  });
}

/** Only its own page, as it is in the PDF. */
export const plain = ({ id, page }: Pick<Sheet, "id" | "page">): Layer[] => (page === null ? [] : [{ sheet: id, page, changes: {} }]);

/** What each page shows of itself, and of those before it that go on there. */
export function layersOf(sheet: Sheet, { on, sheets }: Pick<Spreads, "on" | "sheets">, { items, removed, pictures }: Pages): Layer[] {
  const pitch = pitchOf(sheet);
  const lifts = Object.entries(sheet.lifts ?? {}).map(([id, lift]): [number, number] => [Number(id), lift]);
  return [[sheet.id, 0] as [number, number], ...lifts.sort((a, b) => a[1] - b[1])].flatMap(([id, lift]): Layer[] => {
    const one = id === sheet.id ? sheet : sheets.find((other) => other.id === id);
    const { pushes = [], body, ks = [], far = 0 } = on.get(id) ?? {};
    if (typeof one?.page !== "number" || (lift && !body)) return [];
    const k = Math.round(lift / pitch);
    const seen = { ...one, turn: 0 };
    const own = picturesIn(pictures?.[one.page], items).map(({ n, items }) => ({ n, items: far ? items.filter((item) => pagesOf(item, one, far).includes(k)).map((item) => movedOn(item, seen, 0, -lift)) : items }));
    return [{ sheet: id, page: one.page, changes: { removed: removed[one.page], pictures: own, pushes, share: body && (far || k) ? { body, ks, k, pitch, dressed: sheet.added === id } : undefined } }];
  });
}

/** What's on each page. Something can be on several. */
export function itemsOf({ on, sheets, placed }: Spreads, items: Item[]) {
  const places = new Map(sheets.map(({ id }, i) => [id, i]));
  const lists = new Map<number, Item[]>();
  for (const one of items) {
    const item = placed.get(one.id) ?? one;
    const i = places.get(item.sheet);
    if (i === undefined) continue;
    const far = on.get(item.sheet)?.far ?? 0;
    for (const k of far ? pagesOf(item, sheets[i], far) : [0]) lists.set(sheets[i + k].id, [...(lists.get(sheets[i + k].id) ?? []), item]);
  }
  return lists;
}

/** Tells how far something of a page moves, or nothing when it's on another page now. */
export const placing = ({ pushes = [], share }: Changes) => (kind: "shows" | "parts" | "pictures", n: number) => {
  if (!share) return downBy(pushes, kind, n);
  const band = share.body[kind].get(n);
  if (band === undefined && !share.k) return downBy(pushes, kind, n);
  if (band === undefined) return share.dressed && kind !== "pictures" && share.body.common[kind].has(n) ? share.k * share.pitch : undefined;
  return share.ks[band] === share.k ? downBy(pushes, kind, n) : undefined;
};
/** The letters of a page that are still there, where they are now. */
export function cellsNow<T extends Pick<Cell, "box" | "piece">>(cells: T[], shows: PageText["shows"], changes: Changes): T[] {
  const gone = new Set(changes.removed?.map(([show]) => show));
  const place = placing(changes);
  return cells.flatMap((cell) => {
    const show = cell.piece === undefined ? -1 : (shows[cell.piece] ?? -1);
    const by = gone.has(show) ? undefined : place("shows", show);
    return by === undefined ? [] : by ? [{ ...cell, box: { ...cell.box, y: cell.box.y + by } }] : [cell];
  });
}
