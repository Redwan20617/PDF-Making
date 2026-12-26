import {
  decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFPage, PDFPageLeaf, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFObject,
} from "@cantoo/pdf-lib";
import type { PageRef } from "@/lib/pages";

const name = PDFName.of;
const isName = (value: unknown): value is PDFName | PDFString | PDFHexString => value instanceof PDFName || value instanceof PDFString || value instanceof PDFHexString;
const nameText = (value: PDFName | PDFString | PDFHexString) => value.decodeText();

/** Pages may take their size, resources and rotation from a parent. Read the value that really applies. */
export function inherited(page: PDFPageLeaf) {
  return PDFPageLeaf.InheritableEntries.map((key) => [name(key), page.getInheritableAttribute(name(key))] as const).filter(([, value]) => value);
}

const isForm = (value: unknown): value is PDFStream => value instanceof PDFStream && value.dict.get(name("Subtype")) === name("Form");

/** Every /Name written in some drawing instructions, or undefined when they can't be read with certainty. */
function namesUsed(contents: PDFObject[], resources: PDFDict) {
  const used = new Set<PDFName>();
  const drawings = resources.lookup(name("XObject"));
  const fonts = resources.lookup(name("Font"));
  const queue = [...contents]; // grows: a drawing without resources of its own uses its page's
  for (const stream of queue) {
    if (!(stream instanceof PDFRawStream) || stream.dict.has(name("DecodeParms"))) return undefined;
    let text = "";
    try {
      for (const byte of chunksOf(decodePDFRawStream(stream).decode())) text += String.fromCharCode(...byte);
    } catch {
      return undefined;
    }
    for (const [, word] of text.matchAll(/\/([^\s\0()<>[\]{}/%]+)/g)) {
      const key = name(word);
      if (used.has(key)) continue;
      used.add(key);
      const drawing = drawings instanceof PDFDict ? drawings.lookup(key) : undefined;
      if (isForm(drawing) && !drawing.dict.has(name("Resources"))) queue.push(drawing);
      const font = fonts instanceof PDFDict ? fonts.lookup(key) : undefined;
      if (font instanceof PDFDict && font.get(name("Subtype")) === name("Type3") && !font.has(name("Resources"))) return undefined;
    }
  }
  return used;
}

function* chunksOf(bytes: Uint8Array) {
  for (let i = 0; i < bytes.length; i += 8192) yield bytes.subarray(i, i + 8192);
}

/**
 * Adds pages of `source` to `target`.
 *
 * pdf-lib's own copyPages follows links from page to page, so a page that was left out stays hidden in the file and
 * links between pages point at hidden duplicates. This copier swaps every page reference for the new page, and
 * drops whatever belongs only to pages that aren't included: their links, form fields, pictures and fonts.
 *
 * Returns true if it couldn't tell which pictures and fonts a page uses. It then keeps them all, so the new file may
 * still hold some that belong to pages left out. Tell the visitor.
 */
export function copyPages(target: PDFDocument, source: PDFDocument, refs: PageRef[]) {
  const from = source.context;
  const to = target.context;
  const pages = source.getPages();
  const wanted = new Set(refs.map(({ page }) => page));

  const copied = new Map<PDFRef, PDFRef>();
  const dropped = new Set<PDFRef>();
  pages.forEach((page, index) => {
    if (wanted.has(index)) copied.set(page.ref, to.nextRef());
    else {
      dropped.add(page.ref);
      for (const annotation of page.node.Annots()?.asArray() ?? []) if (annotation instanceof PDFRef) dropped.add(annotation);
    }
  });

  const { destination, targetOf } = destinationsOf(source);

  let leftovers = false;
  /** Documents often share one list of pictures and fonts between all pages. Take only what these contents use. */
  function copyResources(value: PDFObject, contents: PDFObject[]) {
    const resources = from.lookup(value);
    const used = dropped.size && resources instanceof PDFDict ? namesUsed(contents, resources) : undefined;
    if (!used || !(resources instanceof PDFDict)) {
      leftovers ||= dropped.size > 0 && resources instanceof PDFDict;
      return copy(value);
    }
    const result = to.obj({}) as PDFDict;
    for (const [key, group] of resources.entries()) {
      const list = from.lookup(group);
      if (!(list instanceof PDFDict) || key === name("ColorSpace")) result.set(key, copy(group)); // some color spaces apply without being named
      else {
        const kept = to.obj({}) as PDFDict;
        for (const [entry, item] of list.entries()) if (used.has(entry)) kept.set(entry, copy(item));
        result.set(key, kept);
      }
    }
    return result;
  }

  function copy(object: PDFObject): PDFObject {
    if (object instanceof PDFRef) {
      if (dropped.has(object)) return PDFNull;
      const known = copied.get(object);
      if (known) return known;
      const ref = to.nextRef();
      copied.set(object, ref);
      const value = from.lookup(object);
      if (value) to.assign(ref, copy(value));
      return ref;
    }
    if (object instanceof PDFDict) {
      const result = object.clone(to);
      const goTo = object.get(name("S")) === name("GoTo");
      result.delete(name("Kids")); // leads from a form field to its siblings on other pages
      for (const [key, value] of object.entries()) {
        if (key === name("Kids")) continue;
        const named = isName(from.lookup(value)) && (key === name("Dest") || (goTo && key === name("D")));
        result.set(key, copy((named && destination(value)) || value));
      }
      return result;
    }
    if (object instanceof PDFArray) {
      const result = object.clone(to);
      object.asArray().forEach((value, index) => result.set(index, copy(value)));
      return result;
    }
    if (object instanceof PDFStream) {
      const result = object.clone(to);
      for (const [key, value] of object.dict.entries()) {
        result.dict.set(key, isForm(object) && key === name("Resources") ? copyResources(value, [object]) : copy(value));
      }
      return result;
    }
    return object;
  }

  const used = new Set<number>();
  let last = { size: [595, 842] as [number, number], turn: 0 }; // a blank page copies the page before it
  if (pages[0]) last = { size: [pages[0].getWidth(), pages[0].getHeight()], turn: pages[0].getRotation().angle };
  for (const { page: index, turn = 0, size } of refs) {
    if (index === null) {
      target.addPage(size ?? last.size).setRotation(degrees(size ? turn : last.turn));
      continue;
    }
    const page = pages[index];
    last = { size: [page.getWidth(), page.getHeight()], turn: (page.getRotation().angle + turn) % 360 };
    const again = used.has(index);
    used.add(index);

    const leaf = page.node.clone(to) as PDFPageLeaf;
    const content = page.node.Contents();
    const contents = content instanceof PDFArray ? content.asArray().map((part) => from.lookup(part)!) : content ? [content] : [];
    for (const [key, value] of [...inherited(page.node), ...page.node.entries()]) {
      if (key === name("Parent") || key === name("Annots") || !value) continue;
      leaf.set(key, key === name("Resources") ? copyResources(value, contents) : copy(value));
    }
    leaf.delete(name("Parent"));
    leaf.delete(name("Annots"));

    const annotations = to.obj([]) as PDFArray;
    for (const entry of page.node.Annots()?.asArray() ?? []) {
      const dict = from.lookup(entry);
      if (!(dict instanceof PDFDict)) continue;
      const goal = dict.get(name("Subtype")) === name("Link") ? targetOf(dict)?.get(0) : undefined;
      if (goal instanceof PDFRef && dropped.has(goal)) continue; // a link to a page that isn't included
      // A page used twice needs its own annotations: each may belong to only one page.
      annotations.push(again ? to.register(copy(dict)) : copy(entry));
    }
    if (annotations.size()) leaf.set(name("Annots"), annotations);

    const ref = again ? to.nextRef() : copied.get(page.ref)!;
    to.assign(ref, leaf);
    const added = target.addPage(PDFPage.of(leaf, ref, target));
    if (turn) added.setRotation(degrees(last.turn));
  }
  return leftovers;
}

/** Finds out where links and bookmarks lead. */
export function destinationsOf(source: PDFDocument) {
  let known: Map<string, PDFObject> | undefined;
  /** Turns a destination into its [page, view…] form. */
  function destination(value?: PDFObject): PDFArray | undefined {
    let found = source.context.lookup(value);
    if (isName(found)) found = source.context.lookup((known ??= namedDestinations(source)).get(nameText(found)));
    if (found instanceof PDFDict) found = found.lookup(name("D"));
    return found instanceof PDFArray ? found : undefined;
  }
  function targetOf(dict: PDFDict) {
    const action = dict.lookup(name("A"));
    return destination(dict.get(name("Dest")) ?? (action instanceof PDFDict && action.get(name("S")) === name("GoTo") ? action.get(name("D")) : undefined));
  }
  return { destination, targetOf };
}

/** Everything in a name tree, in order. */
export function namesIn(tree?: PDFObject) {
  const found: [name: PDFObject, value: PDFObject][] = [];
  const seen = new Set<PDFObject>();
  const walk = (node?: PDFObject) => {
    if (!(node instanceof PDFDict) || seen.has(node)) return;
    seen.add(node);
    const names = node.lookup(name("Names"));
    if (names instanceof PDFArray) for (let i = 0; i + 1 < names.size(); i += 2) found.push([names.lookup(i)!, names.get(i + 1)]);
    const kids = node.lookup(name("Kids"));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i));
  };
  walk(tree);
  return found;
}

function namedDestinations(source: PDFDocument) {
  const found = new Map<string, PDFObject>();
  const old = source.catalog.lookup(name("Dests"));
  if (old instanceof PDFDict) for (const [key, value] of old.entries()) found.set(key.decodeText(), value);
  const names = source.catalog.lookup(name("Names"));
  if (names instanceof PDFDict) for (const [key, value] of namesIn(names.lookup(name("Dests")))) if (isName(key)) found.set(nameText(key), value);
  return found;
}
