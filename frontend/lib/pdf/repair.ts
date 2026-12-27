import { PDFArray, PDFDict, PDFInvalidObject, PDFName, PDFParser, PDFRawStream, PDFRef, PDFWriter, type PDFContext, type PDFObject, type PDFPage } from "@cantoo/pdf-lib";
import { Unzlib } from "fflate";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { LockedError, PdfError } from "./error";
import { drawPage, openForDrawing } from "./preview";
import { listed, resourcesOf } from "./resources";

const name = PDFName.of;
const isA = (dict: PDFObject | undefined, type: string): dict is PDFDict => dict instanceof PDFDict && dict.lookup(name("Type")) === name(type);

const reader = (bytes: Uint8Array) => (from: number, length: number) => new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, from), Math.max(0, from + length)));

/** What's wrong with the start of a file, or with the index at its end, which says where each of its parts is. */
function flawsIn(bytes: Uint8Array) {
  const read = reader(bytes);
  const start = read(0, 1024).indexOf("%PDF-"); // some files count from here
  if (start < 0) return ["The start of the file was missing."];
  let end = bytes.length;
  do end = end > 0 ? bytes.lastIndexOf(37, end - 1) : -1; // a %
  while (end >= 0 && read(end, 5) !== "%%EOF");
  const place = read(end - 40, 40).match(/startxref\s+(\d+)\s*$/);
  if (!place) return ["The end of the file was missing. It says where everything else is."];
  const flaws = read(end + 5, 2048).trim() ? ["There was something after the end of the file."] : [];
  const wrong = "The index of the file pointed to the wrong places.";
  const at = [Number(place[1]), Number(place[1]) + start].find((from) => /^\s*(xref|\d+\s+\d+\s+obj)\b/.test(read(from, 40)));
  if (at === undefined) return [...flaws, wrong];
  let next = at + (read(at, 40).match(/^\s*xref\s+/)?.[0].length ?? NaN);
  for (let part = read(next, 40).match(/^(\d+)\s+(\d+)\s+/); part; part = read(next, 40).match(/^(\d+)\s+(\d+)\s+/)) {
    const [first, count] = [Number(part[1]), Number(part[2])];
    next += part[0].length;
    for (let i = 0; i < count; i++, next += 20) {
      const entry = read(next, 20).match(/^(\d{10}) (\d{5}) ([nf])/);
      const parts = new RegExp(`^\\s*${first + i}\\s+${Number(entry?.[2])}\\s+obj\\b`);
      if (!entry || (entry[3] === "n" && ![0, start].some((by) => parts.test(read(Number(entry[1]) + by, 40))))) return [...flaws, wrong];
    }
  }
  return flaws;
}

/** The parts of a damaged file, without what stands between them. A part that was cut off gets an end, because the start of a picture or text is worth keeping. */
function partsOf(bytes: Uint8Array<ArrayBuffer>) {
  const read = reader(bytes);
  const parts: BlobPart[] = ["%PDF-1.7\n"];
  let [open, from] = [-1, 0]; // where the part that's being read starts, and where the last one ended
  const between = (to: number) => {
    const trailer = read(from, to - from).match(/trailer\s*<<[\s\S]*>>/);
    if (trailer) parts.push(`${trailer[0]}\n`);
  };
  const close = (to: number) => (open < 0 ? between(to) : parts.push(bytes.subarray(open, to), "\nendstream\nendobj\n"));
  for (let at = bytes.indexOf(111); at >= 0; at = bytes.indexOf(111, at + 1)) {
    if (bytes[at + 1] !== 98 || bytes[at + 2] !== 106) continue; // not "obj"
    const before = read(at - 24, 24);
    const number = before.match(/\d+\s+\d+\s+$/);
    if (before.endsWith("end") && open >= 0) {
      parts.push(bytes.subarray(open, at + 3), "\n");
      [open, from] = [-1, at + 3];
    } else if (number) {
      close(at - number[0].length);
      open = at - number[0].length;
      const inside = read(at, 2048).match(/^obj\s*<<(?:(?!endobj)[\s\S])*?\/Length\s+(\d+)\b(?!\s+\d+\s+R)(?:(?!endobj)[\s\S])*?>>\s*stream\r?\n/);
      const end = inside ? at + inside[0].length + Number(inside[1]) : at;
      if (/^\s*endstream/.test(read(end, 20))) at = end; // what's packed inside can look like parts, such as another PDF
    }
  }
  close(bytes.length);
  return new Blob(parts).arrayBuffer();
}

/** Whether packed contents can be unpacked, and add up to the sum that's stored after them. */
function isWhole({ dict, contents }: PDFRawStream) {
  const filter = dict.lookup(name("Filter"));
  if ((filter instanceof PDFArray ? filter.lookup(0) : filter) !== name("FlateDecode")) return true; // shortcut: photos and other kinds aren't checked, a decoder for each would be needed
  let [low, high] = [1, 0];
  const unpacker = new Unzlib((part) => {
    for (let i = 0; i < part.length; i++) {
      high += low += part[i];
      if (i % 4096 === 4095 || i === part.length - 1) [low, high] = [low % 65521, high % 65521];
    }
  });
  try {
    for (let at = 0; at < contents.length; at += 65536) unpacker.push(contents.subarray(at, at + 65536)); // in steps, because a little can unpack to a lot
    unpacker.push(new Uint8Array(4), true); // some apps leave the sum out
  } catch {
    return false;
  }
  const end = contents.subarray(-8);
  return end.some((_, i) => ((end[i] << 8) | end[i + 1]) === high && ((end[i + 2] << 8) | end[i + 3]) === low);
}

/** Everything a page is drawn with. */
function streamsOf(page: PDFPage) {
  const { context } = page.doc;
  const contents = page.node.Contents();
  const fonts = resourcesOf(page).flatMap((resources) => listed(resources, "Font")).flatMap((font) => {
    const children = font instanceof PDFDict ? font.lookup(name("DescendantFonts")) : undefined;
    const about = [font, children instanceof PDFArray ? children.lookup(0) : undefined].map((dict) => (dict instanceof PDFDict ? dict.lookup(name("FontDescriptor")) : undefined)).find((dict) => dict instanceof PDFDict);
    return ["FontFile", "FontFile2", "FontFile3"].map((key) => about?.lookup(name(key)));
  });
  return [...(contents instanceof PDFArray ? contents.asArray().map((ref) => context.lookup(ref)) : [contents]), ...resourcesOf(page).flatMap((resources) => listed(resources, "XObject")), ...fonts].filter((one) => one instanceof PDFRawStream);
}

/** Follows the list of pages. `broken` when it leads to something that isn't there. */
function pagesIn(context: PDFContext) {
  const pages = new Map<PDFRef, PDFDict>();
  const seen = new Set<PDFObject>();
  let broken = false;
  const follow = (start: PDFObject | undefined) => {
    const queue = [start];
    while (queue.length) {
      const entry = queue.pop();
      const dict = entry instanceof PDFRef ? context.lookup(entry) : undefined;
      if (seen.has(entry!)) continue;
      seen.add(entry!);
      if (isA(dict, "Page")) pages.set(entry as PDFRef, dict);
      else if (isA(dict, "Pages")) {
        const kids = dict.lookup(name("Kids"));
        if (kids instanceof PDFArray) queue.push(...kids.asArray().toReversed());
        else broken = true;
      } else broken = true;
    }
  };
  const root = context.lookup(context.trailerInfo.Root);
  follow(root instanceof PDFDict ? root.get(name("Pages")) : undefined);
  if (broken) {
    // The parts that no list leads to any more. Files usually number their pages in order.
    const all = context.enumerateIndirectObjects();
    for (const [ref, object] of all) if (isA(object, "Pages") && !seen.has(ref) && !isA(object.lookup(name("Parent")), "Pages")) follow(ref);
    for (const [ref, object] of all) if (isA(object, "Page") && !seen.has(ref)) follow(ref);
  }
  return { pages, root: root instanceof PDFDict ? root : undefined, broken };
}

/** Lists the pages that are left anew. */
function relist(context: PDFContext, pages: Map<PDFRef, PDFDict>, root?: PDFDict) {
  const list = context.nextRef();
  for (const page of pages.values()) {
    for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"].map(name)) {
      const seen = new Set<PDFObject>();
      for (let dict: PDFObject | undefined = page; dict instanceof PDFDict && !seen.has(dict) && !page.has(key); dict = dict.lookup(name("Parent"))) {
        seen.add(dict);
        if (dict.has(key)) page.set(key, dict.get(key)!);
      }
    }
    if (!page.has(name("MediaBox"))) page.set(name("MediaBox"), context.obj([0, 0, 595.28, 841.89])); // A4, when nothing says it
  }
  for (const page of pages.values()) page.set(name("Parent"), list);
  context.assign(list, context.obj({ Type: "Pages", Kids: [...pages.keys()], Count: pages.size }));
  const catalog = root ?? (context.obj({}) as PDFDict);
  catalog.set(name("Type"), name("Catalog"));
  catalog.set(name("Pages"), list);
  if (!root) context.trailerInfo.Root = context.register(catalog);
}

/** Builds a PDF anew from what can still be read. */
export async function repairPdf(file: File, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ label: `Reading ${file.name}` });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const found = flawsIn(bytes);
  const opened = await openPdf(file).catch((error) => {
    if (error instanceof LockedError) throw error;
  });
  signal?.throwIfAborted();
  const context = opened && !found.length ? opened.context : await PDFParser.forBytesWithOptions(new Uint8Array(await partsOf(bytes)), 1000, false, false, true).parseDocument();
  if (context.trailerInfo.Encrypt) throw new PdfError("This PDF is locked with a password, and too damaged to unlock. It can't be repaired here.");
  const unread = context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFInvalidObject);
  for (const [ref] of unread) context.delete(ref);
  if (unread.length) found.push(`${unread.length === 1 ? "One part" : `${unread.length} parts`} of the file couldn't be read, so ${unread.length === 1 ? "it was" : "they were"} left out.`);

  const { pages, root, broken } = pagesIn(context);
  if (!pages.size) throw new PdfError(reader(bytes)(0, 1024).includes("%PDF-") ? "No page of this PDF can be read any more. If you got it by email or from a website, ask for it or download it again." : "This isn't a PDF file, or nothing in it can be read any more.");
  if (broken) {
    relist(context, pages, root);
    found.push("The list of pages was damaged. It was built again from the pages that are left, so some can be missing or out of order.");
  }
  onProgress?.({ label: "Building and checking the new PDF" });
  const doc = await openPdf(new File([(await PDFWriter.forContext(context, 1000).serializeToBuffer()) as Uint8Array<ArrayBuffer>], file.name));
  await dropUnused(doc);
  const { blob } = await savePdf(doc, signal);

  const checked = new Map<PDFRawStream, boolean>();
  const hurt = doc.getPages().flatMap((page, index) => {
    const parts = streamsOf(page);
    for (const part of parts) if (!checked.has(part)) checked.set(part, isWhole(part));
    return parts.every((part) => checked.get(part)) ? [] : [index];
  });
  const empty: number[] = [];
  const { doc: drawn, close } = await openForDrawing(blob);
  try {
    for (let index = 0; index < pages.size; index++) {
      onProgress?.({ step: index, steps: pages.size, label: `Looking at page ${index + 1} of ${pages.size}` });
      const picture = await drawPage(drawn, index, (width) => 200 / width);
      const { data } = picture.getContext("2d")!.getImageData(0, 0, picture.width, picture.height);
      if (new Uint32Array(data.buffer).every((color) => color === 0xffffffff)) empty.push(index);
      signal?.throwIfAborted();
    }
  } finally {
    close();
  }
  return { blob, pages: pages.size, found, hurt: hurt.filter((index) => !empty.includes(index)), empty };
}
