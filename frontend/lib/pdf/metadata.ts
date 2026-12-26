import { ParseSpeeds, PDFArray, PDFDict, PDFName, PDFNumber, PDFParser, PDFRawStream, PDFRef, PDFStream, type PDFObject } from "@cantoo/pdf-lib";
import { formatBytes, plural } from "@/lib/format";
import { openPdf, savePdf, type WorkOptions } from "./document";
import { withoutPhotoDetails } from "./from-images";
import { openForDrawing } from "./preview";

export type Fact = { name: string; value: string };
export type Description = {
  file: Fact[];
  /** What the document says about itself. */
  details: Fact[];
  /** The same kind of details in a second, less visible place. */
  xmp: Fact[];
  contents: Fact[];
  encryption?: string;
  permissions: { name: string; allowed: boolean }[];
};

const name = PDFName.of;
const DETAILS: Record<string, string> = {
  Title: "Title", Author: "Author", Subject: "Subject", Keywords: "Keywords", Creator: "Made in", Producer: "Converted by", CreationDate: "Created", ModDate: "Last changed", Trapped: "Trapped",
};
const REMOVED: Record<string, string> = { Creator: "app names", Producer: "app names", CreationDate: "dates", ModDate: "dates" };
const PAPER: Record<string, string> = { "210 × 297 mm": "A4", "148 × 210 mm": "A5", "297 × 420 mm": "A3", "216 × 279 mm": "US Letter", "216 × 356 mm": "US Legal" };

const isJpeg = (object: unknown): object is PDFRawStream => {
  if (!(object instanceof PDFRawStream)) return false;
  const filter = object.dict.lookup(name("Filter"));
  return (filter instanceof PDFArray && filter.size() === 1 ? filter.lookup(0) : filter) === name("DCTDecode");
};

/** Everything a PDF says about itself. `password` is needed for locked files, and is "" for ones that only have restrictions. */
export async function describePdf(file: File, password?: string): Promise<Description> {
  const doc = await openPdf(file, password);
  const { doc: reader, close } = await openForDrawing(file, password);
  try {
    const [{ info, metadata }, attachments, outline, scripts] = await Promise.all([reader.getMetadata(), reader.getAttachments(), reader.getOutline(), reader.hasJSActions()]);
    const { PDFDateString } = await import("pdfjs-dist");
    const known = info as Record<string, unknown>;
    const show = (value: unknown) => {
      const date = typeof value === "string" && value.startsWith("D:") ? PDFDateString.toDateObject(value) : null;
      if (date) return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      return typeof value === "object" && value && "name" in value ? String(value.name) : String(value);
    };

    const sizes = new Map<string, number>();
    for (const page of doc.getPages()) {
      const { width, height } = page.getCropBox();
      const sides = [width, height].map((points) => Math.round((points / 72) * 25.4));
      if (page.getRotation().angle % 180) sides.reverse();
      const size = `${sides[0]} × ${sides[1]} mm`;
      const paper = PAPER[size] ?? (PAPER[`${sides[1]} × ${sides[0]} mm`] && `${PAPER[`${sides[1]} × ${sides[0]} mm`]} sideways`);
      const label = paper ? `${paper} (${size})` : size;
      sizes.set(label, (sizes.get(label) ?? 0) + 1);
    }

    const names: string[] = Object.values((attachments ?? {}) as Record<string, { filename: string }>).map(({ filename }) => filename);
    const photos = doc.context.enumerateIndirectObjects().filter(([, object]) => isJpeg(object) && withoutPhotoDetails(object.contents) !== object.contents).length;
    const yes = (value: unknown) => (value ? "Yes" : "No");
    return {
      file: [
        { name: "Name", value: file.name },
        { name: "Size", value: formatBytes(file.size) },
        { name: "Pages", value: String(doc.getPageCount()) },
        { name: "Page size", value: sizes.size === 1 ? [...sizes.keys()][0] : [...sizes].map(([size, count]) => `${size}: ${plural(count, "page")}`).join("\n") },
        { name: "PDF version", value: String(known.PDFFormatVersion) },
        ...(known.Language ? [{ name: "Language", value: String(known.Language) }] : []),
      ],
      details: [
        ...Object.entries(DETAILS).map(([key, label]) => ({ name: label, value: known[key] })),
        ...Object.entries((known.Custom ?? {}) as Record<string, unknown>).map(([key, value]) => ({ name: key, value })),
      ]
        .filter(({ value }) => value !== undefined && value !== null && value !== "")
        .map(({ name: label, value }) => ({ name: label, value: show(value) })),
      xmp: [...((metadata ?? []) as Iterable<[string, unknown]>)].map(([key, value]) => ({ name: key, value: Array.isArray(value) ? value.join(", ") : String(value) })).filter(({ value }) => value),
      contents: [
        { name: "Fillable form", value: yes(known.IsAcroFormPresent || known.IsXFAPresent) },
        { name: "Bookmarks", value: yes(outline?.length) },
        { name: "Attached files", value: names.length ? names.join("\n") : "No" },
        { name: "Scripts", value: yes(scripts) },
        { name: "Digital signature", value: known.IsSignaturesPresent ? "Yes, not checked here" : "No" },
        { name: "Photos with camera details", value: photos ? String(photos) : "No" },
      ],
      ...(password === undefined ? { permissions: [] } : await readProtection(file)),
    };
  } finally {
    close();
  }
}

/** The protection settings sit outside the encrypted part, so the file is read as it is. */
async function readProtection(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const context = await PDFParser.forBytesWithOptions(bytes, ParseSpeeds.Fast).parseDocument();
  const settings = context.lookup(context.trailerInfo.Encrypt, PDFDict);
  const number = (key: string, fallback: number) => settings.lookupMaybe(name(key), PDFNumber)?.asNumber() ?? fallback;
  const version = number("V", 0);
  const filters = settings.lookupMaybe(name("CF"), PDFDict)?.lookupMaybe(name("StdCF"), PDFDict);
  const aes = version === 5 || (version === 4 && filters?.get(name("CFM")) === name("AESV2"));
  const bits = version === 5 ? 256 : version === 4 ? 128 : number("Length", 40);

  const flags = number("P", -1);
  const early = number("R", 3) < 3; // the first version had only four settings
  const may = (bit: number, before: number) => (flags & (1 << ((early ? before : bit) - 1))) !== 0;
  return {
    encryption: aes ? `AES, ${bits}-bit` : `RC4, ${bits}-bit (outdated and weak)`,
    permissions: [
      { name: "Print", allowed: may(3, 3) },
      { name: "Print in high quality", allowed: may(3, 3) && may(12, 3) },
      { name: "Copy text and images", allowed: may(5, 5) },
      { name: "Edit the contents", allowed: may(4, 4) },
      { name: "Add comments", allowed: may(6, 6) },
      { name: "Fill in forms", allowed: may(9, 6) || may(6, 6) },
      { name: "Insert, delete and rotate pages", allowed: may(11, 4) || may(4, 4) },
    ],
  };
}

/**
 * Removes details about the document and how it was made, wherever they're kept: the main list, XMP blocks on any
 * object, data left by editing apps, and camera details inside photos. Older copies of all of these can also linger
 * unused in the file, so everything that nothing refers to is deleted too.
 */
export async function removeMetadata(file: File, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const { context } = doc;
  const { trailerInfo } = context;
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Removing metadata and checking the new PDF" });

  const removed = new Set<string>();
  const info = context.lookup(trailerInfo.Info);
  if (info instanceof PDFDict) for (const key of info.keys()) removed.add(REMOVED[key.decodeText()] ?? key.decodeText().toLowerCase());
  trailerInfo.Info = trailerInfo.ID = undefined;

  let photos = 0;
  const seen = new Set<PDFRef>();
  const queue: (PDFObject | undefined)[] = [trailerInfo.Root];
  while (queue.length) {
    const object = queue.pop();
    if (object instanceof PDFRef) {
      if (!seen.has(object)) queue.push(context.lookup(object));
      seen.add(object);
    } else if (object instanceof PDFArray) {
      for (const item of object.asArray()) queue.push(item);
    } else if (object instanceof PDFDict || object instanceof PDFStream) {
      const dict = object instanceof PDFStream ? object.dict : object;
      if (dict.delete(name("Metadata"))) removed.add("XMP metadata");
      if (dict.delete(name("PieceInfo"))) removed.add("data left by editing apps");
      dict.delete(name("LastModified"));
      if (isJpeg(object)) {
        const clean = withoutPhotoDetails(object.contents);
        if (clean !== object.contents) photos++;
        object.updateContents(clean);
      }
      for (const [, value] of dict.entries()) queue.push(value);
    }
  }
  if (photos) removed.add(`camera details in ${plural(photos, "photo")}`);
  context.largestObjectNumber = 0; // the file states this number, so it must match what is left
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (seen.has(ref)) context.largestObjectNumber = Math.max(context.largestObjectNumber, ref.objectNumber);
    else context.delete(ref);
  }
  return { ...(await savePdf(doc, signal)), removed: [...removed] };
}
