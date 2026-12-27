import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObjectCopier, PDFRawStream, PDFStream, type PDFObject, type PDFPage } from "@cantoo/pdf-lib";
import { commandsOf, readContents, unpacked, wordAt } from "./content";
import { openPdf, type WorkOptions } from "./document";
import { withoutPhotoDetails } from "./from-images";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";

const name = PDFName.of;
const numberIn = (dict: PDFDict, key: string) => {
  const value = dict.lookup(name(key));
  return value instanceof PDFNumber ? value.asNumber() : 0;
};
export const sizeOf = (dict: PDFDict) => [numberIn(dict, "Width"), numberIn(dict, "Height")] as const;

/** Adds a page as large as a picture, with only that picture on it. A reader can then draw it, however it's stored. */
export function addPicturePage(doc: PDFDocument, copier: PDFObjectCopier, dict: PDFDict, contents: Uint8Array) {
  const [width, height] = sizeOf(dict);
  const page = doc.addPage([width || 1, height || 1]);
  page.node.set(name("Resources"), doc.context.obj({ XObject: { P: doc.context.register(PDFRawStream.of(copier.copy(dict), contents)) } }));
  page.node.set(name("Contents"), doc.context.register(doc.context.stream(`${width} 0 0 ${height} 0 0 cm /P Do`)));
}

/** The pictures that a page shows, in the order in which they're drawn. */
function picturesOn(page: PDFPage) {
  const found = new Set<PDFRawStream>();
  const seen = new Set<PDFObject>();
  // shortcut: small pictures written between the drawing commands are left out. Add them if people miss some.
  const visit = (read: () => Uint8Array, resources?: PDFDict) => {
    const drawings = resources?.lookup(name("XObject"));
    if (!(drawings instanceof PDFDict)) return;
    let used: PDFName[];
    try {
      const bytes = read();
      used = [...commandsOf(bytes)].flatMap(({ operator, operands }) => (operator === "Do" && operands[0] ? [name(wordAt(bytes, operands[0]).slice(1))] : []));
    } catch {
      used = drawings.keys(); // commands we can't follow. Then all that are listed
    }
    for (const key of used) {
      const drawing = drawings.lookup(key);
      if (!(drawing instanceof PDFStream) || seen.has(drawing)) continue;
      seen.add(drawing);
      const kind = drawing.dict.lookup(name("Subtype"));
      if (kind === name("Image") && drawing instanceof PDFRawStream) found.add(drawing);
      const own = drawing.dict.lookup(name("Resources"));
      if (kind === name("Form")) visit(() => unpacked(drawing), own instanceof PDFDict ? own : resources);
    }
  };
  visit(() => readContents(page), page.node.Resources());
  return found;
}

/** How a picture is packed, when it's packed in one way only. */
export function packing(dict: PDFDict) {
  const filter = dict.lookup(name("Filter"));
  const only = filter instanceof PDFArray ? (filter.size() === 1 ? filter.lookup(0) : undefined) : filter;
  return only instanceof PDFName ? only.decodeText() : "";
}

/** The number of colors in a JPG. Four means inks, which most apps show wrongly. */
function colorsIn(jpeg: Uint8Array) {
  for (let at = 2; at + 9 < jpeg.length && jpeg[at] === 0xff; at += 2 + ((jpeg[at + 2] << 8) | jpeg[at + 3])) if (jpeg[at + 1] >= 0xc0 && jpeg[at + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(jpeg[at + 1])) return jpeg[at + 9];
  return 0;
}

const SMALL = 16; // points of a picture. Files draw lines, dots and shadows with these

export type Picture = { page: number; blob: Blob; type: "jpg" | "png"; width: number; height: number };

/** The pictures on these pages, counted from 0, each one once. Photos come out exactly as they're stored. `reduced` were too large for this device. */
export async function extractPictures(file: File, pages: number[], { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const first = new Map<PDFRawStream, number>();
  for (const page of pages) {
    signal?.throwIfAborted();
    for (const picture of picturesOn(doc.getPage(page))) if (!first.has(picture)) first.set(picture, page);
  }
  // Same bytes stored twice are the same picture.
  const known = new Set<string>();
  const all = [...first].filter(([{ dict, contents }]) => {
    const key = `${contents.length} ${sizeOf(dict)} ${contents.subarray(0, 64)} ${contents.subarray(-64)}`;
    return !known.has(key) && known.add(key);
  });
  const chosen = all.filter(([{ dict }]) => Math.max(...sizeOf(dict)) >= SMALL && Math.min(...sizeOf(dict)) > 2);
  const result: Picture[] = [];
  let [reduced, damaged] = [0, 0];

  const sheets = await PDFDocument.create();
  const copier = PDFObjectCopier.for(doc.context, sheets.context);
  const plain = ({ dict, contents }: PDFRawStream) => packing(dict) === "DCTDecode" && [1, 3].includes(colorsIn(contents)) && !["SMask", "Mask", "Decode"].some((key) => dict.has(name(key)));
  const drawn = chosen.filter(([picture]) => !plain(picture));
  for (const [{ dict, contents }] of drawn) addPicturePage(sheets, copier, dict, contents);
  const reader = drawn.length ? await openForDrawing(new Blob([(await sheets.save()) as Uint8Array<ArrayBuffer>])) : undefined;
  try {
    let sheet = 0;
    for (const [step, [picture, page]] of chosen.entries()) {
      signal?.throwIfAborted();
      onProgress?.({ step, steps: chosen.length, label: `Saving picture ${step + 1} of ${chosen.length}` });
      const { dict, contents } = picture;
      const [width, height] = sizeOf(dict);
      if (plain(picture)) {
        result.push({ page, blob: new Blob([withoutPhotoDetails(contents) as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), type: "jpg", width, height });
        continue;
      }
      const canvas = await drawPage(reader!.doc, sheet++, (w, h) => Math.min(1, Math.sqrt(MOST_PIXELS / (w * h))), 0, { background: "rgba(0, 0, 0, 0)" });
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      let [see, some] = [false, false];
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 255) see = true;
        if (data[i]) some = true;
      }
      const photo = !see && ["DCTDecode", "JPXDecode"].includes(packing(dict));
      const blob = some && (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, photo ? "image/jpeg" : "image/png", 0.95)));
      if (blob) result.push({ page, blob, type: photo ? "jpg" : "png", width: canvas.width, height: canvas.height });
      else damaged++;
      if (canvas.width < width - 1) reduced++;
      canvas.width = canvas.height = 0; // Safari keeps the memory otherwise
    }
  } finally {
    reader?.close();
  }
  return { pictures: result, small: all.length - chosen.length, reduced, damaged };
}
