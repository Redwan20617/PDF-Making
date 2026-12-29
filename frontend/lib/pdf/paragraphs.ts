import type { Align, Line, Look, Placed, Row } from "@/lib/editor";
import type { PageText } from "./read-page";
import { LISTED } from "./to-text";

/** One row of the page, which can have words in several fonts. `alone` is missing when something beside it can't be changed with it. */
type Joined = Line & { right: number; alone?: boolean };

const FROM_RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/; // Arabic, Hebrew and the like
const NO_SPACES = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/; // Chinese and Japanese
const SOFT = "\u00ad";
const LOOSE = 2.4; // letter heights between two rows, a bit more than with double spacing
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;
const over = (a: Joined, b: Joined) => a.x < b.right && b.x < a.right;
const middle = ({ x, right }: Joined) => (x + right) / 2;

/** How a text looks for the most part. */
function mainLook(letters: Placed[]) {
  const counts = new Map<Look, number>();
  for (const { look, space } of letters) if (!space) counts.set(look, (counts.get(look) ?? 0) + 1);
  return [...counts].reduce((best, one) => (one[1] > best[1] ? one : best), [letters[0].look, 0] as [Look, number])[0];
}

/** Moves letters behind a text, on the same long row. `x` is how far apart they start, and `drop` how much lower they stand. */
const follow = (letters: Placed[], after: number, x: number, drop: number) => letters.map((letter) => ({ ...letter, x: letter.x + x, drop: letter.drop + drop, from: letter.from + after, to: letter.to + after }));

/** Joins what stands side by side in different fonts or colors, such as a bold word in a sentence. */
function joinRows(lines: Line[]) {
  const sorted = lines.toSorted((a, b) => a.x - b.x);
  /** From where to where a row goes, with what stands no further than `most` letter heights apart. */
  const spanOf = (line: Line, most: number) => {
    const { size } = line.look;
    const level = sorted.filter((one) => near(one.y, line.y, size * 0.1) && near(one.look.size, size, size * 0.03));
    let [first, last] = [level.indexOf(line), level.indexOf(line)];
    const close = (n: number) => level[n + 1] && level[n + 1].x - level[n].x - level[n].width < size * most;
    while (first && close(first - 1)) first--;
    while (close(last)) last++;
    return [level[first].x, level[last].x + level[last].width];
  };
  /** Whether a row has wide gaps between its words because it's stretched, like a row above or below it that has none. */
  const isStretched = (row: Joined, line: Line) => {
    const { size } = line.look;
    const [left, right] = spanOf(line, 1.8);
    return near(row.x, left, 0.1) && sorted.some((one) => near(one.x, left, size * 0.35) && Math.abs(one.y - line.y) > size * 0.5 && Math.abs(one.y - line.y) < size * LOOSE && near(spanOf(one, 0.9)[1], right, size * 0.35));
  };

  const rows: Joined[] = [];
  for (const line of sorted) {
    const { size } = line.look;
    let at = 0; // how many letters of the row stand before it
    const before = rows.findLast((row) => {
      const large = Math.max(size, row.look.size);
      const small = Math.min(size, row.look.size) < large * 0.85; // may be raised or lowered
      if (!near(row.y, line.y, large * (small ? 0.5 : 0.1)) || FROM_RIGHT.test(row.text + line.text)) return false;
      const x = line.x - row.x;
      at = row.letters.findLastIndex((letter) => letter.x + letter.width < x + large * 0.3 && letter.x < x) + 1;
      const next = row.letters[at];
      const gap = at ? x - row.letters[at - 1].x - row.letters[at - 1].width : Infinity;
      return gap < large * 0.9 && next ? next.x > x + line.width - large * 0.3 : gap < large * 0.9 || (gap < large * 1.8 && isStretched(row, line));
    });
    if (!before) {
      rows.push({ ...line, letters: [...line.letters], right: line.x + line.width });
      continue;
    }
    const large = Math.max(size, before.look.size);
    const [last, next] = [before.letters[at - 1], before.letters[at]];
    const start = line.x - before.x;
    const blank = (gap: number, a: string, b: string) => (gap > large * 0.15 && !/\s$/.test(a) && !/^\s/.test(b) ? " " : "");
    const head = before.text.slice(0, last.to) + blank(start - last.x - last.width, before.text.slice(0, last.to), line.text);
    const middle = head + line.text;
    const text = next ? middle + blank(next.x - start - line.width, middle, before.text.slice(next.from)) : middle;
    before.letters = [...before.letters.slice(0, at), ...follow(line.letters, head.length, start, line.y - before.y), ...(next ? follow(before.letters.slice(at), text.length - next.from, 0, 0) : [])];
    before.text = next ? text + before.text.slice(next.from) : text;
    before.shows = [...before.shows, ...line.shows];
    before.right = Math.max(before.right, line.x + line.width);
    const look = mainLook(before.letters);
    if (look === line.look && before.y !== line.y) {
      for (const letter of before.letters) letter.drop += before.y - line.y; // most of it stands here
      [before.y, before.space] = [line.y, line.space];
    }
    before.look = look;
  }
  for (const row of rows) {
    row.width = Math.max(0, ...row.letters.map(({ x, width, space }) => (space ? 0 : x + width))); // without the space at its end
    row.right = row.x + row.width;
    row.rows = [{ from: 0, to: row.text.length, x: 0, step: 0 }];
  }
  return rows.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Finds the paragraphs on a page, so that their text can flow when it's changed. Rows that may not belong together stay on their own. */
export function paragraphsOf({ lines, cells, shows, rules }: PageText): Line[] {
  const rows = joinRows(lines);
  const rowOf = new Map(rows.flatMap((row) => row.shows.map((show) => [show, row] as const)));
  for (const row of rows) [row.alone, row.most] = [!FROM_RIGHT.test(row.text) && !isEntry(row), Infinity];
  for (const { box: { x, y, w, h }, piece, text } of cells) {
    if (piece === undefined || !text.trim()) continue;
    const own = rowOf.get(shows[piece] ?? -1);
    for (const row of rows) {
      const { size } = row.look;
      if (row === own || y + h < row.y - size * 0.7 || y > row.y + size * 0.1) continue;
      if (x > row.right - size * 0.3) row.most = Math.min(row.most!, x - row.x - size * 0.5);
      if (x < row.right + size && x + w > row.x - size) row.alone = false;
    }
  }

  const above = rows.map((row, i) => rows.slice(0, i).findLast((other) => over(other, row) && row.y - other.y > row.look.size * 0.5));
  const divided = (a: Joined, b: Joined) => rules.some(({ x, y, w, h }) => h === 0 && y > a.y && y < b.y - b.look.size * 0.5 && x < Math.min(a.x, b.x) - 1.5 && x + w > Math.max(a.right, b.right) + 1.5); // by a line of a table
  const steps = rows.map((row, i) => {
    const before = above[i];
    if (!before || !before.alone || !row.alone || !near(before.look.size, row.look.size, row.look.size * 0.03) || divided(before, row)) return Infinity;
    const step = (row.y - before.y) / row.look.size;
    return step < LOOSE ? step : Infinity;
  });
  /** The usual distance between rows of this size. */
  const usual = (size: number) => {
    const some = rows.flatMap((row, i) => (near(row.look.size, size, size * 0.03) && steps[i] < Infinity ? [steps[i]] : [])).sort((a, b) => a - b);
    return some[Math.floor(some.length / 10)];
  };

  // Rows that stand close together, such as the lines of an address or a few paragraphs.
  const blocks: Joined[][] = [];
  rows.forEach((row, i) => {
    const block = steps[i] <= usual(row.look.size) * 1.15 ? blocks.find((one) => one.at(-1) === above[i]) : undefined;
    if (block) block.push(row);
    else blocks.push([row]);
  });
  const hyphens = blocks.reduce((sum, block) => sum + block.filter(({ text }, i) => divides(text, block[i + 1]?.text)).length, 0);
  return blocks.flatMap((block) => {
    const paragraphs: { rows: Joined[]; edges: number[] }[] = [];
    block.forEach((row, i) => {
      const last = paragraphs.at(-1);
      const edge = edgeOf(block, i);
      if (last && !ends(block, i - 1, last.rows.length === 1, rows)) (last.rows.push(row), last.edges.push(edge));
      else paragraphs.push({ rows: [row], edges: [edge] });
    });
    return paragraphs.map(({ rows: [first, ...more], edges }) => (more.length ? joined([first, ...more], edges, hyphens > 1) : block.length > 1 ? { ...first, most: Math.min(first.most!, edges[0] - first.x) } : first));
  });
}

/** A row of a table or a table of contents: it has a hole, or dots that lead to the number of a page. */
const isEntry = ({ text, letters, look: { size } }: Line) => /(\s?[._\u00b7\u2026]){5}/.test(text) || letters.some(({ x }, i) => i > 0 && x - letters[i - 1].x - letters[i - 1].width > size * 2);
const divides = (text: string, next = "") => /\p{Ll}[-\u2010]$/u.test(text) && /^\p{Ll}/u.test(next);
/** Beside a picture, the column is narrower than in the rest of the block. Then a row ends at the same edge as its neighbors. */
const isFull = (block: Joined[], i: number) => block.slice(Math.max(0, i - 2), i + 3).filter(({ right }) => near(right, block[i].right, block[i].look.size * 0.3)).length > 2;
const edgeOf = (block: Joined[], i: number) => (isFull(block, i) ? block[i].right : Math.max(...(/^\p{Ll}/u.test(block[i + 1]?.text ?? "") ? block.slice(i, i + 3) : block).map(({ right }) => right)));
const alike = (a: Look, b: Look) => a === b || (a.font === b.font && near(a.size, b.size, a.size * 0.03) && a.color === b.color);

/** Whether a paragraph ends with this row of a block. `isFirst`: it also starts there. */
function ends(block: Joined[], i: number, isFirst: boolean, page: Joined[]) {
  const [row, next] = [block[i], block[i + 1]];
  const { size } = row.look;
  const start = Math.min(...block.map(({ x }) => x));
  const centered = near(middle(row), middle(next), size * 0.2) && !near(row.x, next.x, size * 0.3);
  const flush = near(row.right, next.right, size * 0.2) && !near(row.x, next.x, size * 0.3); // both on the right
  const word = /^\s*\S+/.exec(next.text)![0].length;
  const first = next.letters.reduce((most, { from, x, width }) => (from < word ? Math.max(most, x + width) : most), 0);
  const edge = edgeOf(block, i);
  // Few rows don't tell how wide the text can be. Others on the page that start at the same place, or have the same middle, do.
  const others = block.length < 4 && row.most === Infinity && next.most === Infinity ? page.filter((one) => (centered ? near(middle(one), middle(row), size * 0.3) : near(one.x, row.x, size * 0.3))) : [];
  const room = Math.max(centered || flush ? edge - start : edge - row.x, ...(flush ? [] : others.map(({ width }) => width)));
  return (
    (!alike(row.look, next.look) && !alike(row.letters.at(-1)!.look, next.letters[0].look)) ||
    (!isFull(block, i) && row.width + size * 0.25 + first < room) || // the next word had room, so the row was meant to end
    Math.min(edge - start, row.width) < size * 8 || // an address, a list of names
    (next.y - row.y > size * 1.8 && block.length < 5 && !isFull(block, i) && !/^\p{Ll}/u.test(next.text)) || // a few lines that stand far apart
    LISTED.test(next.text) ||
    (/^\d/.test(next.text) && next.letters[0].drop < -size * 0.15) || // a footnote
    (!centered && !flush && !LISTED.test(row.text) && next.x > row.x + size) ||
    (!centered && !flush && !isFirst && !near(row.x, next.x, size * 0.35)) // only a first row can start elsewhere
  );
}

/** One text of several rows. */
function joined(rows: Joined[], edges: number[], hyphened: boolean): Line {
  const edge = Math.max(...edges);
  const look = mainLook(rows.flatMap(({ letters }) => letters));
  const { size } = look;
  const x = Math.min(...rows.map((row) => row.x));
  const evenly = (values: number[]) => Math.max(...values) - Math.min(...values) < size * 0.35;
  const gapsIn = ({ letters, text }: Line) => letters.slice(1).flatMap((letter, i) => (/\s/.test(text.slice(letters[i].from, letter.from + 1)) && !letter.space ? [letter.x - (letters[i].space ? letters[i].x : letters[i].x + letters[i].width)] : []));
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const last = gapsIn(rows.at(-1)!);
  const natural = last.length > 2 ? mean(last) : (look.known.get(" ")?.width ?? 0) * size * look.stretch || Math.min(...rows.map(({ space }) => space));

  const [lefts, rights] = [rows.map((row) => row.x), rows.map(({ right }) => right)];
  const stretched = gapsIn(rows[0]).length > 1 && !near(mean(gapsIn(rows[0])), natural, natural * 0.08);
  const align: Align =
    evenly(lefts.slice(1)) && rights.slice(0, -1).every((right, i) => near(right, edges[i], size * 0.35)) && (rows.length > 3 || stretched) && near(lefts[0], lefts[1], size * 5) ? "justify"
    : evenly(rows.map(middle)) && !evenly(lefts) ? "center"
    : evenly(rights) && !evenly(lefts) ? "right"
    : "left";

  let text = "";
  let letters: Placed[] = [];
  const list: Row[] = [];
  let end = 0; // where the next row starts on the one long row
  rows.forEach((row, i) => {
    const from = text.length;
    letters = [...letters, ...follow(row.letters, from, end, 0)];
    text += row.text;
    const next = rows[i + 1];
    end = letters.reduce((most, { x, width }) => Math.max(most, x + width), 0);
    if (next && hyphened && divides(row.text, next.text)) {
      text = text.slice(0, -1) + SOFT;
      end = letters.at(-1)!.x; // the hyphen isn't there when the word isn't divided
    } else if (next && !divides(row.text, next.text) && !/\s$/.test(row.text) && !(NO_SPACES.test(row.text.at(-1)!) && NO_SPACES.test(next.text[0]))) {
      text += " ";
      end += natural;
    }
    list.push({ from, to: text.length, x: row.x - x, step: i ? row.y - rows[i - 1].y : 0, room: edges[i] < edge - size * 3 ? edges[i] - x : undefined });
  });
  const steps = list.slice(1).map(({ step }) => step).sort((a, b) => a - b);
  return { shows: rows.flatMap(({ shows }) => shows), text, letters, rows: list, look, x, y: rows[0].y, width: (align === "left" ? Math.max(edge, ...rights) : Math.max(...rights)) - x, space: natural, leading: steps[steps.length >> 1] / size, align };
}
