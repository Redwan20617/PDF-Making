import { inflateSync } from "node:zlib";
import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFString, StandardFonts } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { coversOf, isCovered, repeatsOn } from "@/lib/covers";
import type { Item } from "@/lib/editor";
import { act, choose, contains, download, expect, makePdf, on, pageTexts, pick, sheet, test, wholePage } from "./fixtures";

const SECRET = "Zakariya";
const name = PDFName.of;
const asFile = (fileName: string, bytes: Uint8Array) => ({ name: fileName, mimeType: "application/pdf", buffer: Buffer.from(bytes) });

async function open(page: Page, file: Parameters<typeof choose>[1]) {
  await page.goto("/tools/redact-pdf");
  await choose(page, file);
  await expect(page.getByRole("application")).toBeVisible();
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Delete what you covered?" });
async function save(page: Page) {
  if (!(await dialog(page).isVisible())) await act(page, "Redact PDF");
  await dialog(page).getByRole("button", { name: "Redact PDF" }).click();
  await expect(page.getByText("Your redacted PDF is ready")).toBeVisible({ timeout: 20_000 });
  const { name: fileName, bytes } = await download(page, "Download PDF");
  return { name: fileName, bytes, doc: await PDFDocument.load(bytes) };
}

/** The only picture on a page, and how dark it is at a point, given as parts of its width and height from the top left. */
function pictureOf(doc: PDFDocument, index: number) {
  const pictures = doc.getPage(index).node.Resources()!.lookup(name("XObject"), PDFDict).values().map((ref) => doc.context.lookup(ref) as PDFRawStream);
  expect(pictures).toHaveLength(1);
  const [{ dict, contents }] = pictures;
  const [width, height] = ["Width", "Height"].map((key) => dict.lookup(name(key), PDFNumber).asNumber());
  const parts = dict.get(name("ColorSpace")) === name("DeviceGray") ? 1 : 3;
  const pixels = inflateSync(contents);
  expect(pixels).toHaveLength(width * height * parts);
  return { width, height, at: (x: number, y: number) => pixels[(Math.floor(y * height) * width + Math.floor(x * width)) * parts] };
}

/** Repeats a name on the first page and in every other place that a new file could take along. */
async function makeLeakyPdf() {
  const doc = await PDFDocument.create();
  const { context, catalog } = doc;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [first, second] = [doc.addPage([300, 400]), doc.addPage([300, 400])];
  first.drawText(`Name: ${SECRET}, Dhaka`, { x: 20, y: 350, size: 14, font });
  second.drawText("Nothing private here", { x: 20, y: 350, size: 14, font });
  // One list of pictures for all pages, as many apps write it. Only the first page shows this one.
  const picture = context.register(context.flateStream(SECRET.repeat(8), { Type: "XObject", Subtype: "Image", Width: 8, Height: 8, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  first.node.setXObject(name("Private"), picture);
  second.node.set(name("Resources"), first.node.Resources()!);
  first.node.addContentStream(context.register(context.flateStream(`q 40 0 0 40 20 100 cm /Private Do Q /Span <</ActualText (${SECRET})>> BDC EMC`)));
  first.node.set(name("Thumb"), picture);
  second.node.set(name("PieceInfo"), context.obj({ App: { Private: PDFString.of(SECRET) } }));

  const field = doc.getForm().createTextField("person");
  field.setText(`Field ${SECRET}`);
  field.addToPage(first, { x: 20, y: 200, width: 150, height: 20 });
  const other = doc.getForm().createTextField("city");
  other.setText("Dhaka");
  other.addToPage(second, { x: 20, y: 200, width: 150, height: 20 });
  const mark = (page: typeof first, more: object) => page.node.addAnnot(context.register(context.obj({ Type: "Annot", Rect: [200, 300, 220, 320], ...more })));
  mark(first, { Subtype: "Text", Contents: PDFString.of(`Ask ${SECRET}`), T: PDFString.of(SECRET) });
  mark(first, { Subtype: "Link", A: { S: "URI", URI: PDFString.of(`mailto:${SECRET}@example.com`) } });
  mark(second, { Subtype: "Link", Dest: [first.ref, "Fit"] });

  doc.setTitle(SECRET);
  const outline = context.nextRef();
  const entry = context.register(context.obj({ Title: PDFString.of(SECRET), Parent: outline, Dest: [first.ref, "Fit"] }));
  context.assign(outline, context.obj({ Type: "Outlines", First: entry, Last: entry, Count: 1 }));
  catalog.set(name("Outlines"), outline);
  catalog.set(name("StructTreeRoot"), context.register(context.obj({ Type: "StructTreeRoot", K: [{ S: "Span", Pg: first.ref, ActualText: PDFString.of(SECRET) }] })));
  await doc.attach(Buffer.from(SECRET), "list.txt");
  return asFile("leaky.pdf", await doc.save());
}

test("deletes a name for good, wherever the file repeats it", async ({ page }) => {
  const file = await makeLeakyPdf();
  expect(contains(await PDFDocument.load(file.buffer), SECRET)).toBe(true);
  await open(page, file);
  await expect(page.getByRole("button", { name: "Redact PDF", exact: true })).toBeDisabled();
  await pick(page, "Find words");
  await page.getByLabel("Search this PDF").fill(SECRET.toLowerCase());
  await act(page, "Cover all 5"); // on the page, in the field, in the comment and its author, and in the address
  await expect(page.getByRole("button", { name: "All covered" })).toBeDisabled();
  await act(page, "Close search");
  await act(page, "Redact PDF");
  await expect(dialog(page)).toContainText("page 1 becomes a picture");
  await expect(dialog(page)).toContainText("This PDF has bookmarks, fillable form fields and attached files.");

  const { name: fileName, bytes, doc } = await save(page);
  expect(fileName).toBe("leaky-redacted.pdf");
  expect(contains(doc, SECRET)).toBe(false);
  expect(doc.getPages().map((one) => one.node.keys().map(String).sort())[0]).toEqual(["/Contents", "/MediaBox", "/Parent", "/Resources", "/Type"]);
  expect(await pageTexts(bytes)).toEqual([[], ["Nothing private here", "Dhaka"]]);
  // The link on the second page still leads to the first.
  expect(doc.getPage(1).node.Annots()!.lookup(0, PDFDict).lookup(name("Dest"))!.toString()).toContain(doc.getPage(0).ref.toString());

  const picture = pictureOf(doc, 0);
  expect([picture.width, picture.height]).toEqual([1250, 1667]); // 300 dots per inch
  expect(picture.at(0.3, 46 / 400)).toBe(0); // the name
  const words = Array.from({ length: 60 }, (_, i) => picture.at(0.07 + (i / 60) * 0.12, 46 / 400));
  expect(Math.min(...words)).toBeLessThan(100); // "Name:" can still be read
  expect(Math.max(...words)).toBe(255);
});

test("finds covered words that were forgotten somewhere else", async ({ page }) => {
  const doc = await PDFDocument.create();
  for (const text of ["Ruma lives here", "Rumana is someone else", "Call Ruma today"]) doc.addPage([300, 400]).drawText(text, { x: 20, y: 350, size: 14 });
  await open(page, asFile("names.pdf", await doc.save()));
  await wholePage(page);
  await pick(page, "Cover words");
  await expect(sheet(page)).toHaveAttribute("aria-busy", "false");
  await on(page, [[0.08, 0.115], [0.13, 0.115]]); // part of a word covers all of it
  await expect(page.getByRole("button", { name: "Covered: Ruma" })).toBeVisible();
  await act(page, "Redact PDF");
  await expect(dialog(page)).toContainText("Words that you covered are also in 1 other place, on page 3: “Ruma”.");
  await act(page, "Cover it too");
  await expect(dialog(page)).toContainText("pages 1, 3 become pictures");
  await expect(dialog(page)).not.toContainText("other place");
  expect(await pageTexts((await save(page)).bytes)).toEqual([[], ["Rumana is someone else"], []]);
});

test("covers an area where it's seen, on turned and cropped pages", async ({ page }) => {
  const doc = await PDFDocument.create();
  for (const turn of [0, 90, 180, 270]) {
    const [width, height] = turn % 180 ? [300, 400] : [400, 300];
    const one = doc.addPage([width + 100, height + 130]);
    one.setCropBox(70, 90, width, height);
    one.setRotation(degrees(turn));
  }
  await open(page, asFile("turned.pdf", await doc.save()));
  await wholePage(page);
  for (let place = 1; place <= 4; place++) {
    await sheet(page, place).scrollIntoViewIfNeeded();
    await pick(page, "Cover area");
    await on(page, [[0.5, 0.2], [0.9, 0.4]], place);
  }
  await expect(page.getByRole("button", { name: "Covered area" }).first()).toBeAttached();
  const saved = (await save(page)).doc;
  for (const [i, turn] of [0, 90, 180, 270].entries()) {
    const one = saved.getPage(i);
    expect(one.getRotation().angle).toBe(turn);
    expect(one.getCropBox()).toMatchObject({ x: 70, y: 90 });
    const { width, height, at } = pictureOf(saved, i); // as the page is seen
    expect(width / height).toBeCloseTo(4 / 3, 2);
    expect([at(0.52, 0.22), at(0.88, 0.38), at(0.46, 0.3), at(0.94, 0.3), at(0.7, 0.16), at(0.7, 0.44)]).toEqual([0, 0, 255, 255, 255, 255]);
    // The picture is put on the page turned back, so that turning the page shows it upright.
    const contents = one.node.Contents()!;
    const placing = Buffer.concat((contents instanceof PDFArray ? contents.asArray() : [contents]).map((part) => inflate(saved, part))).toString();
    expect(placing.replace(/\s+/g, " ")).toContain({ 0: "1 0 0 1 70 90 cm", 90: "0 1 -1 0 370 90 cm", 180: "-1 0 0 -1 470 390 cm", 270: "0 -1 1 0 70 490 cm" }[turn]!);
  }
});
function inflate(doc: PDFDocument, ref: Parameters<PDFDocument["context"]["lookup"]>[0]) {
  const { contents, dict } = doc.context.lookup(ref) as PDFRawStream;
  return dict.has(name("Filter")) ? inflateSync(contents) : Buffer.from(contents);
}

test("says which pages search can't read", async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]).drawText("Typed words", { x: 20, y: 350, size: 14 });
  doc.addPage([300, 400]); // as empty to a search as a scan
  const old = doc.addPage([300, 400]);
  old.drawText("Avgvi bvg", { x: 20, y: 350, size: 14 }); // Bangla in an old font, stored as English letters
  old.node.Resources()!.set(name("Font"), doc.context.obj(Object.fromEntries(old.node.Resources()!.lookup(name("Font"), PDFDict).keys().map((key) => [key.decodeText(), { Type: "Font", Subtype: "TrueType", BaseFont: "SutonnyMJ" }]))));
  await open(page, asFile("mixed.pdf", await doc.save()));
  await pick(page, "Find words");
  await page.getByLabel("Search this PDF").fill("typed");
  await expect(page.getByRole("search")).toContainText("Search can't read all words on pages 2-3. Look there yourself.");
  await act(page, "Cover this one");
  await act(page, "Close search");
  await act(page, "Redact PDF");
  await expect(dialog(page)).toContainText("Search can't read all words on pages 2-3.");
});

test("a box can be undone, chosen and deleted before anything is saved", async ({ page }) => {
  await open(page, await makePdf("plain.pdf", { pages: 1, width: 300 }));
  await wholePage(page);
  await pick(page, "Cover area");
  await on(page, [[0.2, 0.5], [0.6, 0.6]]);
  await on(page, [[0.2, 0.7], [0.6, 0.8]]);
  const covered = page.getByRole("button", { name: "Covered area" });
  await expect(covered).toHaveCount(2);
  await act(page, "Undo");
  await expect(covered).toHaveCount(1);
  await pick(page, "Select");
  await on(page, [[0.4, 0.55]]);
  await act(page, "Delete");
  await expect(covered).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Redact PDF", exact: true })).toBeDisabled();
});

test("knows what is covered, and which words come back", () => {
  const cells = [..."Mita, Mitali, mita"].map((text, i) => ({ text, piece: 0, box: { x: i * 10, y: 0, w: 10, h: 10 } }));
  const item = { id: 1, sheet: 1, turn: 0, kind: "mark", mark: "highlight", color: "#000", cover: true, text: "Mita,", boxes: [{ x: 0, y: 0, w: 40, h: 10 }] } satisfies Item;
  expect(repeatsOn({ cells }, [item])).toEqual([[0, 3], [14, 17]]); // not "Mitali"
  expect(repeatsOn({ cells }, [{ ...item, text: "Mi" }])).toEqual([]); // too short to mean anything
  const covers = coversOf([item]);
  const spot = { sheet: 1, boxes: [{ x: 2, y: 1, w: 30, h: 8 }] };
  expect(isCovered(spot, covers)).toBe(true);
  expect(isCovered({ ...spot, sheet: 2 }, covers)).toBe(false);
  expect(isCovered({ sheet: 1, boxes: [{ x: 20, y: 0, w: 40, h: 10 }] }, covers)).toBe(false); // half of it
});
