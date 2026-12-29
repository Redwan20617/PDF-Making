import { around, fromLine, type Box, type Line } from "./editor";
import type { PageText } from "./pdf/read-page";
import { layOut } from "./type";

/** Something a page draws that isn't text, in the order of its commands. A clip only cuts off what's drawn after it. */
export type Part = { box: Box; kind: "path" | "picture" | "clip"; /** Its number among the pictures. */ picture?: number; /** Only lines across and down. */ straight?: boolean; /** The clip that cuts it off. */ within?: number };
/** What moves down when a paragraph gets longer. Commands that write text and parts have their number on the page. */
export type Flow = {
  /** How high the paragraph was, on a page this wide. */
  high: number;
  edge: number;
  /** Where the paragraph ended. What starts below it and between `left` and `right` moves, and what starts below `across` anyway. What starts below `until` is a footer. */
  cut: number;
  left: number;
  right: number;
  across: number;
  until: number;
  shows: ReadonlySet<number>;
  parts: ReadonlySet<number>;
  pictures: ReadonlySet<number>;
  /** Parts that begin beside the paragraph and end below it, such as the frame of a table. Those get longer. */
  tall: ReadonlySet<number>;
  /** How far everything can move before it runs into the footer, or off the page. */
  room: number;
};
export type Push = { by: number; flow: Flow };

export const MOST = 4000; // parts of a page. More are a map or a drawing
export const FOOT = 0.9; // of the page's height. Footers start below it, and page numbers a bit higher
export const NUMBER = /^\W*(\p{L}+\s*)?\p{N}+(\s*(\/|\p{L}+)\s*\p{N}+)?\W*$/u;
const bottomOf = ({ y, h }: Box) => y + h;
const rightOf = ({ x, w }: Box) => x + w;
export const lastOf = ({ y, rows }: Line) => rows.reduce((sum, { step }) => sum + step, y);
export const starts = ({ cut, left, right, across, until }: Omit<Flow, "high" | "edge" | "shows" | "parts" | "pictures" | "tall" | "room">, { x, y, w }: Box) => y >= cut && y < until && ((x + w / 2 > left && x + w / 2 < right) || y >= across);

/** Joins what touches: the lines of a table, or the strokes of a drawing. */
export function clusters<T extends { box: Box }>(parts: T[]) {
  const sorted = parts.toSorted((a, b) => a.box.x - b.box.x);
  const lead = sorted.map((_, i) => i);
  const root = (i: number): number => (lead[i] === i ? i : (lead[i] = root(lead[i])));
  sorted.forEach(({ box }, i) => {
    for (let j = i + 1; j < sorted.length && sorted[j].box.x <= rightOf(box) + 1; j++) if (sorted[j].box.y <= bottomOf(box) + 1 && bottomOf(sorted[j].box) >= box.y - 1) lead[root(j)] = root(i);
  });
  const lists = new Map<number, T[]>();
  sorted.forEach((part, i) => lists.set(root(i), [...(lists.get(root(i)) ?? []), part]));
  return [...lists.values()].map((members) => ({ members, box: around(members.map(({ box }) => box)) }));
}

/** Where each command that writes text does so. One that has no letters of its own shares its words with the one before. */
export function showBoxes({ cells, shows, gaps }: Pick<PageText, "cells" | "shows" | "gaps">) {
  const boxes: (Box | undefined)[] = [];
  for (const { box, piece } of cells) if (piece !== undefined && shows[piece] !== undefined) boxes[shows[piece]] = around([boxes[shows[piece]] ?? box, box]);
  let last: Box | undefined;
  return gaps.map((_, show) => (last = boxes[show] ?? last));
}
/** Whether it's the background of a page. */
export const isLarge = ({ w, h }: Box, [width, height]: [number, number]) => h > height * 0.85 || w * h > width * height * 0.7;

/** Finds what's under a paragraph. `clips` says which clip cuts off each command that writes text. */
export function under(line: Line, { lines, cells, shows, gaps }: PageText, { parts, clips }: { parts: Part[]; clips: (number | undefined)[] }, [width, height]: [number, number]): Flow | undefined {
  if (parts.length > MOST) return;
  const { size } = line.look;
  const [left, right, end] = [line.x, line.x + line.width, lastOf(line)];

  // Every text, as a whole. What can't be changed counts too, one command at a time.
  const boxes = showBoxes({ cells, shows, gaps });
  const known = new Set(lines.flatMap((one) => one.shows));
  const texts = [
    ...lines.filter((one) => one !== line).map((one) => ({ shows: one.shows, rows: one.rows.length, blank: !one.text.trim(), foot: NUMBER.test(one.text) ? FOOT - 0.1 : one.rows.length > 3 ? 1 : FOOT, box: { x: one.x, y: one.y - one.look.size * 0.75, w: one.width, h: lastOf(one) - one.y + one.look.size } })),
    ...gaps.flatMap((_, show) => {
      const box = boxes[show];
      return known.has(show) || !box ? [] : [{ shows: [show], rows: 1, blank: false, foot: FOOT, box }];
    }),
  ];

  // Beside running text in another column, only this column moves.
  const inside = ({ x, y, w, h }: Box, box: Box) => box.x >= x - size && rightOf(box) <= x + w + size && box.y >= y - size && bottomOf(box) <= y + h + size;
  const own: Box = { x: left, y: line.y - size * 0.75, w: line.width, h: end - line.y + size };
  const large = (box: Box) => isLarge(box, [width, height]);
  const drawn = parts.flatMap(({ kind, box, straight }, n) => (kind === "clip" || large(box) ? [] : [{ n, box, kind, straight }]));
  const frames = drawn.filter(({ kind, box }) => kind === "path" && box.w > 3 && box.h > 3 && inside(box, own) && box.y < line.y - size * 0.4 && bottomOf(box) > end);
  const groups = clusters(drawn.filter((one) => !frames.includes(one)));
  const tables = [...groups.filter(({ box }) => inside(box, own)), ...frames];
  const columns = texts.filter(({ rows, box }) => rows > 2 && box.w > width * 0.2 && (box.x > right - 2 || rightOf(box) < left + 2) && !tables.some((table) => inside(table.box, box))).flatMap(({ box }) => {
    const within = <T extends { box: Box }>(list: T[]) => list.filter((one) => one.box.x > box.x - 3 && rightOf(one.box) < rightOf(box) + 3);
    const all = within(texts);
    const column = around([...all, ...within(groups)].map((one) => one.box)); // it can start with a picture
    return column.y < end && bottomOf(column) > end + size && all.reduce((sum, { rows }) => sum + rows, 0) > 4 ? [column] : [];
  });
  const zone = {
    cut: end,
    left: Math.max(-Infinity, ...columns.filter(({ x }) => x < left).map(rightOf)),
    right: Math.min(Infinity, ...columns.filter(({ x }) => x > left).map(({ x }) => x)),
    across: Infinity,
    until: Infinity,
  };
  const wide = ({ x, y, w }: Box) => y >= end && x < right && x + w > left && (x < zone.left - 5 || x + w > zone.right + 5);
  zone.across = Math.min(Infinity, ...[...texts, ...groups].filter(({ box }) => wide(box)).map(({ box }) => box.y));

  /** A line close under the last row belongs to its words, unless it's longer than they are. */
  const underlines = ({ x, y, w, h }: Box) => h < 3 && y < end + size * 0.2 && x > left - 1.5 && x + w < right + 1.5;
  const goes = (box: Box) => starts(zone, box) && !underlines(box);
  const stays = groups.filter(({ box }) => !goes(box) && !inside(box, own) && bottomOf(box) > end && box.h > size * 1.5); // such as a drawing beside the paragraph, with what's written in it
  const kept = (box: Box) => stays.some((one) => inside(one.box, box) && one.box.w > box.w);
  const units = [
    ...texts.filter(({ box }) => goes(box) && !kept(box)).map((one) => ({ ...one, parts: [] as number[] })),
    ...groups.flatMap(({ box, members }) => (inside(box, own) ? members.filter((one) => goes(one.box)).map((one) => ({ box: one.box, shows: [], blank: false, foot: FOOT - 0.03, parts: [one.n] })) : goes(box) && !kept(box) ? [{ box, shows: [], blank: false, foot: box.h < 3 ? FOOT - 0.03 : FOOT, parts: members.map(({ n }) => n) }] : [])),
  ].sort((a, b) => a.box.y - b.box.y);
  let reach = end + size * 0.25;
  for (const { box, foot, blank } of units) {
    if (blank) continue;
    if (box.y > height * foot && box.y - reach > size * (foot < FOOT ? 1 : 1.6)) {
      zone.until = box.y;
      break;
    }
    reach = Math.max(reach, bottomOf(box));
  }
  const moving = units.filter(({ box }) => box.y < zone.until);
  const [movingShows, movingParts] = [new Set(moving.flatMap(({ shows }) => shows)), new Set(moving.flatMap(({ parts }) => parts))];

  const crosses = (box: Box) => box.y < end && bottomOf(box) > end + size * 0.2 && bottomOf(box) < Math.min(zone.until, height * 0.95);
  const longer = [...frames, ...groups.flatMap(({ box, members }) => (inside(box, own) ? members.filter(({ kind, straight }) => kind === "path" && straight) : []))].filter(({ box }) => crosses(box));
  const beside = drawn.filter(({ box, kind, straight }) => kind === "path" && straight && box.h > size && frames.some((frame) => crosses(frame.box) && Math.abs(frame.box.y - box.y) < 2 && Math.abs(bottomOf(frame.box) - bottomOf(box)) < 2)); // the other cells of its row
  const tall = new Set([...longer, ...beside].map(({ n }) => n));

  // A clip goes along when all that it cuts off does. If not, it gets longer.
  const chain = (at: number | undefined): number[] => (at === undefined ? [] : [at, ...chain(parts[at].within)]);
  const fixed = new Set([...clips.flatMap((at, show) => (movingShows.has(show) ? [] : chain(at))), ...parts.flatMap(({ kind, within }, n) => (kind === "clip" || movingParts.has(n) ? [] : chain(within)))]);
  for (const at of new Set([...movingShows].flatMap((show) => chain(clips[show])).concat([...movingParts, ...tall].flatMap((n) => chain(parts[n].within))))) {
    if (!fixed.has(at)) movingParts.add(at);
    else if (bottomOf(parts[at].box) < height * 0.97 && parts[at].box.h > 0) tall.add(at);
  }

  const frame = parts.filter(({ box, kind }) => kind !== "clip" && large(box) && bottomOf(box) > reach).map(({ box }) => bottomOf(box) - size * 0.25); // around the whole page
  return { ...zone, high: layOut(fromLine(line, { id: 0, sheet: 0, turn: 0 }), width).h, edge: width, shows: movingShows, parts: movingParts, pictures: new Set([...movingParts].flatMap((n) => parts[n].picture ?? [])), tall, room: Math.min(zone.until, height * 0.97, ...frame) - reach };
}

/** How far these move something of the page: a command that writes text, a part, or a picture. */
export const downBy = (pushes: Push[], kind: "shows" | "parts" | "pictures", n: number) => pushes.reduce((sum, { by, flow }) => sum + (flow[kind].has(n) ? by : 0), 0);
/** How far these move something else that lies on the page, such as a link. */
export const downAt = (pushes: Push[], box: Box) => pushes.reduce((sum, { by, flow }) => sum + (starts(flow, box) ? by : 0), 0);
