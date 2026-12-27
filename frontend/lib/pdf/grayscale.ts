import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFObjectCopier, PDFObjectParser, PDFRawStream, PDFRef, PDFStream, PDFString, rectangle, setFillingGrayscaleColor, setGraphicsState, fill, type PDFObject } from "@cantoo/pdf-lib";
import { grayJpeg, stepsOf } from "@/lib/gray-jpeg";
import { commandsOf, readContents, rewrite, swap, unpacked, wordAt, writeContents } from "./content";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { drawOver, nameFor } from "./stamp";

/** A way of writing colors, and the color that it starts with. */
type Space = { kind: "gray" | "rgb" | "cmyk" | "ink" | "other"; start: number[]; from?: PDFObject } | { kind: "pattern"; base?: Space; start: number[] };
/** What only a reader can tell: how colors in rare spaces look, and what's in pictures. */
type Asked = { shades: Map<string, { from: PDFObject; values: number[] }>; pictures: Map<string, PDFRawStream> };
type Known = { shades: Map<string, number>; pictures: Map<string, { bytes: Uint8Array; filter: string; width: number; height: number; clear?: Uint8Array }> };

const name = PDFName.of;
const GRAY: Space = { kind: "gray", start: [0] };
const RGB: Space = { kind: "rgb", start: [0, 0, 0] };
const CMYK: Space = { kind: "cmyk", start: [0, 0, 0, 1] };
const DEVICE: Record<string, Space> = { DeviceGray: GRAY, CalGray: GRAY, G: GRAY, DeviceRGB: RGB, CalRGB: RGB, RGB, DeviceCMYK: CMYK, CMYK };
/** What pictures between the drawing commands call things. */
const SHORT: Record<string, string> = {
  W: "Width", H: "Height", BPC: "BitsPerComponent", CS: "ColorSpace", D: "Decode", DP: "DecodeParms", F: "Filter", IM: "ImageMask", G: "DeviceGray", RGB: "DeviceRGB", CMYK: "DeviceCMYK", I: "Indexed",
  AHx: "ASCIIHexDecode", A85: "ASCII85Decode", LZW: "LZWDecode", Fl: "FlateDecode", RL: "RunLengthDecode", CCF: "CCITTFaxDecode", DCT: "DCTDecode",
};
/** The same sums as in `shadeOf`, for readers to do. */
const SUMS = { rgb: "{0.114 mul exch 0.587 mul add exch 0.299 mul add}", cmyk: "{1 exch sub exch 0.14 mul 1 exch sub mul exch 0.66 mul 1 exch sub mul exch 0.54 mul 1 exch sub mul}" };

const written = (value: number) => String(+Math.min(1, Math.max(0, value)).toFixed(4));
const encode = (text: string) => new TextEncoder().encode(text);
const listOf = (list?: PDFObject) => (list instanceof PDFArray ? list.asArray().map((_, i) => list.lookup(i)) : []);
const numbersOf = (list?: PDFObject) => listOf(list).flatMap((value) => (value instanceof PDFNumber ? [value.asNumber()] : []));
const nameOf = (value?: PDFObject) => (value instanceof PDFName ? value.decodeText() : "");
const bytesOf = (value?: PDFObject) => (value instanceof PDFStream ? unpacked(value) : value instanceof PDFString || value instanceof PDFHexString ? value.asBytes() : new Uint8Array());

/** Some files hold parts that are damaged, or packed in a way we can't read. The final check says so if they have colors. */
function readable<T>(read: () => T) {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/**
 * Makes everything in a document gray: its drawing commands, pictures, gradients and notes. Text stays text.
 *
 * The first time, without `known`, it changes nothing and only collects what has to be asked. Both times it goes the same way.
 */
function recolor(doc: PDFDocument, known?: Known): Asked {
  const { context } = doc;
  const asked: Asked = { shades: new Map(), pictures: new Map() };
  const seen = new Set<PDFObject>();
  const later: (() => void)[] = []; // lists that other pages still have to read as they were
  const change = (what: () => void) => void (known && later.push(what));
  /** Whether it's new. Many pages share their fonts and pictures. */
  const first = (object: PDFObject) => !seen.has(object) && !!seen.add(object);

  function spaceOf(from: PDFObject | undefined, resources?: PDFDict): Space {
    const value = from && context.lookup(from);
    if (value instanceof PDFName) {
      const word = nameOf(value);
      if (word === "Pattern") return { kind: "pattern", start: [] };
      if (DEVICE[word]) return DEVICE[word];
      const listed = resources?.lookupMaybe(name("ColorSpace"), PDFDict)?.get(value);
      return listed ? spaceOf(listed) : GRAY;
    }
    const list = listOf(value);
    const kind = nameOf(list[0]);
    if (DEVICE[kind]) return DEVICE[kind];
    if (kind === "Pattern") return { kind: "pattern", base: list[1] && spaceOf(list[1], resources), start: [] };
    if (kind === "ICCBased") return { 1: GRAY, 3: RGB, 4: CMYK }[list[1] instanceof PDFStream ? (numbersOf(context.obj([list[1].dict.get(name("N")) ?? 3]))[0] ?? 3) : 3] ?? RGB;
    if (kind === "Separation" && nameOf(list[1]) === "None") return GRAY; // paints nothing
    if (kind === "Separation" && ["Black", "All"].includes(nameOf(list[1]))) return { kind: "ink", start: [1] };
    const parts = kind === "DeviceN" ? listOf(list[1]).length : kind === "Lab" ? 3 : 1;
    return { kind: "other", start: Array(parts).fill(kind === "Lab" || kind === "Indexed" ? 0 : 1), from };
  }

  /** From 0 for black to 1 for white, as bright as the color looks. */
  function shadeOf(space: Space, values: number[]): number {
    const [a = 0, b = 0, c = 0, d = 0] = values;
    if (space.kind === "gray") return a;
    if (space.kind === "rgb") return 0.299 * a + 0.587 * b + 0.114 * c;
    if (space.kind === "cmyk") return (1 - 0.54 * a) * (1 - 0.66 * b) * (1 - 0.14 * c) * (1 - d); // how much light real inks let through
    if (space.kind === "ink") return 1 - a;
    if (space.kind === "pattern" || !space.from) return 0;
    const key = `${space.from} ${values}`;
    if (!known) asked.shades.set(key, { from: space.from, values });
    return known?.shades.get(key) ?? 0;
  }

  /** Drawing commands with gray in place of colors. `key` names pictures that lie between them. */
  function gray(bytes: Uint8Array, resources: PDFDict | undefined, key: string) {
    const swaps = new Map<number, { end: number; by: Uint8Array }>();
    let now = { fill: GRAY, line: GRAY };
    const saved: (typeof now)[] = [];
    for (const { start, end, operator, operands, picture } of commandsOf(bytes)) {
      const say = (text: string) => swaps.set(start, { end, by: encode(text) });
      const side = operator === operator.toLowerCase() ? "fill" : "line";
      const set = side === "fill" ? "g" : "G";
      const words = operands.map((span) => wordAt(bytes, span));
      const values = words.map(Number).filter((value) => !Number.isNaN(value));
      const lower = operator.toLowerCase();
      if (operator === "q") saved.push({ ...now });
      else if (operator === "Q") now = saved.pop() ?? now;
      else if (lower === "g") now[side] = GRAY;
      else if (lower === "rg" || lower === "k") {
        now[side] = lower === "k" ? CMYK : RGB;
        say(`${written(shadeOf(now[side], values))} ${set}`);
      } else if (lower === "cs" && words[0]) {
        const space = (now[side] = spaceOf(name(words[0].slice(1)), resources));
        if (space.kind !== "gray" && space.kind !== "pattern") say(`${written(shadeOf(space, space.start))} ${set}`);
      } else if (lower === "sc" || lower === "scn") {
        const space = now[side];
        if (space.kind === "pattern") {
          if (space.base && space.base.kind !== "gray" && values.length) say(`${written(shadeOf(space.base, values))} ${words.at(-1)} ${operator}`);
        } else if (space.kind !== "gray") say(`${written(shadeOf(space, values))} ${set}`);
      } else if (picture) {
        const made = resources && readable(() => pictureBetween(bytes, operands, picture, resources));
        const ref = made && lookAtPicture(`${key} ${start}`, made, resources);
        if (!ref) continue;
        const pictures = resources.lookupMaybe(name("XObject"), PDFDict) ?? (context.obj({}) as PDFDict);
        resources.set(name("XObject"), pictures);
        const entry = pictures.uniqueKey("Gray");
        pictures.set(entry, ref);
        say(`${entry} Do`);
      }
    }
    return swaps.size ? swap(bytes, swaps) : undefined;
  }

  /** A picture that's stored between drawing commands, as one of its own. */
  function pictureBetween(bytes: Uint8Array, operands: { start: number; end: number }[], { start, end }: { start: number; end: number }, resources: PDFDict) {
    const parse = (span: { start: number; end: number }) => PDFObjectParser.forBytes(bytes.slice(span.start, span.end), context).parseObject();
    const long = (value: PDFObject): PDFObject => (value instanceof PDFName ? name(SHORT[nameOf(value)] ?? nameOf(value)) : value instanceof PDFArray ? context.obj(value.asArray().map(long)) : value);
    const dict = context.obj({ Type: "XObject", Subtype: "Image" }) as PDFDict;
    for (let i = 0; i + 1 < operands.length; i += 2) {
      const key = nameOf(parse(operands[i]));
      dict.set(name(key === "I" ? "Interpolate" : (SHORT[key] ?? key)), long(parse(operands[i + 1])));
    }
    const space = dict.get(name("ColorSpace"));
    const listed = space instanceof PDFName ? resources.lookupMaybe(name("ColorSpace"), PDFDict)?.get(space) : undefined;
    if (listed && !DEVICE[nameOf(space)]) dict.set(name("ColorSpace"), listed);
    return PDFRawStream.of(dict, bytes.slice(start, end));
  }

  /** What to put in the place of a picture. Nothing when it's gray already. */
  function lookAtPicture(key: string, stream: PDFRawStream, resources?: PDFDict): PDFRef | undefined {
    const { dict } = stream;
    if (String(dict.lookup(name("ImageMask"))) === "true") return undefined;
    const from = dict.get(name("ColorSpace"));
    const space = from && spaceOf(from, resources);
    if (space && (space.kind === "gray" || space.kind === "ink")) return undefined;
    const list = listOf(from && context.lookup(from));
    const base = nameOf(list[0]) === "Indexed" || nameOf(list[0]) === "I" ? spaceOf(list[1], resources) : undefined;
    const next = dict.clone(context);
    if (base && base.kind !== "pattern" && String(base.from && listOf(context.lookup(base.from))[0]) !== "/Lab") {
      const parts = { gray: 1, ink: 1, rgb: 3, cmyk: 4, other: base.start.length }[base.kind];
      const colors = bytesOf(list[3]);
      const shades = Array.from({ length: Math.floor(colors.length / parts) }, (_, i) => shadeOf(base, [...colors.subarray(i * parts, (i + 1) * parts)].map((value) => value / 255)));
      if (!known) return undefined;
      next.set(name("ColorSpace"), context.obj(["Indexed", "DeviceGray", shades.length - 1, PDFHexString.of(shades.map((shade) => Math.round(Math.min(1, Math.max(0, shade)) * 255).toString(16).padStart(2, "0")).join(""))]));
      return context.register(PDFRawStream.of(next, stream.contents));
    }
    if (!known) {
      asked.pictures.set(key, stream);
      return undefined;
    }
    const made = known.pictures.get(key);
    if (!made) return undefined;
    for (const old of ["DecodeParms", "Decode", "Alternates", "Metadata", "SMaskInData"]) next.delete(name(old));
    const entries = { Width: made.width, Height: made.height, BitsPerComponent: 8, ColorSpace: "DeviceGray" };
    for (const [entry, value] of (context.obj({ ...entries, Filter: made.filter }) as PDFDict).entries()) next.set(entry, value);
    if (made.clear) {
      next.delete(name("Mask"));
      next.set(name("SMask"), context.register(context.stream(made.clear, { Type: "XObject", Subtype: "Image", ...entries, Filter: "FlateDecode" })));
    }
    const mask = next.lookup(name("SMask"));
    const matte = mask instanceof PDFStream && space ? numbersOf(mask.dict.lookup(name("Matte"))) : [];
    if (matte.length > 1) (mask as PDFStream).dict.set(name("Matte"), context.obj([shadeOf(space!, matte)]));
    return context.register(PDFRawStream.of(next, made.bytes));
  }

  /** A gradient keeps its colors. Its space is changed to one that readers turn into gray. */
  function lookAtGradient(value: PDFObject | undefined, resources?: PDFDict) {
    const dict = value instanceof PDFStream ? value.dict : value;
    if (!(dict instanceof PDFDict) || !first(dict)) return;
    const from = dict.get(name("ColorSpace"));
    const space = spaceOf(from, resources);
    let next: PDFObject | undefined;
    if (space.kind === "rgb" || space.kind === "cmyk") {
      const parts = space.start.length;
      const sum = context.register(context.stream(SUMS[space.kind], { FunctionType: 4, Domain: Array.from({ length: parts * 2 }, (_, i) => i % 2), Range: [0, 1] }));
      next = context.obj(["DeviceN", Array.from({ length: parts }, (_, i) => `GrayFrom${i + 1}`), "DeviceGray", sum]);
    } else if (space.kind === "other" && nameOf(listOf(context.lookup(from!))[0]) === "Separation") {
      const shades = Array.from({ length: 256 }, (_, i) => Math.round(255 * shadeOf(space, [i / 255])));
      const sum = context.register(context.stream(Uint8Array.from(shades), { FunctionType: 0, Domain: [0, 1], Range: [0, 1], Size: [256], BitsPerSample: 8 }));
      next = context.obj(["Separation", listOf(context.lookup(from!))[1], "DeviceGray", sum]);
    }
    if (next) change(() => dict.set(name("ColorSpace"), next));
  }

  /** Something drawn like a small page: a form, a pattern, a letter, the look of a note. */
  function lookAtDrawing(ref: PDFObject | undefined, outer?: PDFDict) {
    const stream = ref && context.lookup(ref);
    if (!(ref instanceof PDFRef) || !(stream instanceof PDFStream) || !first(ref)) return;
    const resources = stream.dict.lookupMaybe(name("Resources"), PDFDict) ?? outer;
    lookAtList(resources);
    lookAtGroup(stream.dict);
    const commands = readable(() => unpacked(stream));
    const bytes = commands && gray(commands, resources, String(ref));
    if (bytes && known) rewrite(context, ref, stream, bytes);
  }

  const lookAtGroup = (dict: PDFDict) => {
    const group = dict.lookupMaybe(name("Group"), PDFDict);
    if (group?.has(name("CS"))) change(() => group.set(name("CS"), name("DeviceGray")));
  };

  /** Everything that a page or drawing can use. */
  function lookAtList(resources?: PDFDict) {
    if (!resources || !first(resources)) return;
    const each = (kind: string, look: (item: PDFObject, ref: PDFObject, key: PDFName, list: PDFDict) => void) => {
      const list = resources.lookup(name(kind));
      if (list instanceof PDFDict) for (const [key, ref] of list.entries()) if (context.lookup(ref)) look(context.lookup(ref)!, ref, key, list);
    };
    each("ColorSpace", (item) => {
      const space = spaceOf(item, resources);
      if (item instanceof PDFArray && space.kind === "pattern" && space.base) change(() => item.set(1, name("DeviceGray")));
    });
    each("Shading", (item) => lookAtGradient(item, resources));
    each("Pattern", (item, ref) => (item instanceof PDFStream ? lookAtDrawing(ref, resources) : item instanceof PDFDict && lookAtGradient(item.lookup(name("Shading")), resources)));
    each("XObject", (item, ref) => {
      if (!(item instanceof PDFRawStream)) return;
      if (item.dict.get(name("Subtype")) === name("Form")) return lookAtDrawing(ref, resources);
      if (!(ref instanceof PDFRef) || !first(ref)) return;
      const made = lookAtPicture(String(ref), item, resources);
      if (made) {
        context.assign(ref, context.lookup(made)!);
        context.delete(made);
      }
    });
    each("Font", (item) => {
      const shapes = item instanceof PDFDict && item.get(name("Subtype")) === name("Type3") ? item.lookup(name("CharProcs")) : undefined;
      const own = (item as PDFDict).lookupMaybe(name("Resources"), PDFDict) ?? resources;
      if (!(shapes instanceof PDFDict)) return;
      lookAtList(own);
      for (const [, shape] of shapes.entries()) lookAtDrawing(shape, own);
    });
  }

  function lookAtNote(note: PDFDict) {
    const colors = (dict: PDFDict, ...keys: string[]) => {
      for (const key of keys) {
        const values = numbersOf(dict.lookup(name(key)));
        if (values.length > 2) dict.set(name(key), context.obj([+shadeOf(values.length > 3 ? CMYK : RGB, values).toFixed(4)]));
      }
    };
    colors(note, "C", "IC");
    const about = note.lookup(name("MK"));
    if (about instanceof PDFDict) colors(about, "BC", "BG");
    lookAtTyping(note);
    const looks = note.lookup(name("AP"));
    if (looks instanceof PDFDict)
      for (const [, look] of looks.entries()) {
        const states = context.lookup(look);
        for (const ref of states instanceof PDFDict ? states.values() : [look]) lookAtDrawing(ref);
      }
  }
  /** How text that's typed into a field will look. */
  function lookAtTyping(dict: PDFDict) {
    const look = dict.lookup(name("DA"));
    const bytes = look instanceof PDFString || look instanceof PDFHexString ? gray(look.asBytes(), undefined, "") : undefined;
    if (bytes) dict.set(name("DA"), PDFString.of(new TextDecoder("latin1").decode(bytes)));
  }

  for (const page of doc.getPages()) {
    const resources = page.node.Resources();
    lookAtList(resources);
    lookAtGroup(page.node);
    const commands = readable(() => readContents(page));
    const bytes = commands && gray(commands, resources, String(page.ref));
    if (bytes && known) writeContents(page, bytes);
    page.node.delete(name("Thumb"));
    for (const note of listOf(page.node.Annots())) if (note instanceof PDFDict && first(note)) lookAtNote(note);
  }
  const form = doc.catalog.lookup(name("AcroForm"));
  if (form instanceof PDFDict) lookAtTyping(form);
  later.forEach((what) => what());
  return asked;
}

/** How rare colors and pictures look, by letting a reader draw them. */
async function ask(from: PDFDocument, { shades, pictures }: Asked, { signal, onProgress }: WorkOptions): Promise<Known> {
  const known: Known = { shades: new Map(), pictures: new Map() };
  const steps = pictures.size;
  if (!steps && !shades.size) return known;
  const doc = await PDFDocument.create();
  const { context } = doc;
  const copier = PDFObjectCopier.for(from.context, context);
  const spaces = context.obj({}) as PDFDict;
  const names = new Map<PDFObject, string>();
  const across = 100;
  const swatches = [...shades].map(([, { from: space, values }], i) => {
    if (!names.has(space)) {
      names.set(space, `S${names.size}`);
      spaces.set(name(names.get(space)!), copier.copy(space));
    }
    return `/${names.get(space)} cs ${values.map((value) => value.toFixed(6)).join(" ")} scn ${(i % across) * 4} ${Math.floor(i / across) * 4} 4 4 re f`;
  });
  const sheet = doc.addPage([across * 4, Math.max(4, Math.ceil(shades.size / across) * 4)]);
  sheet.node.set(name("Resources"), context.obj({ ColorSpace: spaces }));
  sheet.node.set(name("Contents"), context.register(context.flateStream(swatches.join("\n"))));
  for (const [, picture] of pictures) {
    const dict = picture.dict.clone();
    dict.delete(name("SMask")); // stays as it is, with the new picture
    if (dict.lookup(name("Mask")) instanceof PDFStream) dict.delete(name("Mask"));
    const [width, height] = ["Width", "Height"].map((key) => numbersOf(from.context.obj([dict.get(name(key)) ?? 1]))[0]);
    const page = doc.addPage([width, height]);
    page.node.set(name("Resources"), context.obj({ XObject: { P: context.register(PDFRawStream.of(copier.copy(dict), picture.contents)) } }));
    page.node.set(name("Contents"), context.register(context.stream(`${width} 0 0 ${height} 0 0 cm /P Do`)));
  }

  const { doc: reader, close } = await openForDrawing(new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>]));
  try {
    const sheetOf = await drawPage(reader, 0, () => 1);
    const { data, width, height } = sheetOf.getContext("2d")!.getImageData(0, 0, sheetOf.width, sheetOf.height);
    [...shades.keys()].forEach((key, i) => known.shades.set(key, grayOf(data, 4 * ((height - 2 - Math.floor(i / across) * 4) * width + (i % across) * 4 + 2)) / 255));
    for (const [step, [key, { dict, contents }]] of [...pictures].entries()) {
      signal?.throwIfAborted();
      onProgress?.({ step, steps, label: `Changing picture ${step + 1} of ${steps}` });
      const photo = ["DCTDecode", "JPXDecode"].includes(nameOf(listOf(dict.lookup(name("Filter"))).at(-1) ?? dict.lookup(name("Filter"))));
      // shortcut: pictures above 16 megapixels get smaller, because phones can't draw them whole. Draw them in parts if people need them larger.
      const canvas = await drawPage(reader, step + 1, (w, h) => Math.min(1, Math.sqrt(MOST_PIXELS / (w * h))), 0, { background: "rgba(0, 0, 0, 0)" });
      const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      canvas.width = canvas.height = 0; // Safari keeps the memory otherwise
      const pixels = new Uint8Array(width * height);
      const clear = dict.lookup(name("Mask")) instanceof PDFArray ? new Uint8Array(width * height) : undefined;
      let blank = true;
      for (let i = 0; i < pixels.length; i++) {
        pixels[i] = grayOf(data, i * 4);
        if (clear) clear[i] = data[i * 4 + 3];
        if (data[i * 4 + 3]) blank = false;
      }
      if (blank && !clear) continue; // a damaged picture. The final check finds out what readers show instead
      const flat = photo ? undefined : await pack(pixels);
      known.pictures.set(key, {
        bytes: flat ?? grayJpeg(pixels, width, height, contents[0] === 0xff ? stepsOf(contents) : undefined),
        filter: flat ? "FlateDecode" : "DCTDecode", width, height, clear: clear && (await pack(clear)),
      });
    }
  } finally {
    close();
  }
  return known;
}

const grayOf = (data: Uint8ClampedArray, at: number) => Math.round(0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]);
const pack = async (pixels: Uint8Array) => new Uint8Array(await new Response(new Blob([pixels as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());

/** The pages that still show a color, counted from 0. */
async function colored(blob: Blob, pages: number[], { signal, onProgress }: WorkOptions) {
  const found: number[] = [];
  const { doc, close } = await openForDrawing(blob);
  try {
    for (const [step, index] of pages.entries()) {
      signal?.throwIfAborted();
      onProgress?.({ step, steps: pages.length, label: `Checking page ${index + 1}` });
      const canvas = await drawPage(doc, index, (width, height) => 800 / Math.max(width, height));
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.length; i += 4) {
        if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) < 9) continue;
        found.push(index);
        break;
      }
    }
  } finally {
    close();
  }
  return found;
}

/** `left` has the pages that still show some color, counted from 0. */
export async function grayscalePdf(file: File, work: WorkOptions = {}) {
  work.onProgress?.({ label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const known = await ask(doc, recolor(doc), work);
  recolor(doc, known);
  await dropUnused(doc);
  let result = await savePdf(doc, work.signal);
  let left = await colored(result.blob, [...doc.getPageIndices()], work);
  if (left.length) {
    // Rare things, such as gradients in a printer's own inks. A sheet on top takes the color out of what readers show.
    const drain = doc.context.register(doc.context.obj({ Type: "ExtGState", BM: "Saturation", ca: 1 }));
    for (const page of left.map((index) => doc.getPage(index)))
      drawOver(page, (width, height) => [setGraphicsState(nameFor(page, "ExtGState", drain)), setFillingGrayscaleColor(1), rectangle(0, 0, width, height), fill()]);
    result = await savePdf(doc, work.signal);
    left = await colored(result.blob, left, work);
  }
  return { ...result, left };
}
