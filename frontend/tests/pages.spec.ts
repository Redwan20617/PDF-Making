import { randomBytes } from "node:crypto";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFOperator, PDFOperatorNames, PDFRawStream, PDFString, type PDFPage } from "@cantoo/pdf-lib";
import { expect, test } from "@playwright/test";
import { chunk, formatRanges, parseRanges } from "@/lib/pages";
import { arrangePages, splitBySize, splitPdf } from "@/lib/pdf/arrange";
import { mergePdfs } from "@/lib/pdf/merge";
import { contains, pageTexts } from "./fixtures";

const n = PDFName.of;
const SECRET = "TOPSECRET";

/**
 * Four pages, widths 201 to 204. Page 1 links to pages 2 and 3, directly and by name. Page 3 holds a secret in three
 * places that page 1 can reach: the page's own text, a form field grouped with one on page 1, and a picture in a list
 * of resources that every page shares.
 */
async function makeLinkedPdf() {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 4; i++) doc.addPage([200 + i, 300]).drawText(i === 3 ? SECRET : `page ${i}`, { x: 10, y: 250, size: 12 });
  const form = doc.getForm();
  form.createTextField("group.open").addToPage(doc.getPage(0), { x: 10, y: 50, width: 100, height: 20 });
  const field = form.createTextField("group.secret");
  field.setText(`${SECRET} field`);
  field.addToPage(doc.getPage(2), { x: 10, y: 50, width: 100, height: 20 });

  const { context, catalog } = doc;
  const drawing = (text: string, more = {}) => context.register(context.flateStream(text, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 50, 50], ...more }));
  const pictures = context.obj({ Open: drawing("/Inner Do"), Inner: drawing("0 0 9 9 re f"), Secret: drawing(`(${SECRET}) pop`) });
  const shared = context.register(context.obj({ XObject: pictures, Font: doc.getPage(0).node.Resources()!.get(n("Font"))! }));
  for (const page of doc.getPages()) page.node.set(n("Resources"), shared);
  doc.getPage(0).pushOperators(PDFOperator.of(PDFOperatorNames.DrawObject, [n("Open")]));
  doc.getPage(2).pushOperators(PDFOperator.of(PDFOperatorNames.DrawObject, [n("Secret")]));
  const goTo = (page: number) => context.obj([doc.getPage(page).ref, n("Fit")]);
  catalog.set(n("Names"), context.obj({ Dests: { Names: [PDFString.of("two"), goTo(1), PDFString.of("three"), context.obj({ D: goTo(2) })] } }));
  const link = (target: object, y: number) => context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [10, y, 100, y + 10], P: doc.getPage(0).ref, ...target }));
  doc.getPage(0).node.set(
    n("Annots"),
    context.obj([
      ...doc.getPage(0).node.Annots()!.asArray(),
      link({ Dest: goTo(1) }, 200),
      link({ Dest: goTo(2) }, 180),
      link({ A: { S: "GoTo", D: PDFString.of("two") } }, 160),
      link({ Dest: PDFString.of("three") }, 140),
      link({ A: { S: "URI", URI: PDFString.of("https://example.com") } }, 120),
    ]),
  );
  catalog.set(n("Outlines"), context.register(context.obj({ Type: "Outlines", Count: 0 })));
  return new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "linked.pdf");
}

const open = async (result: { blob: Blob }) => PDFDocument.load(await result.blob.arrayBuffer());
const widths = (doc: PDFDocument) => doc.getPages().map((page) => page.getWidth());

/** Where each link on a page goes: a page number, "web", or "named" when it still uses the document's own list of names. */
function links(doc: PDFDocument, page: PDFPage) {
  const refs = doc.getPages().map(({ ref }) => String(ref));
  return (page.node.Annots()?.asArray() ?? [])
    .map((ref) => doc.context.lookup(ref, PDFDict))
    .filter((dict) => dict.get(n("Subtype")) === n("Link"))
    .map((dict) => {
      const action = dict.lookupMaybe(n("A"), PDFDict);
      if (action?.has(n("URI"))) return "web";
      const target = (action ?? dict).lookup(n(action ? "D" : "Dest"));
      return target instanceof PDFArray ? refs.indexOf(String(target.get(0))) + 1 : "named";
    });
}

const pageObjects = (doc: PDFDocument) => doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.get(n("Type")) === n("Page")).length;

test("removed pages leave nothing behind in the file", async () => {
  const file = await makeLinkedPdf();
  expect(contains(await PDFDocument.load(await file.arrayBuffer()), SECRET)).toBe(true); // the search itself works
  const [split] = await splitPdf(file, [[0, 1]]);
  for (const result of [split, await arrangePages(file, [{ page: 0 }, { page: 1 }, { page: 3 }])]) {
    const doc = await open(result);
    expect(contains(doc, SECRET)).toBe(false);
    expect(pageObjects(doc)).toBe(doc.getPageCount());
    // What page 1 does use is still there, including a drawing used only by another drawing, and what its field looks like.
    const drawings = doc.getPage(0).node.Resources()!.lookup(n("XObject"), PDFDict);
    expect(drawings.keys().map((key) => key.decodeText().replace(/-\d+$/, "")).sort()).toEqual(["Inner", "Mark", "Open"]);
  }
});

test("says so when a page can't be separated from what others use", async () => {
  const doc = await PDFDocument.load(await (await makeLinkedPdf()).arrayBuffer());
  const content = doc.getPage(0).node.Contents()!;
  const stream = content instanceof PDFArray ? content.lookup(0, PDFRawStream) : (content as PDFRawStream);
  stream.dict.set(n("DecodeParms"), doc.context.obj({ Predictor: 1 }));
  const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "odd.pdf");
  expect((await arrangePages(file, [{ page: 0 }])).leftovers).toBe(true);
  expect((await arrangePages(file, [{ page: 1 }])).leftovers).toBe(false);
});

test("links follow their pages, and links to removed pages go away", async () => {
  const file = await makeLinkedPdf();
  const kept = await open(await arrangePages(file, [{ page: 1 }, { page: 0 }]));
  expect(widths(kept)).toEqual([202, 201]);
  expect(links(kept, kept.getPage(1))).toEqual([1, 1, "web"]);

  const merged = await open(await mergePdfs([file, file]));
  expect(links(merged, merged.getPage(0))).toEqual([2, 3, 2, 3, "web"]);
  expect(links(merged, merged.getPage(4))).toEqual([6, 7, 6, 7, "web"]);
  expect(pageObjects(merged)).toBe(8);
});

test("reordering and rotating keep bookmarks and form fields", async () => {
  const doc = await open(await arrangePages(await makeLinkedPdf(), [{ page: 3 }, { page: 2, turn: 90 }, { page: 1 }, { page: 0, turn: 270 }]));
  expect(widths(doc)).toEqual([204, 203, 202, 201]);
  expect(doc.getPages().map((page) => page.getRotation().angle)).toEqual([0, 90, 0, 270]);
  expect(doc.catalog.has(n("Outlines"))).toBe(true);
  expect(doc.getForm().getTextField("group.secret").getText()).toBe(`${SECRET} field`);
  expect(links(doc, doc.getPage(3))).toEqual([3, 2, "named", "named", "web"]);
  expect(doc.catalog.has(n("Names"))).toBe(true);
});

test("pages can be repeated and blank pages added", async () => {
  const doc = await open(await arrangePages(await makeLinkedPdf(), [{ page: 0 }, { page: null }, { page: 0, turn: 180 }]));
  expect(widths(doc)).toEqual([201, 201, 201]);
  expect(doc.getPage(2).getRotation().angle).toBe(180);
  const annotations = doc.getPages().flatMap((page) => page.node.Annots()?.asArray().map(String) ?? []);
  expect(new Set(annotations).size).toBe(annotations.length);
});

test("page size and rotation set on a parent survive", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([300, 500]);
  doc.addPage([300, 500]);
  for (const page of doc.getPages()) page.node.delete(n("MediaBox"));
  doc.catalog.Pages().set(n("MediaBox"), doc.context.obj([0, 0, 321, 432]));
  doc.catalog.Pages().set(n("Rotate"), doc.context.obj(90));
  const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "inherit.pdf");
  for (const plan of [[{ page: 1, turn: 90 }], [{ page: 1, turn: 90 }, { page: 0 }]]) {
    const page = (await open(await arrangePages(file, plan))).getPage(0);
    expect([page.getWidth(), page.getHeight(), page.getRotation().angle]).toEqual([321, 432, 180]);
  }
});

test("page ranges are read and written", () => {
  expect(parseRanges("1-3, 5", 9).groups).toEqual([[0, 1, 2], [4]]);
  expect(parseRanges("১–৩; ১০", 10).groups).toEqual([[0, 1, 2], [9]]);
  expect(parseRanges("  ", 9)).toEqual({ groups: [] });
  for (const bad of ["0", "10", "1-10", "3-1", "a", "1-", "1 2", "-3"]) expect(parseRanges(bad, 9).error, bad).toBeTruthy();
  expect(formatRanges([4, 0, 2, 1, 1])).toBe("1-3, 5");
  expect(chunk(5, 2)).toEqual([[0, 1], [2, 3], [4]]);
});

test("splitting by size fills each file and reports pages that don't fit", async () => {
  const doc = await PDFDocument.create();
  for (const size of [100, 100, 100, 400, 100]) {
    const noise = doc.context.register(doc.context.stream(randomBytes(size * 1000))); // can't be compressed
    doc.addPage([300, 400]).node.set(n("Noise"), noise);
  }
  const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "noise.pdf");
  const parts = await splitBySize(file, 250_000);
  expect(parts.map(({ from }) => from)).toEqual([[0, 1], [2], [3], [4]]);
  expect(parts.map(({ blob }) => blob.size <= 250_000)).toEqual([true, true, false, true]);
});

test("a blank page matches the page before it", async () => {
  const doc = await open(await arrangePages(await makeLinkedPdf(), [{ page: 1, turn: 90 }, { page: null }]));
  expect(widths(doc)).toEqual([202, 202]);
  expect(doc.getPage(1).getRotation().angle).toBe(90);
});

test("layers that are hidden stay hidden when pages are taken out or merged", async () => {
  const make = async (off: "OFF" | "ON") => {
    const doc = await PDFDocument.create();
    const { context, catalog } = doc;
    const [draft, plan, unused] = ["Draft", "Plan", "Unused"].map((title) => context.register(context.obj({ Type: "OCG", Name: PDFString.of(title) })));
    for (const layers of [{ Draft: draft, Plan: plan }, { Unused: unused }]) {
      const page = doc.addPage([300, 300]);
      page.node.set(n("Resources"), context.obj({ Properties: layers }));
      page.node.addContentStream(context.register(context.flateStream(Object.keys(layers).map((title) => `/OC /${title} BDC 0 0 9 9 re f EMC`).join(" "))));
    }
    // "Draft" is hidden: by name, or because everything is that isn't named.
    catalog.set(n("OCProperties"), context.obj({ OCGs: [draft, plan, unused], D: off === "OFF" ? { OFF: [draft] } : { BaseState: "OFF", ON: [plan] } }));
    return new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "layers.pdf");
  };
  const layers = async (blob: Blob) => {
    const doc = await PDFDocument.load(await blob.arrayBuffer());
    const all = doc.catalog.lookup(n("OCProperties"), PDFDict);
    const namesIn = (list: PDFArray) => list.asArray().map((ref) => doc.context.lookup(ref, PDFDict).lookup(n("Name"), PDFString).decodeText());
    return { all: namesIn(all.lookup(n("OCGs"), PDFArray)), hidden: namesIn(all.lookup(n("D"), PDFDict).lookup(n("OFF"), PDFArray)) };
  };
  for (const off of ["OFF", "ON"] as const) expect(await layers((await arrangePages(await make(off), [{ page: 0 }])).blob)).toEqual({ all: ["Draft", "Plan"], hidden: ["Draft"] });
  const both = await mergePdfs([await make("OFF"), await make("ON")]);
  expect(await layers(both.blob)).toEqual({ all: ["Draft", "Plan", "Unused", "Draft", "Plan", "Unused"], hidden: ["Draft", "Draft", "Unused"] });
});

test("answers in a form stay readable when pages are taken out, split or merged", async () => {
  const doc = await PDFDocument.create();
  const form = doc.getForm();
  for (const [i, answer] of ["Rahim", "Karim", "Fatema"].entries()) {
    const field = form.createTextField(`person ${i}`);
    field.setText(answer);
    field.addToPage(doc.addPage([300, 300]), { x: 20, y: 200, width: 150, height: 20 });
  }
  const box = form.createCheckBox("agreed");
  box.addToPage(doc.getPage(1), { x: 20, y: 100, width: 20, height: 20 });
  box.check();
  const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "form.pdf");
  const [first, second] = await splitPdf(file, [[0], [1, 2]]);
  const results = { [await words((await arrangePages(file, [{ page: 1 }])).blob)]: ["Karim"], [await words(first.blob)]: ["Rahim"], [await words(second.blob)]: ["Karim", "Fatema"], [await words((await mergePdfs([file, file])).blob)]: ["Rahim", "Karim", "Fatema", "Rahim", "Karim", "Fatema"] };
  for (const [found, expected] of Object.entries(results)) expect(found.split(",")).toEqual(expected);
  // They're part of the page now. Fields without their form are invisible in Chrome.
  const part = await PDFDocument.load(await second.blob.arrayBuffer());
  expect(part.catalog.has(n("AcroForm"))).toBe(false);
  for (const page of part.getPages()) expect(page.node.Annots()?.size() ?? 0).toBe(0);
  expect(contains(part, "Rahim")).toBe(false);
});

const words = async (blob: Blob) => (await pageTexts(new Uint8Array(await blob.arrayBuffer()))).flat().join();
