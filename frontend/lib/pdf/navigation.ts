import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFDocument, type PDFObject } from "@cantoo/pdf-lib";
import type { Bookmark } from "@/lib/bookmarks";
import { apply, type Goal, type LinkItem, type Point } from "@/lib/editor";
import { destinationsOf } from "./copy-pages";
import { dropUnused, openPdf, savePdf, type WorkOptions } from "./document";
import { boxThrough, toView } from "./form";
import { viewOf } from "./stamp";

const name = PDFName.of;
const said = (value?: PDFObject) => (value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined);

/** Finds the links and bookmarks of a PDF. */
export function readNavigation(doc: PDFDocument) {
  const { targetOf } = destinationsOf(doc);
  const places = new Map(doc.getPages().map(({ ref }, index) => [ref, index]));
  function goalOf(dict: PDFDict): Goal | undefined {
    const first = targetOf(dict)?.get(0);
    const page = first instanceof PDFRef ? places.get(first) : first instanceof PDFNumber && first.asNumber() < places.size ? first.asNumber() : undefined;
    if (page !== undefined) return { page };
    const action = dict.lookup(name("A"));
    const url = action instanceof PDFDict && action.lookup(name("S")) === name("URI") ? said(action.lookup(name("URI"))) : undefined;
    return url ? { url } : undefined;
  }

  const links = doc.getPages().flatMap((page, index) => {
    const matrix = toView(page);
    return (page.node.Annots()?.asArray() ?? []).flatMap((entry, from): Omit<LinkItem, "id">[] => {
      const dict = doc.context.lookup(entry);
      const area = dict instanceof PDFDict && dict.get(name("Subtype")) === name("Link") ? dict.lookup(name("Rect")) : undefined;
      if (!(area instanceof PDFArray) || area.size() < 4) return [];
      const [a, b, c, d] = area.asArray().map((_, i) => {
        const side = area.lookup(i);
        return side instanceof PDFNumber ? side.asNumber() : 0;
      });
      return [{ kind: "link", sheet: index + 1, turn: 0, ...boxThrough(matrix, [[a, b], [c, d]]), goal: goalOf(dict as PDFDict), from }];
    });
  });

  const outline = doc.catalog.lookup(name("Outlines"));
  const bookmarks: (Omit<Bookmark, "id"> & { dict: PDFDict })[] = [];
  const seen = new Set<PDFDict>();
  // Not with a function that calls itself, because a damaged list can be endlessly deep.
  const queue = outline instanceof PDFDict ? [{ dict: outline.lookup(name("First")), level: 0 }] : [];
  while (queue.length) {
    const { dict, level } = queue.pop()!;
    if (!(dict instanceof PDFDict) || seen.has(dict)) continue;
    seen.add(dict);
    const goal = goalOf(dict);
    bookmarks.push({ dict, level, from: bookmarks.length, title: said(dict.lookup(name("Title")))?.replace(/\s+/g, " ").trim() || "Untitled", page: goal && "page" in goal ? goal.page : undefined });
    queue.push({ dict: dict.lookup(name("Next")), level }, { dict: dict.lookup(name("First")), level: level + 1 });
  }
  return { links, bookmarks };
}

type Navigation = { links: LinkItem[]; bookmarks: Bookmark[] };

/** Saves changes to links and bookmarks. What wasn't changed stays exactly as it was. */
export async function saveNavigation(file: File, { links, bookmarks }: Navigation, { signal, onProgress }: WorkOptions = {}) {
  onProgress?.({ step: 0, steps: 2, label: `Reading ${file.name}` });
  const doc = await openPdf(file);
  const { context, catalog } = doc;
  const before = readNavigation(doc);
  signal?.throwIfAborted();
  onProgress?.({ step: 1, steps: 2, label: "Writing and checking the new PDF" });
  const text = PDFHexString.fromText;

  /** The top of a page, at the size the reader has chosen. */
  function top(index: number) {
    const page = doc.getPage(index);
    const { height, matrix } = viewOf(page);
    return context.obj([page.ref, "XYZ", ...apply(matrix, [0, height]), null]);
  }
  const lead = (dict: PDFDict, goal: Goal) => {
    for (const key of ["A", "Dest", "SE", "PA"]) dict.delete(name(key));
    if ("page" in goal) dict.set(name("Dest"), top(goal.page));
    else dict.set(name("A"), context.obj({ S: "URI", URI: PDFString.of(goal.url.replace(/[\\()]/g, "\\$&")) }));
  };

  const same = (a?: object, b?: object) => JSON.stringify(a) === JSON.stringify(b);
  const box = ({ x, y, w, h }: Omit<LinkItem, "id">) => ({ x, y, w, h });
  const uses = new Map<PDFObject, number>(); // a damaged file can have one link on several pages
  for (const page of doc.getPages()) for (const entry of page.node.Annots()?.asArray() ?? []) uses.set(entry, (uses.get(entry) ?? 0) + 1);
  doc.getPages().forEach((page, index) => {
    const [old, now] = [before.links, links].map((list) => list.filter(({ sheet }) => sheet === index + 1)) as [typeof before.links, LinkItem[]];
    const { height, matrix } = viewOf(page);
    const entries: (PDFObject | undefined)[] = page.node.Annots()?.asArray() ?? [];
    let changed = false;
    const write = (item: LinkItem, dict: PDFDict, turned: boolean, led: boolean) => {
      if (turned) {
        const spot = boxThrough(matrix, ([[item.x, height - item.y - item.h], [item.x + item.w, height - item.y]] as Point[]) as [Point, Point]);
        dict.set(name("Rect"), context.obj([spot.x, spot.y, spot.x + spot.w, spot.y + spot.h]));
        for (const key of ["QuadPoints", "AP"]) dict.delete(name(key)); // they describe the old place
      }
      if (led && item.goal) lead(dict, item.goal);
      changed = true;
      return dict;
    };
    for (const was of old) {
      const entry = entries[was.from!]!;
      const alone = entry instanceof PDFRef && uses.get(entry) === 1;
      const is = now.find(({ from }) => from === was.from);
      if (is && same(box(is), box(was)) && same(is.goal, was.goal)) continue;
      if (is) {
        const dict = write(is, context.lookup(entry, PDFDict).clone(context), !same(box(is), box(was)), !same(is.goal, was.goal));
        if (alone) context.assign(entry, dict); // a description for screen readers may point at it
        else entries[was.from!] = context.register(dict);
      } else {
        if (alone) context.delete(entry);
        entries[was.from!] = undefined;
        changed = true;
      }
    }
    for (const item of now) if (item.from === undefined && item.goal) entries.push(context.register(write(item, context.obj({ Type: "Annot", Subtype: "Link", Border: [0, 0, 0], F: 4, P: page.ref }) as PDFDict, true, true)));
    if (changed) page.node.set(name("Annots"), context.obj(entries.filter((entry) => entry !== undefined)));
  });

  if (!same(before.bookmarks.map(({ dict, ...one }) => one), bookmarks.map(({ id, ...one }) => one))) {
    const list = bookmarks.map((one) => {
      const was = one.from === undefined ? undefined : before.bookmarks[one.from];
      const dict = was ? was.dict.clone(context) : (context.obj({}) as PDFDict);
      const count = dict.lookup(name("Count"));
      const open = !(count instanceof PDFNumber && count.asNumber() < 0);
      for (const key of ["Parent", "Prev", "Next", "First", "Last", "Count"]) dict.delete(name(key));
      if (was?.title !== one.title) dict.set(name("Title"), text(one.title));
      if (one.page !== undefined && was?.page !== one.page) lead(dict, { page: one.page });
      return { dict, open, level: one.level, ref: context.register(dict), seen: 0 };
    });
    const root = { dict: context.obj({ Type: "Outlines" }) as PDFDict, open: true, level: -1, ref: context.nextRef(), seen: 0 };
    context.assign(root.ref, root.dict);
    const link = (dict: PDFDict, key: string, value: PDFRef) => dict.set(name(key), value);
    const above = [root]; // the last one of each level
    const last = new Map<PDFDict, (typeof list)[number]>();
    const parents = list.map((one) => {
      above.length = one.level + 1;
      const parent = above[one.level];
      above.push(one);
      const beside = last.get(parent.dict);
      link(one.dict, "Parent", parent.ref);
      if (beside) {
        link(one.dict, "Prev", beside.ref);
        link(beside.dict, "Next", one.ref);
      } else link(parent.dict, "First", one.ref);
      link(parent.dict, "Last", one.ref);
      last.set(parent.dict, one);
      return parent;
    });
    // How many show under each one: from the end, so that the lower levels are counted first.
    list.map((one, i) => [one, parents[i]] as const).reverse().forEach(([one, parent]) => {
      if (one.seen) one.dict.set(name("Count"), context.obj(one.open ? one.seen : -one.seen));
      parent.seen += 1 + (one.open ? one.seen : 0);
    });
    root.dict.set(name("Count"), context.obj(root.seen));
    if (list.length) catalog.set(name("Outlines"), root.ref);
    else catalog.delete(name("Outlines"));
    const mode = catalog.get(name("PageMode"));
    if (list.length && !before.bookmarks.length && (!mode || mode === name("UseNone"))) catalog.set(name("PageMode"), name("UseOutlines")); // readers show the first bookmarks right away
  }
  await dropUnused(doc);
  return savePdf(doc, signal);
}
