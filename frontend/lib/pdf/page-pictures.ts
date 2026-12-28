import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream, type PDFPage } from "@cantoo/pdf-lib";
import { apply, times, type Box, type Draft, type Matrix, type PictureChange, type Point } from "@/lib/editor";
import { commandsOf, join, readContents, swap, withoutShows, wordAt, writeContents } from "./content";
import { embedPhoto } from "./from-images";
import { nameFor, viewOf } from "./stamp";

/** A picture that's part of the page: its number, and where it shows. */
export type PagePicture = { n: number; box: Box };
/** What's done to a page's own contents. */
export type Changes = { removed?: Draft["removed"][number]; pictures?: PictureChange[] };

type Edges = [left: number, bottom: number, right: number, top: number];
type Span = { start: number; end: number };
/** The commands that draw it and nothing else, and what they're measured in. `marks` are those among them that only say what it is, for example to people who can't see it. */
type Drawn = Span & { base: Matrix; edges: Edges; marks: Span[] };

const SMALLEST = 8; // points. Files draw dots, lines and shadows with smaller ones
const name = PDFName.of;
const EVERYWHERE: Edges = [-Infinity, -Infinity, Infinity, Infinity];
const PAINTS = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "sh", "Do", "BI", "Tj", "TJ", "'", '"']);
const ENDS_PATH = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "n"]);

const inverse = ([a, b, c, d, e, f]: Matrix): Matrix => {
  const size = a * d - b * c;
  return [d / size, -b / size, -c / size, a / size, (c * f - d * e) / size, (b * e - a * f) / size];
};
const corners = ([left, bottom, right, top]: Edges): Point[] => [[left, bottom], [right, bottom], [left, top], [right, top]];
const around = (points: Point[]): Edges => [Math.min(...points.map(([x]) => x)), Math.min(...points.map(([, y]) => y)), Math.max(...points.map(([x]) => x)), Math.max(...points.map(([, y]) => y))];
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
  const matrix = (numbers(drawing.dict.lookup(name("Matrix"))) ?? [1, 0, 0, 1, 0, 0]) as Matrix;
  return corners(box as Edges).map((point) => apply(matrix, point));
}

/** Every picture that a page's own commands draw, in order. */
function drawnOn(page: PDFPage, bytes: Uint8Array) {
  type Level = { start: number; matrix: Matrix; clip: Edges; marks: number; paints: number; picture?: Drawn };
  const found: Drawn[] = [];
  const levels: Level[] = [];
  const marks: Span[] = [];
  let [matrix, clip, path, clips]: [Matrix, Edges, Point[], boolean] = [[1, 0, 0, 1, 0, 0], EVERYWHERE, [], false];
  for (const { start, end, operator, operands } of commandsOf(bytes)) {
    const numbers = () => operands.map((operand) => Number(wordAt(bytes, operand)));
    const level = levels.at(-1);
    if (PAINTS.has(operator)) {
      const corners = operator === "BI" ? ([[0, 0], [1, 0], [0, 1], [1, 1]] as Point[]) : operator === "Do" && operands[0] ? shapeOf(page, wordAt(bytes, operands[0]).slice(1)) : undefined;
      const picture = corners && { start, end, base: matrix, marks: [], edges: overlap(clip, around(corners.map((point) => apply(matrix, point)))) };
      if (picture) found.push(picture);
      if (level) [level.paints, level.picture] = [level.paints + 1, picture];
    }
    if (operator === "q") levels.push({ start, matrix, clip, marks: marks.length, paints: 0 });
    else if (operator === "Q" && level) {
      levels.pop();
      [matrix, clip] = [level.matrix, level.clip];
      // A block that draws one picture belongs to it, with everything that's set for it there, such as what's cut off.
      if (level.paints === 1 && level.picture) Object.assign(level.picture, { start: level.start, end, base: matrix, marks: marks.slice(level.marks) });
      const outer = levels.at(-1);
      if (outer) [outer.paints, outer.picture] = [outer.paints + level.paints, level.picture ?? outer.picture];
    } else if (operator === "cm") matrix = times(matrix, numbers() as Matrix);
    else if (["BMC", "BDC", "EMC"].includes(operator)) marks.push({ start, end });
    else if (operator === "re") {
      const [x, y, w, h] = numbers();
      path.push(...corners([x, y, x + w, y + h]).map((point) => apply(matrix, point)));
    } else if (["m", "l", "c", "v", "y"].includes(operator)) {
      const all = numbers();
      for (let i = 0; i + 1 < all.length; i += 2) path.push(apply(matrix, [all[i], all[i + 1]]));
    } else if (operator === "W" || operator === "W*") clips = true;
    else if (ENDS_PATH.has(operator)) {
      if (clips) clip = overlap(clip, around(path));
      [path, clips] = [[], false];
    }
  }
  return found;
}

/** The pictures of a page that can be changed, as the visitor sees them. */
export function picturesOf(page: PDFPage): PagePicture[] {
  const { width, height, matrix } = viewOf(page);
  const back = inverse(matrix);
  return drawnOn(page, readContents(page)).flatMap(({ edges, base }, n) => {
    const [left, bottom, right, top] = overlap([0, 0, width, height], around(corners(edges).map((point) => apply(back, point))));
    const seen = right - left >= SMALLEST && top - bottom >= SMALLEST && inverse(base).every(Number.isFinite);
    return seen ? [{ n, box: { x: left, y: height - top, w: right - left, h: top - bottom } }] : [];
  });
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

/** Takes words out of a page, and moves, replaces or takes out its pictures. Everything else stays in its order. */
export async function changeContents(page: PDFPage, { removed, pictures }: Changes) {
  const before = readContents(page);
  let bytes = before;
  if (removed?.length) bytes = withoutShows(bytes, page.doc.context, new Map(removed));
  if (pictures?.length) {
    const drawn = drawnOn(page, bytes);
    const swaps = new Map<number, { end: number; by: Uint8Array }>();
    for (const { n, items } of pictures) {
      const { start, end, base, marks } = drawn[n];
      const parts: (string | Uint8Array)[] = [];
      let commands = bytes.slice(start, end);
      let kept = false;
      for (const { file, was, turn, x, y, w, h } of items) {
        const { height, matrix: view } = viewOf(page, turn);
        const cm = (matrix: Matrix) => `q ${times(inverse(base), matrix).map((value) => Math.round(value * 1e6) / 1e6).join(" ")} cm `;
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
      swaps.set(start, { end, by: join(parts.map((part) => (typeof part === "string" ? new TextEncoder().encode(part) : part))) });
    }
    bytes = swap(bytes, swaps);
    forget(page, before, bytes);
  }
  writeContents(page, bytes);
  page.node.delete(name("Thumb")); // a small picture of how it was
}
