import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream, type PDFPage } from "@cantoo/pdf-lib";
import { apply, times, type Box, type Draft, type Matrix, type PictureChange, type Point } from "@/lib/editor";
import { downAt, downBy, type Part, type Push } from "@/lib/flow";
import { commandsOf, join, readContents, swap, withoutShows, wordAt, writeContents } from "./content";
import { embedPhoto } from "./from-images";
import { nameFor, viewOf } from "./stamp";

/** A picture that's part of the page: its number, and where it shows. */
export type PagePicture = { n: number; box: Box };
/** What's done to a page's own contents. */
export type Changes = { removed?: Draft["removed"][number]; pictures?: PictureChange[]; pushes?: Push[] };

type Edges = [left: number, bottom: number, right: number, top: number];
type Span = { start: number; end: number };
/** The commands that draw it and nothing else, and what they're measured in. `marks` are those among them that only say what it is, for example to people who can't see it. */
type Drawn = Span & { base: Matrix; edges: Edges; marks: Span[] };

/** Something else that's drawn, and the commands that do it. */
type Inked = Span & Omit<Part, "box"> & { base: Matrix; edges: Edges };
/** A command that writes text: what its letters are measured in, how high and wide they stand, and the clip that cuts them off. */
type Written = Span & { operator: string; operands: Span[]; base: Matrix; size: number; wide: number; rise: number; within?: number };

const SMALLEST = 8; // points. Files draw dots, lines and shadows with smaller ones
const name = PDFName.of;
const EVERYWHERE: Edges = [-Infinity, -Infinity, Infinity, Infinity];
const NOWHERE: Edges = [Infinity, Infinity, -Infinity, -Infinity];
const SAME: Matrix = [1, 0, 0, 1, 0, 0];
const PAINTS = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "sh", "Do", "BI", "Tj", "TJ", "'", '"']);
const ENDS_PATH = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "n"]);

const inverse = ([a, b, c, d, e, f]: Matrix): Matrix => {
  const size = a * d - b * c;
  return [d / size, -b / size, -c / size, a / size, (c * f - d * e) / size, (b * e - a * f) / size];
};
const corners = ([left, bottom, right, top]: Edges): Point[] => [[left, bottom], [right, bottom], [left, top], [right, top]];
const around = (points: Point[]): Edges => [Math.min(...points.map(([x]) => x)), Math.min(...points.map(([, y]) => y)), Math.max(...points.map(([x]) => x)), Math.max(...points.map(([, y]) => y))];
const grown = ([left, bottom, right, top]: Edges, [x, y]: Point): Edges => [Math.min(left, x), Math.min(bottom, y), Math.max(right, x), Math.max(top, y)];
const overlap = (a: Edges, b: Edges): Edges => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/** Where something the commands draw by its name has its corners, in its own measures. Forms, drawn like a small page, count as pictures. */
function shapeOf(page: PDFPage, key: string): Point[] | undefined {
  const drawing = page.node.Resources()?.lookupMaybe(name("XObject"), PDFDict)?.lookup(name(key));
  if (!(drawing instanceof PDFStream)) return;
  const kind = drawing.dict.lookup(name("Subtype"));
  if (kind === name("Image")) return corners([0, 0, 1, 1]);
  const numbers = (list: unknown) => (list instanceof PDFArray ? list.asArray().map((_, i) => list.lookup(i, PDFNumber).asNumber()) : undefined);
  const box = numbers(drawing.dict.lookup(name("BBox")));
  if (kind !== name("Form") || box?.length !== 4) return;
  const matrix = (numbers(drawing.dict.lookup(name("Matrix"))) ?? SAME) as Matrix;
  return corners(box as Edges).map((point) => apply(matrix, point));
}

/** Everything that a page's own commands draw, in order. */
function drawnOn(page: PDFPage, bytes: Uint8Array) {
  type Settings = { matrix: Matrix; clip: Edges; within?: number; size: number; wide: number; rise: number };
  type Level = Settings & { start: number; marks: number; paints: number; picture?: Drawn };
  const [found, parts, shows]: [Drawn[], Inked[], Written[]] = [[], [], []];
  const levels: Level[] = [];
  const marks: Span[] = [];
  let now: Settings = { matrix: SAME, clip: EVERYWHERE, size: 0, wide: 1, rise: 0 };
  let text = SAME;
  let path: { start: number; edges: Edges; last?: Point; straight: boolean } | undefined;
  let clips = false;
  const to = (point: Point, line = true) => {
    const next = apply(now.matrix, point);
    const { last } = path!;
    if (last && !(line && Math.min(Math.abs(last[0] - next[0]), Math.abs(last[1] - next[1])) < 0.5)) path!.straight = false;
    [path!.edges, path!.last] = [grown(path!.edges, next), next];
  };
  for (const { start, end, operator, operands } of commandsOf(bytes)) {
    const numbers = () => operands.map((operand) => Number(wordAt(bytes, operand)));
    const level = levels.at(-1);
    if (PAINTS.has(operator)) {
      const { matrix, clip, within } = now;
      const corners = operator === "BI" ? ([[0, 0], [1, 0], [0, 1], [1, 1]] as Point[]) : operator === "Do" && operands[0] ? shapeOf(page, wordAt(bytes, operands[0]).slice(1)) : undefined;
      const picture = corners && { start, end, base: matrix, marks: [], edges: overlap(clip, around(corners.map((point) => apply(matrix, point)))) };
      if (picture || operator === "sh") parts.push({ start, end, kind: "picture", picture: picture && found.length, base: matrix, edges: picture?.edges ?? clip, within });
      if (picture) found.push(picture);
      if (level) [level.paints, level.picture] = [level.paints + 1, picture];
    }
    if (operator === "q") levels.push({ ...now, start, marks: marks.length, paints: 0 });
    else if (operator === "Q" && level) {
      levels.pop();
      now = level;
      // A block that draws one picture belongs to it, with everything that's set for it there, such as what's cut off.
      if (level.paints === 1 && level.picture) Object.assign(level.picture, { start: level.start, end, base: level.matrix, marks: marks.slice(level.marks) });
      const outer = levels.at(-1);
      if (outer) [outer.paints, outer.picture] = [outer.paints + level.paints, level.picture ?? outer.picture];
    } else if (operator === "cm") now = { ...now, matrix: times(now.matrix, numbers() as Matrix) };
    else if (["BMC", "BDC", "EMC"].includes(operator)) marks.push({ start, end });
    else if (["re", "m", "l", "c", "v", "y"].includes(operator)) {
      path ??= { start, edges: NOWHERE, straight: true };
      const [x, y, w, h, ...rest] = numbers();
      if (operator === "m") path.last = undefined;
      if (operator !== "re") for (const point of [[x, y], [w, h], rest] as Point[]) if (point[1] !== undefined) to(point, operator !== "c" && operator !== "v" && operator !== "y");
      if (operator === "re") {
        path.last = undefined;
        for (const point of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as Point[]) to(point);
        path.last = undefined;
      }
    } else if (operator === "W" || operator === "W*") clips = true;
    else if (ENDS_PATH.has(operator)) {
      const { matrix, clip, within } = now;
      const edges = overlap(clip, path?.edges ?? NOWHERE);
      if (clips || (path && operator !== "n")) parts.push({ start: path?.start ?? start, end, kind: clips ? "clip" : "path", straight: path?.straight, base: matrix, edges, within });
      if (clips) now = { ...now, clip: edges, within: parts.length - 1 };
      [path, clips] = [undefined, false];
    } else if (operator === "BT") text = SAME;
    else if (operator === "Tm") text = numbers() as Matrix;
    else if (operator === "Tf") now = { ...now, size: numbers()[1] };
    else if (operator === "Tz") now = { ...now, wide: numbers()[0] / 100 };
    else if (operator === "Ts") now = { ...now, rise: numbers()[0] };
    else if (["Tj", "TJ", "'", '"'].includes(operator) && operands.length) shows.push({ start, end, operator, operands, base: times(now.matrix, text), size: now.size, wide: now.wide, rise: now.rise, within: now.within });
  }
  return { found, parts, shows };
}

/** Where a page shows what lies between these edges. */
function seenOn(page: PDFPage) {
  const { width, height, matrix } = viewOf(page);
  const back = inverse(matrix);
  return (edges: Edges): Box => {
    const [left, bottom, right, top] = overlap([0, 0, width, height], edges[0] === -Infinity ? EVERYWHERE : around(corners(edges).map((point) => apply(back, point))));
    return { x: left, y: height - top, w: right - left, h: top - bottom };
  };
}

/** The pictures of a page that can be changed, as the visitor sees them. */
export function picturesOf(page: PDFPage): PagePicture[] {
  const seen = seenOn(page);
  return drawnOn(page, readContents(page)).found.flatMap(({ edges, base }, n) => {
    const box = seen(edges);
    return box.w >= SMALLEST && box.h >= SMALLEST && inverse(base).every(Number.isFinite) ? [{ n, box }] : [];
  });
}

/** Everything on a page that isn't text, and the clip that cuts off each command that writes text. */
export function partsOf(page: PDFPage): { parts: Part[]; clips: (number | undefined)[] } {
  const seen = seenOn(page);
  const { parts, shows } = drawnOn(page, readContents(page));
  return {
    parts: parts.map(({ edges, kind, picture, straight, within }) => {
      const box = seen(edges);
      return { box: box.w < 0 || box.h < 0 || !(box.w + box.h < Infinity) ? { x: 0, y: -1e4, w: 0, h: 0 } : box, kind, picture, straight, within };
    }),
    clips: shows.map(({ within }) => within),
  };
}

const joined = (parts: (string | Uint8Array)[]) => join(parts.map((part) => (typeof part === "string" ? new TextEncoder().encode(part) : part)));
const write = (value: number) => String(Math.round(value * 1e6) / 1e6);
/** Moves what's below paragraphs that got longer. What was taken out, or is somewhere else already, stays as it is. */
function push(page: PDFPage, bytes: Uint8Array, { removed = [], pictures = [], pushes = [] }: Changes) {
  const { height, matrix: view } = viewOf(page);
  const { found, parts, shows } = drawnOn(page, bytes);
  const linear = ([a, b, c, d]: Matrix): Matrix => [a, b, c, d, 0, 0];
  const down = (by: number, base: Matrix) => apply(inverse(linear(base)), apply(linear(view), [0, -by]));
  const swaps = new Map<number, { end: number; by: Uint8Array }>();
  const put = ({ start, end }: Span, commands: (string | Span)[]) => swaps.set(start, { end, by: joined(commands.map((part) => (typeof part === "string" ? part : bytes.subarray(part.start, part.end)))) });

  const gone = new Set(removed.map(([show]) => show));
  shows.forEach((show, n) => {
    const by = gone.has(n) ? 0 : downBy(pushes, "shows", n);
    const [dx, dy] = down(by, show.base);
    if (!by || !Number.isFinite(dx + dy)) return;
    const { operator, operands, rise, size, wide } = show;
    // Text that leans can't just go lower. shortcut: letters written from top to bottom would go sideways, use their own direction if people miss it.
    const aside = Math.abs(dx) > 0.01 && size * wide ? (dx * 1000) / (size * wide) : 0;
    const before = operator === "'" ? ["T* "] : operator === '"' ? [operands[0], " Tw ", operands[1], " Tc T* "] : [];
    const commands = aside ? [...before, `[${write(-aside)}] TJ `, operands.at(-1)!, ` ${operator === "TJ" ? "TJ" : "Tj"} [${write(aside)}] TJ`] : [show];
    put(show, [`${write(rise + dy)} Ts `, ...commands, ` ${write(rise)} Ts`]);
  });

  const back = inverse(view);
  const changed = pictures.map(({ n }) => found[n]);
  parts.forEach((part, n) => {
    if (changed.some(({ start, end }) => part.start >= start && part.end <= end)) return;
    const stretching = pushes.filter(({ flow }) => flow.tall.has(n));
    let commands: (string | Span)[] = [part];
    if (stretching.length) {
      const place = (point: Point): Point => {
        const y = height - apply(back, apply(part.base, point))[1];
        const [dx, dy] = down(stretching.reduce((sum, { by, flow }) => sum + (y >= flow.cut ? by : 0), 0), part.base);
        return [point[0] + dx, point[1] + dy];
      };
      const own = bytes.subarray(part.start, part.end);
      commands = [...commandsOf(own)].flatMap(({ start, end, operator, operands }) => {
        const all = operands.map((operand) => Number(wordAt(own, operand)));
        if (operator === "re") {
          const [[left, bottom], [right, top]] = [place([all[0], all[1]]), place([all[0] + all[2], all[1] + all[3]])];
          return `${[left, bottom, right - left, top - bottom].map(write).join(" ")} re\n`;
        }
        if (!["m", "l", "c", "v", "y"].includes(operator)) return [{ start: part.start + start, end: part.start + end }, "\n"];
        return `${all.flatMap((_, i) => (i % 2 ? [] : place([all[i], all[i + 1]]))).map(write).join(" ")} ${operator}\n`;
      });
    }
    const by = downBy(pushes, "parts", n);
    const [dx, dy] = down(by, part.base);
    if (!Number.isFinite(dx + dy) || (!by && !stretching.length)) return;
    put(part, by ? [`1 0 0 1 ${write(dx)} ${write(dy)} cm `, ...commands, ` 1 0 0 1 ${write(-dx)} ${write(-dy)} cm`] : commands);
  });
  return swap(bytes, swaps);
}

/** Moves links, form fields and comments along with what they're on. */
function pushNotes(page: PDFPage, pushes: Push[]) {
  const seen = seenOn(page);
  const { matrix: [, , c, d] } = viewOf(page);
  const { node, doc: { context } } = page;
  for (const ref of node.Annots()?.asArray() ?? []) {
    const note = context.lookup(ref);
    const rect = note instanceof PDFDict ? note.lookup(name("Rect")) : undefined;
    if (!(note instanceof PDFDict) || !(rect instanceof PDFArray) || rect.size() !== 4) continue;
    const { x, y, width, height } = rect.asRectangle();
    const box = seen([x, y, x + width, y + height]);
    const by = downAt(pushes, { ...box, y: box.y + Math.min(3, box.h / 4) }); // links are often a bit higher than their words
    if (!by) continue;
    const move = (list: unknown) => {
      if (list instanceof PDFArray) list.asArray().forEach((value, i) => (value instanceof PDFNumber ? list.set(i, PDFNumber.of(value.asNumber() - by * (i % 2 ? d : c))) : move(context.lookup(value))));
    };
    for (const key of ["Rect", "QuadPoints", "L", "Vertices", "CL", "InkList"]) move(note.lookup(name(key)));
  }
}

/** Takes pictures that aren't drawn anymore off the page's list, or they'd stay in the file. */
function forget(page: PDFPage, before: Uint8Array, after: Uint8Array) {
  const used = (bytes: Uint8Array) => new Set([...commandsOf(bytes)].flatMap(({ operator, operands }) => (operator === "Do" && operands[0] ? [wordAt(bytes, operands[0]).slice(1)] : [])));
  const still = used(after);
  const gone = [...used(before)].filter((key) => !still.has(key));
  const [resources, list] = [page.node.Resources()?.clone(), page.node.Resources()?.lookupMaybe(name("XObject"), PDFDict)?.clone()];
  if (!gone.length || !resources || !list) return;
  const borrows = list.keys().some((key) => list.lookup(key) instanceof PDFStream && list.lookup(key, PDFStream).dict.lookup(name("Subtype")) === name("Form") && !list.lookup(key, PDFStream).dict.has(name("Resources")));
  if (borrows) return; // a form that draws with this same list
  for (const key of gone) list.delete(name(key));
  resources.set(name("XObject"), list);
  page.node.set(name("Resources"), resources); // its own, because other pages can share the old one
}

/** Takes words out of a page, makes room for longer ones, and moves, replaces or takes out its pictures. Everything else stays in its order. */
export async function changeContents(page: PDFPage, changes: Changes) {
  const { removed, pictures, pushes } = changes;
  const before = readContents(page);
  let bytes = before;
  if (removed?.length) bytes = withoutShows(bytes, page.doc.context, new Map(removed));
  if (pushes?.length) {
    bytes = push(page, bytes, changes);
    pushNotes(page, pushes);
  }
  if (pictures?.length) {
    const drawn = drawnOn(page, bytes).found;
    const swaps = new Map<number, { end: number; by: Uint8Array }>();
    for (const { n, items } of pictures) {
      const { start, end, base, marks } = drawn[n];
      const parts: (string | Uint8Array)[] = [];
      let commands = bytes.slice(start, end);
      let kept = false;
      for (const { file, was, turn, x, y, w, h } of items) {
        const { height, matrix: view } = viewOf(page, turn);
        const cm = (matrix: Matrix) => `q ${times(inverse(base), matrix).map(write).join(" ")} cm `;
        if (file) {
          const { ref, place } = await embedPhoto(page.doc, file);
          parts.push(`${cm(times(view, times([1, 0, 0, 1, x, height - y - h], place(w, h) as Matrix)))}${nameFor(page, "XObject", ref)} Do Q\n`);
        } else {
          const { box } = was!;
          const [wide, high] = [w / box.w, h / box.h];
          const move: Matrix = [wide, 0, 0, high, x - box.x * wide, height - y - h - (height - box.y - box.h) * high];
          parts.push(cm(times(times(view, move), times(inverse(view), base))), commands, " Q\n");
          kept = true;
          commands = commands.slice();
          for (const mark of marks) commands.fill(32, mark.start - start, mark.end - start); // once is enough, or they wouldn't end where they should
        }
      }
      if (!kept) for (const mark of marks) parts.push(bytes.subarray(mark.start, mark.end), "\n");
      swaps.set(start, { end, by: joined(parts) });
    }
    bytes = swap(bytes, swaps);
    forget(page, before, bytes);
  }
  writeContents(page, bytes);
  page.node.delete(name("Thumb")); // a small picture of how it was
}
