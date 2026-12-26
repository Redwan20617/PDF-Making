import { decodePDFRawStream, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import { distinct } from "@/lib/format";
import { namesIn } from "./copy-pages";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { PdfError } from "./error";

/** A file inside a PDF. `id` is its place in the list, which is the same each time the PDF is read. */
export type Attached = { id: number; name: string; /** What the PDF says. */ size?: number; about?: string; /** The page it's pinned to, counted from 0. */ page?: number };

const name = PDFName.of;
const said = (value?: PDFObject) => (value instanceof PDFString || value instanceof PDFHexString ? value.decodeText().trim() : "");

type Found = { spec: PDFDict; key?: PDFObject; page?: number };
/** Files are kept in a list of the document, pinned to a page, or both. */
function filesIn(doc: PDFDocument) {
  const found = new Map<PDFDict, Found>();
  const names = doc.catalog.lookup(name("Names"));
  if (names instanceof PDFDict) {
    for (const [key, value] of namesIn(names.lookup(name("EmbeddedFiles")))) {
      const spec = doc.context.lookup(value);
      if (spec instanceof PDFDict && !found.has(spec)) found.set(spec, { spec, key });
    }
  }
  doc.getPages().forEach((page, index) => {
    for (const pin of pinsOn(page.node.Annots(), doc)) {
      const known = found.get(pin.spec);
      if (known) known.page ??= index;
      else found.set(pin.spec, { spec: pin.spec, page: index });
    }
  });
  return [...found.values()].filter(({ spec }) => contentsOf(spec));
}

/** The paperclips on a page. */
const pinsOn = (annotations: PDFArray | undefined, { context }: PDFDocument) =>
  (annotations?.asArray() ?? []).flatMap((entry) => {
    const pin = context.lookup(entry);
    const spec = pin instanceof PDFDict && pin.get(name("Subtype")) === name("FileAttachment") ? pin.lookup(name("FS")) : undefined;
    return spec instanceof PDFDict ? [{ entry, spec }] : [];
  });

function contentsOf(spec: PDFDict) {
  const files = spec.lookup(name("EF"));
  if (!(files instanceof PDFDict)) return undefined;
  return ["UF", "F", "Unix", "Mac", "DOS"].map((key) => files.lookup(name(key))).find((file): file is PDFRawStream => file instanceof PDFRawStream);
}

function describe({ spec, key, page }: Found, id: number): Attached {
  const path = said(spec.lookup(name("UF"))) || said(spec.lookup(name("F"))) || said(key);
  const details = contentsOf(spec)!.dict.lookup(name("Params"));
  const size = details instanceof PDFDict ? details.lookup(name("Size")) : undefined;
  // Without the folders it once was in.
  return { id, page, name: path.split(/[\\/]/).pop()!.trim() || `File ${id + 1}`, size: size instanceof PDFNumber ? size.asNumber() : undefined, about: said(spec.lookup(name("Desc"))) || undefined };
}

export const listAttached = async (file: File, password?: string) => filesIn(await openPdf(file, password)).map(describe);

/** Takes files out of a PDF, as they were when they were attached. */
export async function readAttached(file: File, ids: number[], password?: string) {
  const all = filesIn(await openPdf(file, password));
  const files = ids.map((id) => {
    const { name: title } = describe(all[id], id);
    try {
      return { name: title, blob: new Blob([decodePDFRawStream(contentsOf(all[id].spec)!).decode() as Uint8Array<ArrayBuffer>]) };
    } catch {
      throw new PdfError(`${title} is damaged inside the PDF, so it can't be saved.`);
    }
  });
  const names = distinct(files.map((one) => one.name));
  return files.map((one, i) => ({ ...one, name: names[i] }));
}

/** Adds files to a PDF, and takes out others with everything that belongs to them. */
export async function changeAttached(file: File, { add, remove }: { add: File[]; remove: number[] }, { signal, onProgress }: WorkOptions = {}) {
  const steps = add.length + 2;
  onProgress?.({ step: 0, steps, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const { context, catalog } = doc;
  const before = filesIn(doc);
  const gone = new Set(remove.map((id) => before[id].spec));

  const names = catalog.lookup(name("Names")) instanceof PDFDict ? catalog.lookup(name("Names"), PDFDict) : (context.obj({}) as PDFDict);
  catalog.set(name("Names"), names);
  const list = namesIn(names.lookup(name("EmbeddedFiles"))).filter(([, value]) => !gone.has(context.lookup(value) as PDFDict));

  const taken = new Set([...before.filter(({ spec }) => !gone.has(spec)).map((one, id) => describe(one, id).name), ...list.map(([key]) => said(key))]);
  const titles = distinct([...taken, ...add.map((one) => one.name)]).slice(taken.size);
  for (const [order, one] of add.entries()) {
    signal?.throwIfAborted();
    onProgress?.({ step: order + 1, steps, label: `Attaching ${one.name}` });
    const small = await new Response(one.stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer().catch(() => {
      throw new PdfError(`${one.name} couldn't be read. If it's a folder, make a ZIP file of it first.`);
    });
    const contents = context.stream(new Uint8Array(small), {
      Type: "EmbeddedFile", Filter: "FlateDecode", ...(one.type && { Subtype: name(one.type) }),
      Params: { Size: one.size, ModDate: PDFString.fromDate(new Date(one.lastModified)) },
    });
    const title = PDFHexString.fromText(titles[order]);
    const ref = context.register(contents);
    list.push([title, context.register(context.obj({ Type: "Filespec", F: title, UF: title, EF: { F: ref, UF: ref } }))]);
  }
  signal?.throwIfAborted();
  onProgress?.({ step: steps - 1, steps, label: "Writing and checking the new PDF" });

  if (gone.size) {
    for (const page of doc.getPages()) {
      const annotations = page.node.Annots();
      const pins = new Set(pinsOn(annotations, doc).filter(({ spec }) => gone.has(spec)).map(({ entry }) => entry));
      const belongs = (entry: PDFObject) => {
        const parent = (context.lookup(entry) as PDFDict | undefined)?.get?.(name("Parent")); // its pop-up
        return pins.has(entry) || (!!parent && pins.has(parent));
      };
      if (annotations && pins.size) page.node.set(name("Annots"), context.obj(annotations.asArray().filter((entry) => !belongs(entry))));
      for (const pin of pins) if (pin instanceof PDFRef) context.delete(pin); // a description for screen readers may still point at it
    }
    for (const spec of gone) for (const key of ["EF", "RF"]) spec.delete(name(key)); // whatever else points at it finds nothing
    // Pages and pictures can say which files belong to them.
    for (const [, object] of context.enumerateIndirectObjects()) {
      const dict = object instanceof PDFStream ? object.dict : object;
      const own = dict instanceof PDFDict ? dict.lookup(name("AF")) : undefined;
      if (!(own instanceof PDFArray)) continue;
      const left = own.asArray().filter((entry) => !gone.has(context.lookup(entry) as PDFDict));
      if (left.length) (dict as PDFDict).set(name("AF"), context.obj(left));
      else (dict as PDFDict).delete(name("AF"));
    }
  }
  if (list.length) {
    // Readers look names up in order, so they have to be sorted by their bytes.
    const bytes = (key: PDFObject) => (key instanceof PDFString || key instanceof PDFHexString ? [...key.asBytes()].map((byte) => String.fromCharCode(byte)).join("") : "");
    const sorted = list.map(([key, value]) => ({ key, value, order: bytes(key) })).sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
    names.set(name("EmbeddedFiles"), context.obj({ Names: sorted.flatMap(({ key, value }) => [key, value]) }));
  } else {
    names.delete(name("EmbeddedFiles"));
    catalog.delete(name("Collection")); // or a portfolio opens as an empty list
  }
  if (gone.size) await dropUnused(doc);
  return savePdf(doc, signal);
}
