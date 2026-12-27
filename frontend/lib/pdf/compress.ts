import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObjectCopier, PDFRawStream, PDFRef, PDFStream, type PDFObject } from "@cantoo/pdf-lib";
import { jpegOf, stepsAt } from "@/lib/jpeg";
import { commandsOf, readContents, unpacked, wordAt } from "./content";
import { openPdf, type WorkOptions } from "./document";
import { PdfError } from "./error";
import { addPicturePage, packing, sizeOf } from "./pictures";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { qpdf } from "./web";

export type CompressOptions = { level: "light" | "balanced" | "strong" } | { level: "custom"; dpi: number; quality: number } | { level: "target"; target: number };
export type Compressed = {
  blob: Blob;
  /** The page with the largest changed picture, counted from 0. */
  page?: number;
  /** Whether the size asked for was reached. Missing when none was. */
  reached?: boolean;
};

/** Points of a picture for each inch of paper, and the quality of the JPG. Without one, pictures are left alone. */
type Setting = readonly [dpi: number, quality: number] | undefined;
const LEVELS = { light: [220, 88], balanced: [150, 75], strong: [96, 50] } as const;
/** For a chosen size: from the gentlest to the strongest. */
const LADDER: Setting[] = [undefined, [300, 90], [220, 85], [180, 80], [150, 72], [125, 65], [100, 55], [85, 45], [72, 35]];

/** A picture, how large it gets on any page, in inches, and the first page that shows it. */
type Use = { ref: PDFRef; picture: PDFRawStream; width: number; height: number; page: number; /** Whether it says how see-through another one is. */ mask?: boolean };
type Matrix = [number, number, number, number, number, number];

const name = PDFName.of;
const COLORS: Record<string, number> = { DeviceGray: 1, CalGray: 1, DeviceRGB: 3, CalRGB: 3, DeviceCMYK: 4 };
/** A canvas has no place for inks. So these are drawn twice: with the first three as red, green and blue, then with the black one. */
const INKS = ["{pop}", "{4 1 roll pop pop pop dup dup}"];
const numbersIn = (list?: PDFObject) => (list instanceof PDFArray ? list.asArray().map((_, i) => list.lookup(i)).flatMap((value) => (value instanceof PDFNumber ? [value.asNumber()] : [])) : []);
const inside = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j, e * g + f * i + k, e * h + f * j + l];

function usesIn(doc: PDFDocument) {
  const found = new Map<PDFObject, Use>();
  let left = 200_000; // drawings can contain drawings, so a small file could otherwise keep us busy for years
  const note = (ref: PDFObject | undefined, [a, b, c, d]: Matrix, page: number, mask?: boolean) => {
    const picture = ref && doc.context.lookup(ref);
    if (!(ref instanceof PDFRef) || !(picture instanceof PDFRawStream)) return;
    const use = found.get(ref) ?? { ref, picture, width: 0, height: 0, page, mask };
    found.set(ref, { ...use, width: Math.max(use.width, Math.hypot(a, b) / 72), height: Math.max(use.height, Math.hypot(c, d) / 72), mask: use.mask || mask });
    note(picture.dict.get(name("SMask")), [a, b, c, d, 0, 0], page, true);
  };
  const visit = (bytes: Uint8Array, resources: PDFDict | undefined, matrix: Matrix, page: number, depth: number) => {
    const drawings = resources?.lookup(name("XObject"));
    if (!(drawings instanceof PDFDict)) return;
    const saved: Matrix[] = [];
    for (const { operator, operands } of commandsOf(bytes)) {
      if (operator === "q") saved.push(matrix);
      else if (operator === "Q") matrix = saved.pop() ?? matrix;
      else if (operator === "cm") matrix = inside(operands.map((span) => Number(wordAt(bytes, span))) as Matrix, matrix);
      else if (operator === "Do" && operands[0]) {
        if (--left < 0) return;
        const key = name(wordAt(bytes, operands[0]).slice(1));
        const drawing = drawings.lookup(key);
        if (!(drawing instanceof PDFStream)) continue;
        const kind = drawing.dict.lookup(name("Subtype"));
        if (kind === name("Image")) note(drawings.get(key), matrix, page);
        if (kind !== name("Form") || depth > 11) continue;
        const [own, turned] = [drawing.dict.lookup(name("Resources")), numbersIn(drawing.dict.lookup(name("Matrix")))];
        visit(unpacked(drawing), own instanceof PDFDict ? own : resources, turned.length === 6 ? inside(turned as Matrix, matrix) : matrix, page, depth + 1);
      }
    }
  };
  for (const [index, page] of doc.getPages().entries()) {
    const unit = page.node.lookup(name("UserUnit"));
    const size = unit instanceof PDFNumber ? unit.asNumber() : 1;
    try {
      visit(readContents(page), page.node.Resources(), [size, 0, 0, size, 0, 0], index, 0);
    } catch {
      // drawing commands we can't follow: this page's pictures stay as they are, unless another page shows them
    }
  }
  return [...found.values()].filter(({ width, height }) => width && height);
}

/** How many colors each point has: 1, 3, or 4 for the inks of a printer. Nothing when the picture must keep its exact colors. */
function colorsOf({ dict, contents }: PDFRawStream) {
  const photo = packing(dict) === "JPXDecode"; // which can say in the photo itself how its colors are stored
  const bits = dict.lookup(name("BitsPerComponent"));
  if (contents.length < 2048 || String(dict.lookup(name("ImageMask"))) === "true" || !(photo || (bits instanceof PDFNumber && bits.asNumber() === 8))) return undefined;
  const mask = dict.lookup(name("SMask"));
  const clear = dict.lookup(name("SMaskInData"));
  if (dict.lookup(name("Mask")) instanceof PDFArray || dict.has(name("Matte")) || (mask instanceof PDFStream && mask.dict.has(name("Matte"))) || (clear instanceof PDFNumber && clear.asNumber())) return undefined;
  let space = dict.lookup(name("ColorSpace"));
  if (!space && photo) return 3;
  if (space instanceof PDFArray) {
    const profile = space.lookup(0) === name("ICCBased") ? space.lookup(1) : undefined;
    if (profile instanceof PDFStream) return { "1": 1, "3": 3, "4": 4 }[String(profile.dict.lookup(name("N")))];
    space = space.lookup(0);
  }
  return space instanceof PDFName ? COLORS[space.decodeText()] : undefined;
}

const pointsOf = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
function planeOf(points: Uint8ClampedArray, color: number) {
  const plane = new Uint8Array(points.length / 4);
  for (let i = 0; i < plane.length; i++) plane[i] = points[i * 4 + color];
  return plane;
}

/** A smaller version of a picture, or nothing if that isn't worth it. `draw` gives it at the scale it's asked for. */
async function shrink({ picture, width, height, mask }: Use, [dpi, quality]: NonNullable<Setting>, draw: (scale: number) => Promise<HTMLCanvasElement[]>) {
  const [w, h] = sizeOf(picture.dict);
  const needed = Math.max((width * dpi) / w, (height * dpi) / h);
  const scale = needed > 0.85 ? 1 : needed; // not worth softening the picture for less
  if (w * h * scale * scale > MOST_PIXELS || (mask && scale === 1)) return undefined;
  const [canvas, black] = await draw(scale);
  const { width: across, height: down } = canvas;
  try {
    const dict = picture.dict.clone();
    let bytes: Uint8Array;
    dict.set(name("Filter"), name(mask ? "FlateDecode" : "DCTDecode"));
    if (black) {
      const points = pointsOf(canvas);
      bytes = jpegOf([planeOf(points, 0), planeOf(points, 1), planeOf(points, 2), planeOf(pointsOf(black), 0)], across, down, stepsAt(quality));
    } else if (mask || colorsOf(picture) === 1) {
      const gray = planeOf(pointsOf(canvas), 0);
      // As a JPG, soft edges would get a halo.
      bytes = mask ? new Uint8Array(await new Response(new Blob([gray]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer()) : jpegOf([gray], across, down, stepsAt(quality));
      dict.set(name("ColorSpace"), name("DeviceGray"));
    } else {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality / 100));
      if (blob?.type !== "image/jpeg") return undefined;
      bytes = new Uint8Array(await blob.arrayBuffer());
      dict.set(name("ColorSpace"), name("DeviceRGB"));
    }
    if (bytes.length > picture.contents.length * 0.9) return undefined;
    for (const old of ["DecodeParms", "Decode", "Alternates"]) dict.delete(name(old));
    for (const [key, value] of Object.entries({ Width: across, Height: down, BitsPerComponent: 8 })) dict.set(name(key), PDFNumber.of(value));
    return PDFRawStream.of(dict, bytes);
  } finally {
    for (const used of [canvas, black]) if (used) used.width = used.height = 0; // Safari keeps the memory otherwise
  }
}

/** Draws pages of both files and compares them, so that a color mistake can't reach the visitor. */
async function looksTheSame(before: Blob, after: Blob, signal: AbortSignal) {
  const PARTS = 40;
  const open = await Promise.all([openForDrawing(before), openForDrawing(after)]);
  /** The average color of each small part of a page. */
  const look = async (doc: (typeof open)[0]["doc"], index: number) => {
    const canvas = await drawPage(doc, index, (width, height) => 480 / Math.max(width, height));
    const { width, height } = canvas;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
    const [sums, counts] = [new Float64Array(PARTS * PARTS * 3), new Float64Array(PARTS * PARTS)];
    for (let i = 0; i < width * height; i++) {
      const part = Math.floor((Math.floor(i / width) * PARTS) / height) * PARTS + Math.floor(((i % width) * PARTS) / width);
      counts[part]++;
      for (let color = 0; color < 3; color++) sums[part * 3 + color] += data[i * 4 + color];
    }
    return sums.map((sum, i) => sum / (counts[Math.floor(i / 3)] || 1));
  };
  try {
    const [{ doc: old }, { doc: made }] = open;
    if (old.numPages !== made.numPages) return false;
    const most = Math.min(old.numPages, 24);
    const stop = performance.now() + 30_000;
    for (const index of new Set(Array.from({ length: most }, (_, i) => Math.round((i * (old.numPages - 1)) / Math.max(1, most - 1))))) {
      signal.throwIfAborted();
      if (performance.now() > stop) break;
      const first = await look(old, index).catch(() => undefined);
      const second = first && (await look(made, index).catch(() => undefined));
      if (first && !second?.every((value, i) => Math.abs(value - first[i]) <= 40)) return false; // a page that couldn't be drawn before tells nothing
    }
    return true;
  } finally {
    open.forEach(({ close }) => close());
  }
}

/** Makes a PDF smaller. Pictures get the detail that their size on the page needs. Everything else stays: text, links, bookmarks, form fields. */
export async function compressPdf(file: File, options: CompressOptions, { signal, onProgress }: Required<WorkOptions>): Promise<Compressed> {
  onProgress({ label: "Reading your PDF" });
  const doc = await openPdf(file);
  const uses = usesIn(doc).filter(({ picture }) => colorsOf(picture));
  for (const { node } of doc.getPages()) for (const key of ["PieceInfo", "Thumb"]) node.delete(name(key)); // an editor's private notes, and old previews
  const sheets = await PDFDocument.create();
  const copier = PDFObjectCopier.for(doc.context, sheets.context);
  const inks = INKS.map((sum) => doc.context.register(doc.context.stream(sum, { FunctionType: 4, Domain: [0, 1, 0, 1, 0, 1, 0, 1], Range: [0, 1, 0, 1, 0, 1] })));
  const drawings = uses.map(({ picture }) => {
    const from = sheets.getPageCount();
    for (const sum of colorsOf(picture) === 4 ? inks : [undefined]) {
      const dict = picture.dict.clone();
      for (const key of ["SMask", "Mask"]) dict.delete(name(key)); // stay as they are, with the new picture
      if (sum) dict.set(name("ColorSpace"), doc.context.obj(["DeviceN", ["C", "M", "Y", "K"], "DeviceRGB", sum]));
      addPicturePage(sheets, copier, dict, picture.contents);
    }
    return Array.from({ length: sheets.getPageCount() - from }, (_, i) => from + i);
  });
  for (const ref of inks) doc.context.delete(ref);
  const reader = uses.length ? await openForDrawing(new Blob([(await sheets.save()) as Uint8Array<ArrayBuffer>])) : undefined;

  let tries = 0;
  async function attempt(setting: Setting): Promise<Compressed> {
    const again = ++tries > 1 ? `Try ${tries}: ` : "";
    let [page, largest]: [number | undefined, number] = [undefined, 0];
    for (const [step, use] of uses.entries()) {
      signal.throwIfAborted();
      if (setting) onProgress({ step, steps: uses.length, label: `${again}Compressing picture ${step + 1} of ${uses.length}` });
      // One that's damaged, or too large for this device, stays as it is.
      const made = setting && (await shrink(use, setting, (scale) => Promise.all(drawings[step].map((sheet) => drawPage(reader!.doc, sheet, () => scale)))).catch(() => undefined));
      doc.context.assign(use.ref, made ?? use.picture);
      if (made && use.width * use.height > largest) [page, largest] = [use.page, use.width * use.height];
    }
    signal.throwIfAborted();
    onProgress({ label: `${again}Writing the new PDF` });
    const plain = (await doc.save()) as Uint8Array<ArrayBuffer>;
    // qpdf packs everything else tightly, and leaves out what nothing uses.
    const packed = await qpdf(plain, ["--object-streams=generate", "--recompress-flate", "--compression-level=9"], signal).catch(() => plain);
    signal.throwIfAborted();
    return { blob: new Blob([packed.length < plain.length ? packed : plain], { type: "application/pdf" }), page };
  }

  try {
    let best: Compressed;
    if (options.level === "target") {
      let [low, high] = [0, LADDER.length - 1]; // the gentlest setting that fits is between these
      best = await attempt(LADDER[high]);
      while (best.blob.size <= options.target && low < high) {
        const middle = (low + high) >> 1;
        const tried = await attempt(LADDER[middle]);
        if (tried.blob.size <= options.target) [best, high] = [tried, middle];
        else low = middle + 1;
      }
    } else best = await attempt(options.level === "custom" ? [options.dpi, options.quality] : LEVELS[options.level]);

    onProgress({ label: "Comparing it with your original" });
    if (!(await looksTheSame(file, best.blob, signal))) {
      best = await attempt(undefined); // something unusual in this file: only tidy it, and leave its pictures alone
      if (!(await looksTheSame(file, best.blob, signal))) throw new PdfError("The new file failed its final check, so it wasn't saved.");
    }
    if (best.blob.size >= file.size * 0.99) throw new PdfError("This setting can't make your PDF any smaller. Try a stronger one, or keep the file you have.");
    return options.level === "target" ? { ...best, reached: best.blob.size <= options.target } : best;
  } finally {
    reader?.close();
  }
}
