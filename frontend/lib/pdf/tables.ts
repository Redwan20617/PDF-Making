import { around, type Box } from "@/lib/editor";
import type { Cell as Letter } from "./read-page";
import { LISTED, textOf } from "./to-text";

/** A cell can cover several rows and columns. */
export type TableCell = { row: number; column: number; rows: number; columns: number; text: string };
export type Table = { box: Box; rows: number; columns: number; cells: TableCell[]; /** The letters in it. */ letters: Set<Letter> };

type Part = TableCell & { box: Box; letters: Letter[] };
type Grid = { xs: number[]; ys: number[]; parts: Part[] };
const NUMBER = /^[^\p{L}]*[\p{N}–—-][^\p{L}]*\p{L}{0,2}$/u; // what stands in a column of numbers
const middleOf = ({ x, y, w, h }: Box) => [x + w / 2, y + h / 2];
const holds = ({ x, y, w, h }: Box, letter: Letter) => {
  const [across, down] = middleOf(letter.box);
  return across >= x && across <= x + w && down >= y && down <= y + h;
};
/** Without the dots that lead the eye to the next column. */
const clean = (text: string) => text.replace(/(?:[ \t]?[.…·_]){5,}[ \t]*(?=\n|$)/g, "").replace(/\n+/g, "\n").trim();
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
const sum = (values: number[]) => values.reduce((all, value) => all + value, 0);

/** The tables on a page: first those with lines, then text that stands in columns. */
export function tablesOf(cells: Letter[], rules: Box[], size: [number, number]): Table[] {
  const found: Table[] = [];
  const taken = new Set<Letter>();
  const add = (grid: Grid) => {
    const letters = new Set(grid.parts.flatMap((part) => part.letters));
    letters.forEach((letter) => taken.add(letter));
    const [x, y] = [grid.xs[0], grid.ys[0]];
    found.push({
      box: { x, y, w: grid.xs.at(-1)! - x, h: grid.ys.at(-1)! - y },
      rows: grid.ys.length - 1,
      columns: grid.xs.length - 1,
      cells: grid.parts.map(({ row, column, rows, columns, text }) => ({ row, column, rows, columns, text })),
      letters,
    });
  };
  const seen = cells.filter(({ piece, text }) => piece !== undefined && text.trim());
  for (const group of touching(joined(rules))) {
    const grid = gridOf(group);
    if (!grid) continue;
    fill(grid, cells.filter((letter) => !taken.has(letter)), size);
    splitColumns(splitNumbers(withoutEmpty(grid), size));
    const full = grid.parts.filter(({ text }) => text);
    const [rows, columns] = [Map.groupBy(full, ({ row }) => row), new Set(full.map(({ column }) => column))];
    const used = full.length >= grid.parts.length * 0.2 || [...rows.values()].some((row) => sum(row.map(({ columns }) => columns)) === grid.xs.length - 1);
    if (rows.size > 1 && columns.size > 1 && used) add(grid); // not a frame, and not a chart or a drawing
  }
  for (const grid of aligned(rowsOf(seen.filter((letter) => !letter.turned && !taken.has(letter))))) add(grid);
  return found;
}

/** The words of a table, row by row. A cell over several places has them in its first. */
export const rowsIn = ({ rows, columns, cells }: Pick<Table, "rows" | "columns" | "cells">) => {
  const all = Array.from({ length: rows }, () => Array<string>(columns).fill(""));
  for (const { row, column, text } of cells) all[row][column] = text;
  return all;
};

// ---- Tables with lines ----

/** Joins lines that were drawn in parts, such as dotted ones and the borders of each cell. */
function joined(rules: Box[]) {
  const done: Box[] = [];
  for (const flat of [true, false]) {
    const [along, beside] = [(box: Box) => (flat ? [box.x, box.x + box.w] : [box.y, box.y + box.h]), (box: Box) => (flat ? box.y : box.x)];
    const open = new Map<number, Box>();
    const some = rules.filter(({ w, h }) => (flat ? w >= h : h > w)).sort((a, b) => Math.round(beside(a)) - Math.round(beside(b)) || along(a)[0] - along(b)[0]);
    for (const rule of some) {
      const place = Math.round(beside(rule));
      const near = [place, place - 1, place + 1].find((key) => open.has(key) && Math.abs(beside(open.get(key)!) - beside(rule)) < 1 && along(rule)[0] - along(open.get(key)!)[1] < 2.5 && along(open.get(key)!)[0] - along(rule)[1] < 2.5);
      if (near === undefined) {
        open.set(place, { ...rule });
        done.push(open.get(place)!);
        continue;
      }
      const last = open.get(near)!;
      const [start, end] = [Math.min(along(last)[0], along(rule)[0]), Math.max(along(last)[1], along(rule)[1])];
      Object.assign(last, flat ? { x: start, w: end - start } : { y: start, h: end - start });
    }
  }
  return done.filter(({ w, h }) => Math.max(w, h) >= 5);
}

/** Groups of lines that meet. */
function touching(rules: Box[]) {
  const groups = rules.map((_, i) => i);
  const root = (i: number): number => (groups[i] === i ? i : (groups[i] = root(groups[i])));
  const order = rules.map((_, i) => i).sort((a, b) => rules[a].y - rules[b].y);
  let active: number[] = [];
  for (const i of order) {
    const { x, y, w } = rules[i];
    active = active.filter((other) => rules[other].y + rules[other].h + 2 >= y);
    for (const other of active) if (rules[other].x - 2 <= x + w && x <= rules[other].x + rules[other].w + 2) groups[root(other)] = root(i);
    active.push(i);
  }
  return [...Map.groupBy(order, root).values()].map((group) => group.map((i) => rules[i]));
}

/** Places that are nearly the same, as one. */
function gathered(values: number[], slack = 3) {
  const groups: number[][] = [];
  for (const value of values.sort((a, b) => a - b)) {
    const last = groups.at(-1);
    if (last && value - last.at(-1)! <= slack && value - last[0] <= slack * 2) last.push(value);
    else groups.push([value]);
  }
  return groups.map((group) => sum(group) / group.length);
}

/** The cells between lines that cross. Cells without a line between them are one. */
function gridOf(rules: Box[]): Grid | undefined {
  const [level, upright] = [rules.filter(({ w, h }) => w >= h), rules.filter(({ w, h }) => h > w)];
  if (level.length < 2 || upright.length < 1) return;
  const [xs, ys] = [gathered(upright.map(({ x }) => x)), gathered(level.map(({ y }) => y))];
  const whole = around(rules);
  for (const [places, start, end] of [[xs, whole.x, whole.x + whole.w], [ys, whole.y, whole.y + whole.h]] as const) {
    if (start < places[0] - 8) places.unshift(start); // tables without a line at their sides
    if (end > places.at(-1)! + 8) places.push(end);
  }
  const [rows, columns] = [ys.length - 1, xs.length - 1];
  if (rows < 1 || columns < 1 || rows * columns < 2 || rows * columns > 20_000) return;

  const nearest = (places: number[], value: number) => places.reduce((best, place, i) => (Math.abs(place - value) < Math.abs(places[best] - value) ? i : best), 0);
  const [downs, acrosses] = [Map.groupBy(upright, ({ x }) => nearest(xs, x)), Map.groupBy(level, ({ y }) => nearest(ys, y))];
  const covers = (from: number, to: number, start: number, end: number) => from <= start + (end - start) * 0.25 + 0.5 && to >= end - (end - start) * 0.25 - 0.5;
  const left = (row: number, column: number) => !!downs.get(column)?.some(({ y, h }) => covers(y, y + h, ys[row], ys[row + 1]));
  const above = (row: number, column: number) => !!acrosses.get(row)?.some(({ x, w }) => covers(x, x + w, xs[column], xs[column + 1]));

  type Area = [top: number, left: number, bottom: number, right: number];
  const owner = Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column): Area => [row, column, row, column]));
  const merge = (a: Area, b: Area) => {
    let area: Area = a;
    let grown: Area = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
    while (grown.some((edge, i) => edge !== area[i])) {
      area = grown; // a cell is always a rectangle, so it takes in whatever it covers now
      for (const covered of owner.slice(area[0], area[2] + 1).flatMap((row) => row.slice(area[1], area[3] + 1))) grown = [Math.min(grown[0], covered[0]), Math.min(grown[1], covered[1]), Math.max(grown[2], covered[2]), Math.max(grown[3], covered[3])];
    }
    for (let row = area[0]; row <= area[2]; row++) for (let column = area[1]; column <= area[3]; column++) owner[row][column] = area;
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (column + 1 < columns && owner[row][column] !== owner[row][column + 1] && !left(row, column + 1)) merge(owner[row][column], owner[row][column + 1]);
      if (row + 1 < rows && owner[row][column] !== owner[row + 1][column] && !above(row + 1, column)) merge(owner[row][column], owner[row + 1][column]);
    }
  }
  const areas = [...new Set(owner.flat())].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { xs, ys, parts: areas.map(([top, left, bottom, right]) => ({ row: top, column: left, rows: bottom - top + 1, columns: right - left + 1, box: { x: xs[left], y: ys[top], w: xs[right + 1] - xs[left], h: ys[bottom + 1] - ys[top] }, letters: [], text: "" })) };
}

/** Gives each cell its letters. A gap between words goes with the letter before it. */
function fill({ parts, xs, ys }: Grid, cells: Letter[], size: [number, number]) {
  const whole = { x: xs[0], y: ys[0], w: xs.at(-1)! - xs[0], h: ys.at(-1)! - ys[0] };
  let last: Part | undefined;
  for (const letter of cells) {
    if (letter.piece !== undefined) last = holds(whole, letter) ? parts.find(({ box }) => holds(box, letter)) : undefined;
    last?.letters.push(letter);
  }
  for (const part of parts) part.text = clean(textOf(part.letters, size));
}

/** Takes out rows and columns that no cell starts in, such as the space between two lines of a double border. */
function withoutEmpty(grid: Grid) {
  for (const [places, start, count] of [[grid.ys, "row", "rows"], [grid.xs, "column", "columns"]] as const) {
    const used = [...new Set(grid.parts.map((part) => part[start]))].sort((a, b) => a - b);
    if (used.length === places.length - 1) continue;
    for (const part of grid.parts) {
      const [from, to] = [part[start], part[start] + part[count]];
      part[count] = used.filter((place) => place >= from && place < to).length;
      part[start] = used.indexOf(from);
    }
    places.splice(0, places.length, ...used.map((place) => places[place]), places.at(-1)!);
  }
  return grid;
}

/** Splits rows that have no line between them. Numbers under each other are rows of their own, and so are words in columns. */
function splitNumbers(grid: Grid, size: [number, number]) {
  for (let row = grid.ys.length - 2; row >= 0; row--) {
    const here = grid.parts.filter((part) => part.row === row);
    if (here.some(({ rows }) => rows > 1) || grid.parts.some((part) => part.row < row && part.row + part.rows > row)) continue;
    const lines = new Map(here.map((part) => [part, rowsOf(part.letters.filter(({ piece, text, turned }) => piece !== undefined && text.trim() && !turned))]));
    const counted = [...lines.values()].filter((all) => all.length > 2 && all.filter(({ words }) => words.length > 1 || NUMBER.test(words[0].text)).length >= all.length * 0.7);
    if (!counted.length) continue;
    const all = [...lines.values()].flat();
    const height = median(all.map((line) => line.size));
    const bases = gathered(all.map(({ base }) => base), height * 0.35);
    if (bases.length < 3 || bases.some((base, i) => i && base - bases[i - 1] < height * 0.9)) continue; // the lines of these cells don't stand next to each other
    const cuts = bases.slice(1).map((base, i) => (base + bases[i]) / 2 - height * 0.3);
    for (const part of grid.parts) {
      if (part.row > row) part.row += cuts.length;
    }
    grid.parts = grid.parts.flatMap((part) => {
      if (part.row !== row || !lines.has(part)) return [part];
      const edges = [part.box.y, ...cuts, part.box.y + part.box.h];
      return edges.slice(1).map((end, i): Part => {
        const box = { ...part.box, y: edges[i], h: end - edges[i] };
        const letters = part.letters.filter((letter, at) => holds(box, letter.piece === undefined ? (part.letters[at - 1] ?? letter) : letter));
        return { ...part, row: row + i, box, letters, text: clean(textOf(letters, size)) };
      });
    });
    grid.ys.splice(row + 1, 0, ...cuts);
  }
  return grid;
}

/** Splits columns that have no line between them: places that stay empty in row after row. */
function splitColumns(grid: Grid) {
  for (let column = grid.xs.length - 2; column >= 0; column--) {
    const own = grid.parts.filter((part) => part.column === column && part.columns === 1 && part.text);
    const rows = new Map(own.map((part) => [part, rowsOf(part.letters.filter(({ piece, text, turned }) => piece !== undefined && text.trim() && !turned))]));
    const wide = own.filter((part) => rows.get(part)!.length === 1 && rows.get(part)![0].words.length > 1); // one line with a gap in it
    if (wide.length < 3 || wide.length < own.length * 0.6) continue;
    const [left, right] = [grid.xs[column], grid.xs[column + 1]];
    const lines = wide.flatMap((part) => rows.get(part)!);
    const start = Math.min(...lines.flatMap(({ words }) => words.map(({ box }) => box.x)));
    const cuts = strips(lines, start, right, median(lines.map((line) => line.size))).filter((cut) => cut < Math.max(...lines.flatMap(({ words }) => words.map(({ box }) => box.x))));
    // A place that only a few long numbers reach isn't a column of its own.
    for (let i = cuts.length; i >= 0; i--) {
      const [from, to] = [cuts[i - 1] ?? left, cuts[i] ?? right];
      const used = lines.filter(({ words }) => words.some(({ box }) => middleOf(box)[0] > from && middleOf(box)[0] < to)).length;
      if (used < lines.length * 0.3) cuts.splice(Math.max(0, i - 1), 1);
    }
    if (!cuts.length) continue;
    for (const part of grid.parts) {
      if (part.column > column) part.column += cuts.length;
      else if (part.column + part.columns > column + (part.column === column ? 1 : 0)) part.columns += cuts.length;
    }
    grid.parts = grid.parts.flatMap((part) => {
      if (part.column !== column || part.columns !== 1) return [part];
      const lines = rows.get(part) ?? [];
      if (lines.some(({ words }) => words.some(({ box }) => cuts.some((cut) => Math.min(cut - box.x, box.x + box.w - cut) > box.w * 0.25)))) return [{ ...part, columns: cuts.length + 1 }]; // a heading over all of them
      const edges = [left, ...cuts, right];
      return edges.slice(1).map((end, i): Part => {
        const box = { ...part.box, x: edges[i], w: end - edges[i] };
        const own = lines.map(({ words }) => words.filter(({ box }) => middleOf(box)[0] >= edges[i] && middleOf(box)[0] < end)).filter((words) => words.length);
        return { ...part, column: column + i, box, letters: own.flat().flatMap(({ letters }) => letters), text: clean(own.map((words) => words.map(({ text }) => text).join(" ")).join("\n")) };
      });
    });
    grid.xs.splice(column + 1, 0, ...cuts);
  }
}

// ---- Tables without lines ----

/** Letters side by side, without a wide gap between them. */
type Words = { text: string; box: Box; letters: Letter[] };
type Row = { words: Words[]; base: number; size: number };

const heightOf = ({ box }: Letter) => box.h / 1.14; // the size of a letter, see boxOf in read-page

/** Letters as rows, from top to bottom, each split at its wide gaps. */
function rowsOf(letters: Letter[]): Row[] {
  const rows: { letters: Letter[]; base: number; size: number }[] = [];
  const baseOf = (letter: Letter) => letter.box.y + letter.box.h * 0.79;
  for (const letter of [...letters].sort((a, b) => baseOf(a) - baseOf(b))) {
    const row = rows.slice(-3).find(({ base, size }) => Math.abs(baseOf(letter) - base) < 0.3 * Math.max(size, 4));
    if (row) row.letters.push(letter);
    else rows.push({ letters: [letter], base: baseOf(letter), size: heightOf(letter) });
  }
  return rows.map(({ letters, base }) => {
    const size = median(letters.map(heightOf));
    const words: Words[] = [];
    for (const letter of letters.sort((a, b) => a.box.x - b.box.x)) {
      const last = words.at(-1);
      const gap = last ? letter.box.x - last.box.x - last.box.w : 0;
      if (last && gap < Math.max(size * 0.95, 5)) {
        last.text += (gap > size * 0.15 ? " " : "") + letter.text.trim();
        last.box = around([last.box, letter.box]);
        last.letters.push(letter);
      } else words.push({ text: letter.text.trim(), box: letter.box, letters: [letter] });
    }
    return { words, base, size };
  });
}

/** Finds text in columns that line up over several rows. `depth`: how often the page was cut into columns of running text. */
function aligned(rows: Row[], depth = 0): Grid[] {
  const done: Grid[] = [];
  for (let start = 0; start < rows.length; ) {
    let [last, misses] = [start, 0];
    for (let end = start; end < rows.length; end++) {
      if (end > start && rows[end].base - rows[end - 1].base > 3.2 * rows[end].size) break;
      misses = rows[end].words.length > 1 ? 0 : misses + 1;
      if (misses > 2) break;
      if (!misses) last = end;
    }
    const block = rows.slice(start, last + 1);
    const long = block.length > 2 || (block.length > 1 && block.every(({ words }) => words.length > 2));
    const found = long && rows[start].words.length > 1 ? columnsOf(block) : undefined;
    if (typeof found === "number" && depth < 3) {
      // Columns of running text. A table can stand in one of them, so each is looked at on its own, down to the first line that runs across.
      const across = rows.findIndex(({ words }, i) => i >= start && words.some(({ box }) => box.x < found - 1 && box.x + box.w > found + 1));
      const end = across < 0 ? rows.length : Math.max(across, start + 1);
      const side = (left: boolean) => rows.slice(start, end).flatMap((row) => {
        const words = row.words.filter(({ box }) => middleOf(box)[0] < found === left);
        return words.length ? [{ ...row, words }] : [];
      });
      if (across !== start) done.push(...aligned(side(true), depth + 1), ...aligned(side(false), depth + 1));
      start = end;
      continue;
    }
    if (found && typeof found !== "number") {
      done.push(found);
      start = last + 1;
    } else start++;
  }
  return done;
}

/** Where the empty strips between columns are: places that no word covers, or hardly any in a long table. */
function strips(rows: Row[], left: number, right: number, size: number) {
  const step = 0.5;
  const cover = Array<number>(Math.ceil((right - left) / step) + 2).fill(0);
  for (const { words } of rows) for (const { box } of words) for (let i = Math.floor((box.x - left) / step); i <= (box.x + box.w - left) / step; i++) cover[i]++;
  const allowed = rows.length < 6 ? 0 : 0.12 * rows.length;
  const narrow = (rows.length < 6 ? 0.8 : 0.45) * size;
  const cuts: number[] = [];
  let empty = 0;
  cover.forEach((count, i) => {
    if (count > allowed) {
      if (empty && empty * step >= narrow) cuts.push(left + (i - empty / 2) * step);
      empty = 0;
    } else empty++;
  });
  return cuts.filter((cut) => cut > left + size * 0.3);
}

/** A table of these rows. A number instead is the place between columns of running text, as in a newspaper. */
function columnsOf(rows: Row[]): Grid | number | undefined {
  const all = rows.flatMap(({ words }) => words);
  const { x: left, w } = around(all.map(({ box }) => box));
  const size = median(rows.map((row) => row.size));
  const cuts = strips(rows, left, left + w, size);
  if (!cuts.length) return;
  const xs = [left, ...cuts, left + w];
  const columns = xs.length - 1;
  const cells = rows.map(({ words }) => {
    const row: Words[][] = Array.from({ length: columns }, () => []);
    for (const word of words) row[cuts.filter((cut) => cut <= middleOf(word.box)[0]).length].push(word);
    return row;
  });
  const filled = xs.slice(1).map((_, column) => cells.map((row) => row[column]).filter((words) => words.length));
  if (filled.filter((column) => column.length < 2).length > columns / 3 || cells.filter((row) => row.filter((words) => words.length).length > 1).length < Math.min(cells.length, Math.max(3, cells.length / 2))) return;
  // Columns of running text are full from side to side, line after line. Those of a table aren't.
  const reach = filled.map((column, i) => column.map((words) => around(words.map(({ box }) => box)).w / (xs[i + 1] - xs[i])));
  const running = reach.map((parts, i) => xs[i + 1] - xs[i] > 14 * size && median(parts) > 0.72);
  if (running.filter(Boolean).length > 1 || (columns === 2 && running.includes(true))) return cuts[Math.min(running.indexOf(true), cuts.length - 1)];
  // A table beside a column of running text.
  const beside = [0, columns - 1].find((i) => running[i] && reach[i].length > 3 && reach[i].filter((part) => part > 0.9).length > reach[i].length * 0.6);
  if (beside !== undefined) return beside ? cuts.at(-1) : cuts[0];
  const textIn = (words: Words[]) => clean(words.map(({ text }) => text).join(" "));
  if (columns === 2 && (filled[0].every((words) => LISTED.test(`${textIn(words)} `)) || (rows.length < 4 && !filled[1].every((words) => /\p{N}/u.test(textIn(words)))))) return; // a list, or a few words side by side

  // A line that only goes on with the words above it, closer than the rows are to each other.
  const steps = rows.map(({ base }, i) => (i ? base - rows[i - 1].base : 0));
  const usual = median(steps.filter((_, i) => i && cells[i][0].length));
  const starts = rows.map((_, i) => !i || !!cells[i][0].length || steps[i] > usual * 0.85);
  const ys = rows.map(({ words, base }, i) => (i ? (rows[i - 1].base + base - rows[i].size * 0.6) / 2 : Math.min(...words.map(({ box }) => box.y))));
  const bottom = Math.max(...rows.at(-1)!.words.map(({ box }) => box.y + box.h));
  const kept = [...ys.filter((_, i) => starts[i]), bottom];
  const parts: Part[] = [];
  let row = -1;
  cells.forEach((places, i) => {
    if (starts[i]) row++;
    for (let column = 0; column < columns; column++) {
      let words = places[column];
      let span = 1;
      // A heading over several columns reaches across the empty strips between them.
      while (words.length && column + span < columns && Math.max(...words.map(({ box }) => box.x + box.w)) > xs[column + span] + size * 0.5) words = [...words, ...places[column + span++]];
      const above = starts[i] ? undefined : parts.find((part) => part.row === row && part.column <= column && part.column + part.columns > column);
      if (above) {
        above.text = `${above.text}\n${textIn(words)}`.trim();
        above.letters.push(...words.flatMap(({ letters }) => letters));
      } else parts.push({ row, column, rows: 1, columns: span, text: textIn(words), letters: words.flatMap(({ letters }) => letters), box: { x: xs[column], y: kept[row], w: xs[column + span] - xs[column], h: kept[row + 1] - kept[row] } });
      column += span - 1;
    }
  });
  return { xs, ys: kept, parts };
}
