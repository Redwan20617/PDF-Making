import { digits } from "./bangla";
import type { Box } from "./editor";
import { shortName, ticks, type FieldType } from "./form";
import { labelFor, type Words } from "./labels";

/** A place on a page that waits for an answer. */
export type Blank = Box & { type: FieldType; name: string; /** For a circle: what it stands for. */ choice: string; multiline?: boolean; /** One box for each letter. */ cells?: number };

type Picture = { data: Uint8ClampedArray; width: number; height: number };
type Room = { left: number; top: number; right: number; bottom: number; area: number; shade: number };

const DATE = /\b(date|dated|dob|d\.o\.b|birth ?day)\b|তারিখ|জন্মদিন/i;
const SIGNATURE = /\b(signature|sign(ed)?( here| by)?)\b|স্বাক্ষর|সাক্ষর|দস্তখত/i;
const CHOICE = "Choice"; // the name of circles without words
const MOST = 300; // on one page: more isn't a form

/**
 * Finds the blanks of a form by its picture, so it works for scans too: boxes, cells of tables, circles, and lines or dots to write on.
 * `scale` is how many pixels a point is. The words of the page only help to name the blanks.
 */
export function findBlanks({ data, width, height }: Picture, scale: number, all: Words[]): Blank[] {
  const pt = (points: number) => points * scale;
  const light = new Uint8Array(width * height);
  const counts = new Uint32Array(256);
  for (let i = 0; i < light.length; i++) counts[(light[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8)]++;
  const paper = Math.max(128, counts.indexOf(Math.max(...counts.subarray(128))));
  // 0 is ink, 1 is paper, and 2 is a light color, such as that of a box to fill in. The paper of a scan has many shades itself.
  const kind = light.map((value) => (value < paper - 28 ? 0 : value < paper - 5 && all.length ? 2 : 1));

  /** How much ink there is between two corners, counted in pixels. */
  function inkIn(left: number, top: number, right: number, bottom: number) {
    let ink = 0;
    for (let y = Math.max(0, Math.round(top)); y < Math.min(height, bottom); y++) for (let x = Math.max(0, Math.round(left)); x < Math.min(width, right); x++) if (!kind[y * width + x]) ink++;
    return ink;
  }
  // Some files have words that can't be seen, such as under a white box.
  const words = all.filter(({ box: { x, y, w, h } }) => inkIn(pt(x), pt(y), pt(x + w), pt(y + h)) > pt(w) * pt(h) * 0.02);
  const toBox = (left: number, top: number, right: number, bottom: number): Box => ({ x: left / scale, y: top / scale, w: (right - left) / scale, h: (bottom - top) / scale });

  // ---- Closed shapes: areas of one color that don't reach the edge of the page ----

  const rooms: Room[] = [];
  const seen = new Uint8Array(kind.length);
  const queue = new Int32Array(kind.length);
  for (let start = 0; start < kind.length; start++) {
    if (seen[start] || !kind[start]) continue;
    const room: Room = { left: width, top: height, right: 0, bottom: 0, area: 0, shade: kind[start] };
    let [head, tail] = [0, 0];
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const at = queue[head++];
      const [x, y] = [at % width, (at / width) | 0];
      room.left = Math.min(room.left, x);
      room.right = Math.max(room.right, x + 1);
      room.top = Math.min(room.top, y);
      room.bottom = Math.max(room.bottom, y + 1);
      for (const [next, inside] of [[at - 1, x > 0], [at + 1, x < width - 1], [at - width, y > 0], [at + width, y < height - 1]] as const) {
        if (inside && !seen[next] && kind[next] === room.shade) {
          seen[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    room.area = tail;
    if (room.left > 0 && room.top > 0 && room.right < width && room.bottom < height && room.right - room.left >= pt(5) && room.bottom - room.top >= pt(5)) rooms.push(room);
  }

  const wide = (room: Room) => room.right - room.left;
  const high = (room: Room) => room.bottom - room.top;
  const fullness = (room: Room) => room.area / (wide(room) * high(room));
  const inside = (a: Room, b: Room) => a !== b && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
  const wordsAt = (room: Room) => words.filter(({ box: { x, y, w, h } }) => pt(x + w / 2) > room.left && pt(x + w / 2) < room.right && pt(y + h / 2) > room.top && pt(y + h / 2) < room.bottom);

  /** Nothing in it, apart from the specks of a scan. */
  const empty = (room: Room) => {
    const edge = Math.min(pt(3), wide(room) * 0.2, high(room) * 0.2); // lines of a scan can be a bit slanted
    return inkIn(room.left + edge, room.top + edge, room.right - edge, room.bottom - edge) <= wide(room) * high(room) * 0.002;
  };
  const boxes = rooms.filter((room) => fullness(room) > 0.9 && empty(room) && high(room) < height * 0.6 && wide(room) < width * 0.94);
  // The soft edge of a small circle isn't part of it, so it fills less of its box than a real one. The inside of a letter O isn't a circle to choose.
  const circles = rooms.filter((room) => Math.abs(fullness(room) - 0.755) < 0.095 && Math.abs(wide(room) / high(room) - 1) < 0.15 && wide(room) < pt(24) && !wordsAt(room).some(({ text }) => /[\p{L}\p{N}]/u.test(text)));
  const small = boxes.filter((room) => wide(room) < pt(24) && high(room) < pt(24) && Math.abs(wide(room) / high(room) - 1) < 0.25);

  const found: Blank[] = [];
  const add = (type: FieldType, box: Box, more: Partial<Blank> = {}) => void found.push({ type, name: "", choice: "", ...box, ...more });

  // Three or more equal boxes side by side are for one letter each, unless they're part of a table.
  const used = new Set<Room>();
  const beside = (a: Room, b: Room) => Math.abs(a.top - b.top) < pt(1.5) && Math.abs(a.bottom - b.bottom) < pt(1.5) && Math.abs(wide(a) - wide(b)) < pt(2.5) && b.left - a.right >= 0 && b.left - a.right < pt(3);
  const narrow = boxes.filter((room) => wide(room) < pt(30) && high(room) < pt(36) && wide(room) / high(room) > 0.5 && wide(room) / high(room) < 1.8);
  for (const first of narrow) {
    if (used.has(first) || narrow.some((room) => beside(room, first))) continue;
    const row = [first];
    for (let next: Room | undefined = first; next; ) {
      next = narrow.find((room) => beside(row.at(-1)!, room));
      if (next) row.push(next);
    }
    const stacked = narrow.some((room) => !row.includes(room) && Math.abs(room.left - first.left) < pt(2) && Math.min(Math.abs(room.top - first.bottom), Math.abs(first.top - room.bottom)) < pt(3));
    if (row.length < 3 || stacked) continue;
    row.forEach((room) => used.add(room));
    add("text", toBox(first.left - 1, first.top - 1, row.at(-1)!.right + 1, first.bottom + 1), { cells: row.length });
  }

  for (const room of small) if (!used.has(room)) add("check", toBox(room.left - 1, room.top - 1, room.right + 1, room.bottom + 1));
  for (const room of circles) add("radio", toBox(room.left - 1, room.top - 1, room.right + 1, room.bottom + 1));
  const cells = boxes.filter((room) => !used.has(room) && !small.includes(room) && high(room) >= pt(8) && wide(room) >= pt(16));
  for (const room of cells) add("text", toBox(room.left + 1, room.top + 1, room.right - 1, room.bottom - 1), { multiline: high(room) > pt(34) });

  // A cell with its question inside: the answer goes below it, or beside it.
  for (const room of rooms) {
    if (room.shade !== 1 || boxes.includes(room) || circles.includes(room) || high(room) < pt(12) || wide(room) < pt(60) || high(room) > height * 0.45 || fullness(room) < 0.6) continue;
    if (rooms.some((other) => inside(other, room) && (boxes.includes(other) || circles.includes(other)))) continue;
    if (cells.some((other) => Math.abs(other.left - room.right) < pt(4) && Math.min(other.bottom, room.bottom) - Math.max(other.top, room.top) > high(room) * 0.6)) continue; // the answer goes in the next cell
    let [last, end, first] = [room.top, room.left, room.bottom];
    for (let y = room.top + 2; y < room.bottom - 2; y++) {
      for (let x = room.left + 2; x < room.right - 2; x++) {
        if (kind[y * width + x]) continue;
        last = y + 1;
        first = Math.min(first, y);
        end = Math.max(end, x + 1);
      }
    }
    const text = wordsAt(room).map((one) => one.text).join(" ").trim();
    const below = room.bottom - last;
    if (below >= pt(11) && last - room.top < high(room) * 0.6 && first - room.top < pt(9)) add("text", toBox(room.left + 1, last + pt(1), room.right - 1, room.bottom - 1), { multiline: below > pt(34) });
    else if (/[:：]$/.test(text) && last - first < pt(16) && room.right - end > pt(40)) add("text", toBox(end + pt(3), room.top + 1, room.right - 1, room.bottom - 1));
  }

  // ---- Lines, dots and underscores to write on ----

  type Line = { left: number; right: number; y: number; /** Its lowest point, for one that is slanted. */ low: number; free: number; sure: boolean };
  const lines: Line[] = [];
  const thin = new Uint8Array(kind.length); // the middle of every thin piece of ink with nothing above it
  const covered = new Uint8Array(kind.length); // the middle of the others
  const ink = kind.map((value) => (value ? 0 : 1));
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) {
      if (kind[y * width + x]) continue;
      const top = y;
      while (y < height && !kind[y * width + x]) y++;
      const at = ((top + y) >> 1) * width + x;
      if (y - top <= pt(3.2) && top - last > pt(9)) thin[at] = 1;
      else covered[at] = 1;
      last = y;
    }
  }
  /** The row of the ink at x, if it goes on from the row beside it. Lines of a scan can drift up or down. */
  const goesOn = (map: Uint8Array, x: number, y: number) => [y, y - 1, y + 1].find((row) => row >= 0 && row < height && map[row * width + x]);
  /** Follows a line from a point to one side: how far it goes, over gaps between dots, until there's something above it. */
  function follow(x: number, y: number, step: 1 | -1) {
    let end = x;
    for (let at = x + step; at >= 0 && at < width && Math.abs(at - end) <= pt(4); at += step) {
      const row = goesOn(thin, at, y);
      if (row !== undefined) [end, y] = [at, row];
      else if (goesOn(covered, at, y) !== undefined) break;
    }
    return { end, y };
  }
  const passed = new Uint8Array(kind.length);
  for (let at = Math.ceil(pt(9)) * width; at < kind.length; at++) {
    if (!thin[at] || passed[at]) continue;
    const [x, y] = [at % width, (at / width) | 0];
    const [from, to] = [follow(x, y, -1), follow(x, y, 1)];
    for (let row = Math.max(0, Math.min(from.y, to.y, y) - 1); row <= Math.min(height - 1, Math.max(from.y, to.y, y) + 1); row++) passed.fill(1, row * width + from.end, row * width + to.end + 1);
    if (to.end - from.end > pt(30)) lines.push({ left: from.end, right: to.end + 1, y: Math.min(from.y, to.y), low: Math.max(from.y, to.y), free: 0, sure: false });
  }
  /** Whether a line goes up or down from the end of the line that this is part of, as at the corner of a box. */
  const corner = (x: number, y: number, step: 1 | -1, up: boolean) => {
    for (let next = goesOn(ink, x, y); next !== undefined && x > 0 && x < width - 1; next = goesOn(ink, x, y)) [x, y] = [x + step, next];
    for (let at = Math.round(x - pt(2)); at <= x + pt(2); at++) if (inkIn(at, up ? y - pt(8) : y, at + 1, up ? y : y + pt(8)) > pt(8) * 0.85) return true;
    return false;
  };
  /** How much of the width between two points has ink in the rows around y. */
  const share = (left: number, right: number, top: number, bottom: number) => {
    let columns = 0;
    for (let x = Math.round(left); x < right; x++) if (inkIn(x, top, x + 1, bottom)) columns++;
    return columns / Math.max(1, Math.round(right - left));
  };
  const open = lines.filter((line) => {
    const { left, right, y, low } = line;
    if ([true, false].some((up) => corner(left, y, -1, up) && corner(right - 1, y, 1, up))) return false; // the bottom or the top of a box
    if (share(left - pt(12), left - pt(1.5), y - 1, y + 2) > 0.9) return false; // goes on below the words before it, so it's a border
    // The tops of letters go on right below. Words under a line leave a gap.
    if (![1, 1.5, 2, 2.5, 3, 3.5].some((below) => share(left, right, low + pt(below), low + pt(below) + 1) < 0.02)) return false;
    let top = y - Math.ceil(pt(1.6)); // half of the thickest line or dot
    while (top > y - pt(32) && inkIn(left + 2, top - 1, right - 2, top) <= 1) top--;
    line.free = y - top - 2;
    const before = inkIn(left - pt(70), y - pt(10), left - 1, y + 1) > 0;
    const caption = inkIn(left, low + pt(2), right, y + pt(14)) > 0 && !inkIn(right + pt(3), low + pt(2), right + pt(25), y + pt(14)) && !inkIn(left - pt(25), low + pt(2), left - pt(3), y + pt(14));
    const number = words.some(({ text, box }) => /^[\d\s]+$/.test(text) && Math.abs(pt(box.x) - right) < pt(8) && Math.abs(pt(box.y + box.h) - y) < pt(6)); // a table of contents
    line.sure = !number && (before || (caption && right - left < width * 0.55));
    return line.free >= pt(8.5) && !number;
  });
  const follows = (a: Line, b: Line) => Math.abs(a.right - b.right) < pt(10) && b.y - a.y > pt(12) && b.y - a.y < pt(42);
  for (const line of open) line.sure ||= open.some((above) => above.sure && follows(above, line)); // more room for the same answer
  for (const line of open) line.sure ||= open.filter((other) => Math.abs(other.left - line.left) < pt(4) && Math.abs(other.right - line.right) < pt(4)).length > 2; // lined paper
  for (const { left, right, y, free, sure } of open) {
    const box = toBox(left, y - Math.min(free, pt(18)), right, y - 1);
    if (sure && !found.some((one) => Math.min(one.x + one.w, box.x + box.w) - Math.max(one.x, box.x) > box.w * 0.3 && Math.min(one.y + one.h, box.y + box.h) - Math.max(one.y, box.y) > box.h * 0.3)) add("text", box);
  }

  // ---- What they're for ----

  // In the order people read them.
  found.sort((a, b) => (Math.abs(a.y + a.h - b.y - b.h) > 6 ? a.y + a.h - b.y - b.h : a.x - b.x));
  const taken = found.map((one) => ({ ...one, ticks: ticks(one.type) }));
  const under = (box: Box) => words.find(({ box: at }) => at.x + at.w / 2 > box.x && at.x + at.w / 2 < box.x + box.w && at.y > box.y + box.h - 2 && at.y < box.y + box.h + 13);
  const isCell = (one: Blank) => cells.some((room) => Math.abs(room.left / scale - one.x) < 2 && Math.abs(room.top / scale - one.y) < 2);
  /** The words over a column of empty cells. */
  const heading = (box: Box) => {
    let top = box;
    for (let next: Box | undefined = box; next; ) {
      next = found.find((one) => isCell(one) && one.x < top.x + 4 && one.x + one.w > top.x + top.w - 4 && Math.abs(one.y + one.h - top.y) < 6 && one.y < top.y);
      top = next ?? top;
    }
    return words.filter(({ box: at }) => at.y + at.h < top.y + 2 && top.y - at.y - at.h < 20 && at.x + at.w / 2 > box.x && at.x + at.w / 2 < box.x + box.w).sort((a, b) => b.box.y - a.box.y)[0];
  };
  for (const one of found) {
    const label = labelFor(one, words, ticks(one.type), taken);
    if (one.type === "radio") {
      // Circles beside or below each other belong together.
      const mate = found.find((other) => other.type === "radio" && other.name && ((Math.abs(other.y - one.y) < 4 && Math.abs(other.x - one.x) < 200) || (Math.abs(other.x - one.x) < 4 && Math.abs(other.y - one.y) < 40)));
      one.choice = shortName(label ?? "");
      one.name = mate?.name ?? (shortName(labelFor(one, words, false, taken) ?? "") || `${CHOICE} ${digits(found.filter((other) => other.name.startsWith(`${CHOICE} `)).length + 1)}`);
      continue;
    }
    const row = isCell(one) ? words.filter(({ box: at }) => at.x + at.w < one.x + 2 && at.y + at.h / 2 > one.y && at.y + at.h / 2 < one.y + one.h).sort((a, b) => b.box.x - a.box.x)[0] : undefined;
    const column = isCell(one) ? heading(one) : undefined;
    const middle = pt(one.y + one.h / 2);
    const joined = rooms.some((room) => Math.abs(room.right - pt(one.x)) < pt(4) && room.top < middle && room.bottom > middle); // to the cell with those words
    const table = row && column && found.some((other) => other !== one && isCell(other) && Math.abs(other.y - one.y) < 2 && Math.abs(other.x - one.x) > 2);
    one.name = shortName((table ? `${row.text} ${column.text}` : (label ?? (joined ? row?.text : undefined) ?? under(one)?.text ?? column?.text ?? "")).replace(/[:*…]/g, " "));
    if (one.type !== "text" || one.cells) continue;
    if (SIGNATURE.test(one.name)) one.type = "signature";
    else if (DATE.test(one.name) && one.w > 45) one.type = "date";
    if (one.type !== "text") one.multiline = false;
  }
  return found.slice(0, MOST);
}
