import {
  decodePDFRawStream, degrees, PDFArray, PDFContentStream, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFPage, PDFPageLeaf, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFObject,
} from "@cantoo/pdf-lib";
import type { PageRef } from "@/lib/pages";

const name = PDFName.of;
const SHAPE = ["Type", "MediaBox", "CropBox", "Rotate", "UserUnit"].map(name);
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
  const queue = [...contents]; // grows: a drawing or a letter without resources of its own uses its page's
  for (const stream of queue) {
    const written = stream instanceof PDFContentStream; // by our own code, and not saved yet
    if (!written && (!(stream instanceof PDFRawStream) || stream.dict.has(name("DecodeParms")))) return undefined;
    let text = "";
    try {
      for (const byte of chunksOf(written ? stream.getUnencodedContents() : decodePDFRawStream(stream).decode())) text += String.fromCharCode(...byte);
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
      const shapes = font instanceof PDFDict && font.get(name("Subtype")) === name("Type3") && !font.has(name("Resources")) ? font.lookup(name("CharProcs")) : undefined;
      if (shapes instanceof PDFDict) queue.push(...shapes.keys().map((shape) => shapes.lookup(shape)!));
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
 * still hold some that belong to pages left out or kept bare. Tell the visitor.
 */
export function copyPages(target: PDFDocument, source: PDFDocument, refs: PageRef[]) {
  const from = source.context;
  const to = target.context;
  const pages = source.getPages();
  const wanted = new Set(refs.map(({ page }) => page));
  const bare = new Set(refs.filter((ref) => ref.bare).map(({ page }) => page));
  const trims = bare.size > 0 || pages.some((_, index) => !wanted.has(index));

  const copied = new Map<PDFRef, PDFRef>();
  const dropped = new Set<PDFRef>();
  pages.forEach((page, index) => {
    if (wanted.has(index)) copied.set(page.ref, to.nextRef());
    else dropped.add(page.ref);
    if (!wanted.has(index) || bare.has(index)) {
      for (const annotation of page.node.Annots()?.asArray() ?? []) if (annotation instanceof PDFRef) dropped.add(annotation);
    }
  });

  const { destination, targetOf } = destinationsOf(source);

  let leftovers = false;
  /** Documents often share one list of pictures and fonts between all pages. Take only what these contents use. */
  function copyResources(value: PDFObject, contents: PDFObject[]) {
    const resources = from.lookup(value);
    const used = trims && resources instanceof PDFDict ? namesUsed(contents, resources) : undefined;
    if (!used || !(resources instanceof PDFDict)) {
      leftovers ||= trims && resources instanceof PDFDict;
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
      const shapes = object.get(name("Subtype")) === name("Type3") ? object.lookup(name("CharProcs")) : undefined; // letters drawn like small pages
      result.delete(name("Kids")); // leads from a form field to its siblings on other pages
      for (const [key, value] of object.entries()) {
        if (key === name("Kids")) continue;
        const named = isName(from.lookup(value)) && (key === name("Dest") || (goTo && key === name("D")));
        if (shapes instanceof PDFDict && key === name("Resources")) result.set(key, copyResources(value, shapes.values().map((shape) => from.lookup(shape)!)));
        else result.set(key, copy((named && destination(value)) || value));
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
        result.dict.set(key, key === name("Resources") ? copyResources(value, [object]) : copy(value)); // of an embedded drawing or a pattern
      }
      return result;
    }
    return object;
  }

  const used = new Set<number>();
  let last = { size: [595, 842] as [number, number], turn: 0 }; // a blank page copies the page before it
  if (pages[0]) last = { size: [pages[0].getWidth(), pages[0].getHeight()], turn: pages[0].getRotation().angle };
  for (const { page: index, turn = 0, size, bare: empty } of refs) {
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
      if (key === name("Parent") || key === name("Annots") || !value || (empty && !SHAPE.includes(key))) continue;
      leaf.set(key, key === name("Resources") ? copyResources(value, contents) : copy(value));
    }
    leaf.delete(name("Parent"));
    leaf.delete(name("Annots"));
    if (empty) for (const key of leaf.keys()) if (!SHAPE.includes(key)) leaf.delete(key);

    const annotations = to.obj([]) as PDFArray;
    for (const entry of empty ? [] : (page.node.Annots()?.asArray() ?? [])) {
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
  copyLayers();
  return leftovers;

  /** What was hidden in the source stays hidden. Only layers that the copied pages use come along. */
  function copyLayers() {
    const layers = from.lookup(source.catalog.get(name("OCProperties")));
    const settings = layers instanceof PDFDict ? layers.lookup(name("D")) : undefined;
    if (!(layers instanceof PDFDict) || !(settings instanceof PDFDict)) return;
    const refsIn = (dict: PDFDict, key: string) => {
      const list = dict.lookup(name(key));
      return list instanceof PDFArray ? list.asArray().flatMap((entry) => (entry instanceof PDFRef && copied.has(entry) ? [entry] : [])) : [];
    };
    const all = refsIn(layers, "OCGs");
    if (!all.length) return;
    const shown = refsIn(settings, "ON");
    const hidden = settings.get(name("BaseState")) === name("OFF") ? all.filter((ref) => !shown.includes(ref)) : refsIn(settings, "OFF");
    const events = settings.lookup(name("AS")); // layers that show only on screen, or only in print
    const auto = (events instanceof PDFArray ? events.asArray() : []).flatMap((entry) => {
      const event = from.lookup(entry);
      const groups = event instanceof PDFDict ? refsIn(event, "OCGs") : [];
      return event instanceof PDFDict && groups.length ? [to.obj({ Event: copy(event.get(name("Event")) ?? name("View")), Category: copy(event.get(name("Category")) ?? to.obj([])), OCGs: groups.map(copy) })] : [];
    });

    // Merging adds the layers of each document to those before it.
    const known = target.catalog.lookup(name("OCProperties"));
    const list = known instanceof PDFDict ? known : (to.obj({ OCGs: [], D: { ON: [], OFF: [], Order: [], AS: [] } }) as PDFDict);
    target.catalog.set(name("OCProperties"), list);
    const add = (dict: PDFDict, key: string, values: PDFObject[]) => values.forEach((value) => dict.lookup(name(key), PDFArray).push(value));
    const state = list.lookup(name("D"), PDFDict);
    add(list, "OCGs", all.map(copy));
    add(state, "Order", all.map(copy));
    add(state, "OFF", hidden.map(copy));
    add(state, "AS", auto);
  }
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
