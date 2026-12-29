import { degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, rgb, StandardFonts } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { act, choose, contains, download, expect, makeImage, makePdf, on, pageTexts, pick, settle, sheet, show, test, wholePage, withOrientation } from "./fixtures";

const LINES = ["The quick brown fox jumps over", "Second line stays where it is", "Third line goes away"];

/** Three lines of text on each page. A page can be turned and cropped, as scanners and other apps leave them. */
async function letter({ pages = 1, turn = 0, crop = false } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([400, 500]);
    LINES.forEach((line, n) => page.drawText(line, { x: 60, y: 400 - n * 40, size: 18, font }));
    if (turn) page.setRotation(degrees(turn));
    if (crop) page.setCropBox(30, 40, 340, 420);
  }
  return { name: "letter.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

async function open(page: Page, file: Parameters<typeof choose>[1], tool = "pdf-editor") {
  await page.goto(`/tools/${tool}`);
  await choose(page, file);
  await expect(page.getByRole("application")).toBeVisible();
}
const field = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });

/** Waits until the words of the first page are read. The pointer shows that it's busy until then. */
const ready = (page: Page) => expect(sheet(page)).toHaveAttribute("aria-busy", "false");

async function save(page: Page) {
  await act(page, "Save PDF");
  await expect(page.getByText(/^Your (edited|annotated) PDF is ready$/)).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  return { name, bytes, file: { name, mimeType: "application/pdf", buffer: bytes }, doc: await PDFDocument.load(bytes) };
}
/** The fonts of the first page. When no more were added, its text still uses the file's own. */
const fonts = (doc: PDFDocument) => doc.getPage(0).node.Resources()!.lookup(PDFName.of("Font"), PDFDict).keys();
const comments = (doc: PDFDocument, page = 0) => {
  const list = doc.getPage(page).node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  return Array.from({ length: list?.size() ?? 0 }, (_, i) => list!.lookup(i, PDFDict)).map((dict) => ({
    kind: dict.lookup(PDFName.of("Subtype"))!.toString(),
    text: dict.lookupMaybe(PDFName.of("Contents"), PDFHexString)?.decodeText(),
    has: (key: string) => dict.has(PDFName.of(key)),
    list: (key: string) => dict.lookup(PDFName.of(key), PDFArray).asArray().map(Number),
  }));
};

/** Everything on the first page, the way a reader copies it. */
async function copied(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { items } = await (await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(1)).getTextContent();
  return items.map((item) => ("str" in item ? item.str : "")).join("");
}

/** How much of a page looks different, comparing what's on the screen now with an earlier picture. */
async function difference(page: Page, before: Buffer, place = 1) {
  const now = await sheet(page, place).screenshot();
  return page.evaluate(async (pictures) => {
    const [a, b] = await Promise.all(
      pictures.map(async (data) => {
        const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (part) => part.charCodeAt(0))]));
        const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d")!;
        context.drawImage(picture, 0, 0);
        return context.getImageData(0, 0, picture.width, picture.height);
      }),
    );
    if (a.width !== b.width || a.height !== b.height) return 1;
    let different = 0;
    for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].some((part) => Math.abs(a.data[i + part] - b.data[i + part]) > 90)) different++;
    return different / (a.data.length / 4);
  }, [before.toString("base64"), now.toString("base64")]);
}

test("changes words that are already in the PDF, and takes the old ones out", async ({ page }) => {
  const original = await letter();
  await open(page, original);
  await wholePage(page);
  await pick(page, "Edit PDF");
  await page.getByRole("button", { name: `Change: ${LINES[0]}` }).click();
  await field(page).fill("The brown fox jumps over quick hoops");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: `Change: ${LINES[2]}` }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  // The old picture of the page stays until the new one is ready, so wait until the third line is gone from it. The first is on two rows now, so the second is lower.
  const empty = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, canvas.height * 0.345, canvas.width, canvas.height * 0.08).data.every((part) => part === 255);
  await expect.poll(() => page.locator("[data-scroller] canvas").evaluate(empty)).toBe(true);
  const seen = await sheet(page).screenshot();

  const { name, bytes, file, doc } = await save(page);
  expect(name).toBe("letter-edited.pdf");
  const [texts] = await pageTexts(bytes);
  expect(texts.join("").replace(/\s/g, "")).toBe(`${LINES[1]}The brown fox jumps over quick hoops`.replace(/\s/g, ""));
  for (const gone of [LINES[0], LINES[2]]) expect(contains(doc, gone)).toBe(false);
  expect(fonts(doc)).toEqual(fonts(await PDFDocument.load(original.buffer)));

  await open(page, file);
  await wholePage(page);
  await expect.poll(() => difference(page, seen)).toBeLessThan(0.002);
});

test("says when the PDF's own font lacks a letter, and uses a similar one", async ({ page }) => {
  await open(page, await letter());
  await pick(page, "Edit PDF");
  await page.getByRole("button", { name: `Change: ${LINES[1]}` }).click();
  await field(page).fill("Second line stays, নতুন লেখা");
  await expect(page.getByText("The PDF's own font doesn't have all these letters")).toBeVisible();
  const { bytes } = await save(page);
  expect(await copied(bytes)).toContain("Second line stays, নতুন লেখা");
});

test("letters whose meaning the file doesn't tell aren't used to write", async ({ page }) => {
  // The font's list leaves out "!" and what stands where a space should be. The second is a "হ", as the text next to it says.
  const doc = await PDFDocument.create();
  const { context } = doc;
  const one = doc.addPage([400, 500]);
  const list = context.register(context.flateStream("1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <41> <5A> <0041> endbfrange endcmap"));
  one.node.set(PDFName.of("Resources"), context.obj({ Font: { F: context.register(context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", ToUnicode: list })) } }));
  one.node.set(PDFName.of("Contents"), context.register(context.flateStream("BT /F 20 Tf 60 400 Td (AB!) Tj 0 -100 Td /Span <</ActualText <FEFF09B9>>> BDC ( ) Tj EMC (CD) Tj ET")));
  await open(page, { name: "partly.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await pick(page, "Edit PDF");
  const similar = page.getByText("The PDF's own font doesn't have all these letters");
  await page.getByRole("button", { name: "Change: AB!" }).click();
  await field(page).fill("AB! A");
  await expect(field(page)).toHaveValue("AB! A");
  await expect(similar).toBeHidden();
  await field(page).fill("AB! !");
  await expect(similar).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Change: হCD" }).click();
  await field(page).fill("হCD D");
  // The letter keeps its width: 0.278 of its height.
  await expect.poll(() => sheet(page).locator("text tspan").evaluateAll((letters) => letters.slice(-5).map((letter) => Math.round(Number(letter.getAttribute("x")))))).toContain(6);
  expect(contains((await save(page)).doc, "/ActualText <feff09b900430044>")).toBe(true);
  // A broken list doesn't keep the words from being read.
  one.node.Resources()!.lookup(PDFName.of("Font"), PDFDict).lookup(PDFName.of("F"), PDFDict).set(PDFName.of("ToUnicode"), context.register(context.stream("broken", { Filter: "FlateDecode" })));
  await open(page, { name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await pick(page, "Edit PDF");
  await expect(page.getByRole("button", { name: "Change: AB!" })).toBeVisible();
});

const PARAGRAPH = ["Rice prices rose again in the northern", "districts last week. Farmers say that the", "early rain washed away a third of what they", "had sown, and that seed is hard to find."];

/** A paragraph with a bold word in it, and a line below it. */
async function report() {
  const doc = await PDFDocument.create();
  const [font, bold] = [await doc.embedFont(StandardFonts.TimesRoman), await doc.embedFont(StandardFonts.TimesRomanBold)];
  const page = doc.addPage([400, 500]);
  PARAGRAPH.forEach((row, i) => {
    let x = 50;
    for (const part of row.split(/(Farmers)/)) {
      const used = part === "Farmers" ? bold : font;
      page.drawText(part, { x, y: 400 - i * 18, size: 15, font: used });
      x += used.widthOfTextAtSize(part, 15);
    }
  });
  page.drawText("Page 1", { x: 180, y: 40, size: 15, font });
  return { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

test("what's below a paragraph moves down when it gets longer, and back when it doesn't", async ({ page }) => {
  const doc = await PDFDocument.load((await report()).buffer);
  const [first, font] = [doc.getPage(0), await doc.embedFont(StandardFonts.TimesRoman)];
  first.drawText("Signed by the chairman", { x: 50, y: 300, size: 15, font });
  first.drawRectangle({ x: 50, y: 230, width: 100, height: 40, color: rgb(0, 0, 1) });
  first.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [50, 296, 200, 312], Border: [0, 0, 0], A: { S: "URI", URI: PDFHexString.fromText("https://example.com") } }))]));
  await open(page, { name: "notice.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await wholePage(page);
  await pick(page, "Edit PDF");
  const top = (text: string) => async () => Math.round(Number(await page.getByRole("button", { name: `Change: ${text}` }).getAttribute("y")));
  const [signed, foot] = [top("Signed by the chairman"), top("Page 1")];
  const [high, low] = [await signed(), await foot()];
  /** How far down the page the blue drawing begins. */
  const drawing = () =>
    page.locator("[data-scroller] canvas").evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext("2d")!.getImageData(canvas.width / 4, 0, 1, canvas.height);
      for (let y = 0; y < canvas.height; y++) if (data[y * 4] < 50 && data[y * 4 + 2] > 200) return Math.round((y / canvas.height) * 500);
    });
  await expect.poll(drawing).toBe(230);

  await page.getByRole("button", { name: /^Change: Rice/ }).click();
  await field(page).press("ControlOrMeta+End");
  await page.keyboard.type(" They ask for help before the winter comes, and so do most people in the towns.");
  await expect.poll(signed).toBe(high + 36); // two rows
  expect(await foot()).toBe(low);
  await expect.poll(drawing).toBe(266);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(signed).toBe(high);
  await expect.poll(drawing).toBe(230);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(signed).toBe(high + 36);

  // What moved can be changed itself, and stays where it is then.
  await page.getByRole("button", { name: "Change: Signed by the chairman" }).click();
  await field(page).press("ControlOrMeta+End");
  await page.keyboard.type(" and me");
  await page.keyboard.press("Escape");
  const { bytes, doc: saved } = await save(page);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { items } = await (await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(1)).getTextContent();
  const heightOf = (text: string) => items.flatMap((item) => ("str" in item && item.str.includes(text) ? [Math.round(item.transform[5])] : []));
  expect([heightOf("Rice"), heightOf("Signed"), heightOf("Page 1")]).toEqual([[400], [264], [40]]);
  expect(comments(saved)[0].list("Rect")).toEqual([50, 260, 200, 276]);
});

test("what moves down on a turned and cropped page is saved as it's shown", async ({ page }) => {
  // Written from the bottom to the top of the paper, and turned to be read.
  const doc = await PDFDocument.create();
  const [sideways, font] = [doc.addPage([500, 400]), await doc.embedFont(StandardFonts.TimesRoman)];
  LINES.forEach((line, n) => sideways.drawText(line, { x: 100 + n * 40, y: 60, size: 18, font, rotate: degrees(90) }));
  sideways.setRotation(degrees(90));
  sideways.setCropBox(30, 20, 440, 360);
  await open(page, { name: "turned.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await wholePage(page);
  await pick(page, "Edit PDF");
  const second = page.getByRole("button", { name: `Change: ${LINES[1]}` });
  await page.getByRole("button", { name: `Change: ${LINES[0]}` }).click();
  const before = Number(await second.getAttribute("y"));
  await field(page).fill(LINES[0] + "\nand more\nand more");
  await expect.poll(async () => Number(await second.getAttribute("y"))).toBeGreaterThan(before + 30);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await pick(page, "Select");
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400); // the page is drawn again after it was changed
  const seen = await sheet(page).screenshot();
  const { bytes, file } = await save(page);
  expect((await copied(bytes)).replace(/\s/g, "")).toContain(LINES[1].replace(/\s/g, ""));
  await open(page, file);
  await wholePage(page);
  await expect.poll(() => difference(page, seen)).toBeLessThan(0.002);
});

/** Paragraphs of two rows between a header and a page number. Every page is full, apart from the last one. */
async function story(pages: number, last = 3) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  for (let n = 1; n <= pages; n++) {
    const page = doc.addPage([400, 500]);
    const write = (text: string, y: number) => page.drawText(text, { x: 60, y, size: 14, font });
    write("The story of the north", 470);
    for (let part = 1; part <= (n === pages ? last : 8); part++) [`Part ${n}.${part} tells how farmer ${"ABCDEFGHIJKLMNOPQRSTUVWX"[n * 8 + part - 9]} went on with the`, `work that ${"abcdefghijklmnopqrstuvwx"[n * 8 + part - 9]} began.`].forEach((row, i) => write(row, 474 - part * 44 - i * 16));
    write(`Page ${n}`, 40);
  }
  return { name: "story.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}
const part = (page: Page, name: string, on = 1) => sheet(page, on).getByRole("button", { name: `Change: Part ${name}` });
const textsOf = async (bytes: Uint8Array) => (await pageTexts(bytes)).map((texts) => texts.join(" ").replace(/\s+/g, " "));

test("text goes on to the next page when a paragraph gets longer, and comes back", async ({ page }) => {
  await open(page, await story(3));
  await pick(page, "Edit PDF");
  await part(page, "1.2").click();
  await field(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("\nMore came every year.".repeat(4)); // four rows of 16 points: two paragraphs have no room any more
  await show(page, 2);
  await expect(part(page, "1.7", 2)).toBeVisible();
  await expect(part(page, "2.6", 2)).toHaveCount(1);
  await show(page, 3);
  await expect(part(page, "2.7", 3)).toBeVisible();
  await expect(page.locator("[data-sheet]")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await show(page, 2);
  await expect(part(page, "2.7", 2)).toHaveCount(1);
  await expect(part(page, "1.7", 2)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");

  // What went on to the next page can be changed there, and pushes that page down itself.
  await part(page, "1.8", 2).click();
  await field(page).press("ControlOrMeta+End");
  await page.keyboard.insertText(" So did their children, and all who came after them.");
  await expect(part(page, "2.5", 2)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await pick(page, "Select");
  await wholePage(page, 2);
  await page.waitForTimeout(400); // the page is drawn again after it was changed
  const seen = await sheet(page, 2).screenshot();

  const { bytes, file, doc } = await save(page);
  const [first, second, third] = await textsOf(bytes);
  expect(doc.getPageCount()).toBe(3);
  expect(first).toMatch(/^The story of the north Part 1\.1.*Part 1\.6.*Page 1.*More came/);
  expect(first).not.toMatch(/1\.7|1\.8|children/);
  // The first row of 2.6 still has room, and the second goes on to the next page.
  const found = (text: string) => text.match(/Part \d\.\d|The story|Page \d|all who|that n began/g)!.sort();
  expect(found(second)).toEqual(["Page 2", "Part 1.7", "Part 1.8", "Part 2.1", "Part 2.2", "Part 2.3", "Part 2.4", "Part 2.5", "Part 2.6", "The story", "all who"]);
  expect(found(third)).toEqual(["Page 3", "Part 2.7", "Part 2.8", "Part 3.1", "Part 3.2", "Part 3.3", "The story", "that n began"]);
  await open(page, file);
  await wholePage(page, 2);
  await expect.poll(() => difference(page, seen, 2)).toBeLessThan(0.002);
});

test("what's below settles by itself when a font arrives late", async ({ page }) => {
  let arrive = () => {};
  const waits = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(/\/fonts\/.*\.ttf/, async (route) => {
    await waits;
    await route.continue();
  });
  await open(page, await story(2, 8));
  await pick(page, "Edit PDF");
  await part(page, "1.2").click();
  await field(page).press("ControlOrMeta+End");
  await page.keyboard.insertText(" এবং আরও কিছু নতুন কথা".repeat(16)); // the PDF's own font has no Bangla
  const top = async () => Math.round((await part(page, "1.4").boundingBox())!.y - (await page.locator("[data-sheet]").first().boundingBox())!.y);
  const before = await top();
  arrive();
  await expect.poll(top).not.toBe(before);
  const settled = await top();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  expect(await top()).toBe(settled);
});

test("a paragraph that's longer than its page goes on to a new one", async ({ page }) => {
  await open(page, await story(2, 8));
  await pick(page, "Edit PDF");
  await show(page, 2);
  await part(page, "2.7", 2).click();
  await field(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("\nOne more year.".repeat(5));
  const sheets = page.locator("[data-sheet]");
  await expect(sheets).toHaveCount(3);
  // The cursor goes where the new page is clicked: into the first row, which is the third of the new ones.
  await show(page, 3);
  await wholePage(page, 3);
  await expect(part(page, "2.8", 3)).toHaveCount(1);
  const box = (await sheets.nth(2).boundingBox())!;
  const at = (x: number, y: number) => [box.x + (x / 400) * box.width, box.y + (y / 500) * box.height] as const;
  await page.mouse.click(...at(89, 66));
  await page.keyboard.type("long ");
  const rows = (await field(page).inputValue()).split("\n");
  expect(rows.indexOf("One long more year.")).toBeGreaterThan(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // The new page has the header, but not the page number, and is part of the saved file.
  const { bytes, doc } = await save(page);
  const texts = await textsOf(bytes);
  expect(doc.getPageCount()).toBe(3);
  expect(texts[2]).toMatch(/The story of the north/);
  expect(texts[2]).toMatch(/Part 2\.8/);
  expect(texts[2]).toMatch(/One long more year/);
  expect(texts[2]).not.toMatch(/Page/);
  expect(texts[1]).not.toMatch(/2\.8|long/);
  expect(texts.join(" ").match(/One (long )?more year/g)).toHaveLength(5);

  // Without the long paragraph, the page isn't needed any more.
  await act(page, "Keep editing");
  await pick(page, "Edit PDF");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(sheets).toHaveCount(2);
});

test("says when text can't go on to the next page", async ({ page }) => {
  // Two columns side by side.
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const one = doc.addPage([400, 500]);
  for (const x of [30, 220]) for (let row = 0; row < 20; row++) one.drawText(row % 5 ? "went on with the work" : `Part ${x} ${row / 5}`, { x, y: 440 - row * 16 - Math.floor(row / 5) * 14, size: 13, font });
  await open(page, { name: "columns.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await pick(page, "Edit PDF");
  await part(page, "30 0").click();
  const full = page.getByText("This page has no more room");
  await field(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("\nand more");
  await expect(part(page, "30 1")).toBeVisible();
  await expect(full).toBeHidden();
  await page.keyboard.insertText("\nand more".repeat(30));
  await expect(full).toBeVisible();
  await expect(page.locator("[data-sheet]")).toHaveCount(1);
});

test("changes a whole paragraph: the words after a change move along", async ({ page }) => {
  const original = await report();
  await open(page, original);
  await wholePage(page);
  const before = await sheet(page).screenshot();
  await pick(page, "Edit PDF");
  await expect(page.getByRole("button", { name: /^Change: / })).toHaveCount(2);
  // The cursor goes where the text is clicked: here, right behind the first word of the second row.
  const box = (await sheet(page).boundingBox())!;
  const at = (x: number, y: number) => [box.x + (x / 400) * box.width, box.y + (y / 500) * box.height] as const;
  await page.mouse.click(...at(97, 114));
  await expect(field(page)).toHaveValue(PARAGRAPH.join(" "));
  await expect(field(page)).toBeFocused();
  // Opening it doesn't change how it looks.
  await page.addStyleTag({ content: "[data-scroller] textarea, [data-scroller] textarea ~ *, [data-line], span.bg-ink { opacity: 0 !important }" });
  await expect.poll(() => difference(page, before)).toBeLessThan(0.006); // letters can be a part of a pixel off
  await expect(sheet(page).locator("text[font-weight='700']")).toHaveText("Farmers");
  await page.keyboard.type(" and towns");
  // Up, down, to the end of the row, and a part chosen with the mouse.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.type(",");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");
  await page.keyboard.type("its ");
  await page.mouse.move(...at(50, 95));
  await page.mouse.down();
  await page.mouse.move(...at(79, 95), { steps: 4 });
  await page.mouse.up();
  await page.keyboard.type("Rare");
  const typed = await field(page).inputValue();
  expect(typed).toMatch(/^Rare prices rose again in the northern its districts and towns last week\. Farmers say that/);
  expect(typed.replace("Rare", "Rice").replace("its ", "").replace(" and towns", "").replace(/([a-z]),(?! and)/, "$1")).toBe(PARAGRAPH.join(" "));
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.mouse.move(1, 1);
  const seen = await sheet(page).screenshot();
  const { bytes, file, doc } = await save(page);
  const words = (await copied(bytes)).replace(/\s+/g, "");
  expect(words).toContain(typed.replace(/\s+/g, ""));
  expect(words.match(/prices/g)).toHaveLength(1); // the old rows are gone
  expect(fonts(doc)).toEqual(fonts(await PDFDocument.load(original.buffer)));
  await open(page, file);
  await wholePage(page);
  await expect.poll(() => difference(page, seen)).toBeLessThan(0.006);
});

test("moves, resizes, replaces and deletes pictures that are already in the PDF", async ({ page }) => {
  const doc = await PDFDocument.create();
  const one = doc.addPage([400, 500]);
  one.drawImage(await doc.embedPng(await makeImage(page, "image/png")), { x: 40, y: 380, width: 100, height: 60 });
  one.drawText("Words over the picture", { x: 50, y: 400, size: 16, font: await doc.embedFont(StandardFonts.TimesRoman) });
  const original = { name: "logo.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
  const pictures = (saved: PDFDocument) => saved.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")).length;

  await open(page, original);
  await wholePage(page);
  const start = await sheet(page).screenshot();
  await pick(page, "Edit PDF");
  const picture = page.getByRole("button", { name: /Picture$/ });
  const box = async () => {
    const [{ x, y, width, height }, area] = [(await picture.boundingBox())!, (await sheet(page).boundingBox())!];
    return [(x - area.x) / area.width, (y - area.y) / area.height, width / area.width, height / area.height].map((part) => Math.round(part * 100) / 100);
  };
  expect(await box()).toEqual([0.1, 0.12, 0.25, 0.12]);
  // Choosing it, and leaving it as it is, changes nothing.
  await on(page, [[0.2, 0.14]]);
  await expect(picture).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();

  await on(page, [[0.2, 0.14], [0.6, 0.54]]);
  expect(await box()).toEqual([0.5, 0.52, 0.25, 0.12]);
  await on(page, [[0.75, 0.64], [0.9, 0.712]]); // its corner
  expect(await box()).toEqual([0.5, 0.52, 0.4, 0.19]);
  await expect(sheet(page).locator("image")).toHaveCount(0); // the page itself shows it again
  await page.keyboard.press("Escape");
  await pick(page, "Select");
  await page.mouse.move(1, 1);
  const seen = await sheet(page).screenshot();
  const { file, doc: moved } = await save(page);
  expect(await pageTexts(file.buffer)).toEqual([["Words over the picture"]]);
  expect(pictures(moved)).toBe(1);
  await open(page, file);
  await wholePage(page);
  await expect.poll(() => difference(page, seen)).toBeLessThan(0.004);

  // Another one takes its place, keeps its own proportions, and the old one leaves the file.
  await pick(page, "Edit PDF");
  await picture.focus();
  await page.keyboard.press("Enter");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), act(page, "Replace")]);
  await chooser.setFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: withOrientation(await makeImage(page, "image/jpeg"), 6) });
  await expect.poll(box).toEqual([0.61, 0.52, 0.18, 0.24].map((part) => expect.closeTo(part, 1)));
  const replaced = await save(page);
  expect(pictures(replaced.doc)).toBe(1);
  expect(replaced.doc.context.enumerateIndirectObjects().some(([, object]) => object instanceof PDFRawStream && String(object.dict.get(PDFName.of("Filter"))) === "/DCTDecode")).toBe(true);

  // Deleting can be undone.
  await open(page, original);
  await wholePage(page);
  await pick(page, "Edit PDF");
  await ready(page);
  await on(page, [[0.2, 0.14]]);
  await act(page, "Duplicate");
  await expect(picture).toHaveCount(2);
  await act(page, "Delete");
  await expect(picture).toHaveCount(1);
  // A click counts, even when the page is drawn again before it ends.
  const { x, y, width, height } = (await sheet(page).boundingBox())!;
  await page.mouse.move(x + width * 0.2, y + height * 0.14);
  await page.mouse.down();
  await expect(sheet(page).locator("image")).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.press("Delete");
  await expect(picture).toHaveCount(0);
  for (let i = 0; i < 3; i++) await act(page, "Undo");
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();
  await pick(page, "Select");
  await page.mouse.move(1, 1);
  await expect.poll(() => difference(page, start)).toBeLessThan(0.004);
  await pick(page, "Edit PDF");
  await ready(page);
  await on(page, [[0.2, 0.14]]);
  await act(page, "Delete");
  const without = await save(page);
  expect(pictures(without.doc)).toBe(0);
  expect(await pageTexts(without.bytes)).toEqual([["Words over the picture"]]);
});

test("adds English and Bangla text that can be searched and copied", async ({ page }) => {
  await open(page, await letter());
  await wholePage(page);
  await pick(page, "Add text");
  await on(page, [[0.15, 0.5]]);
  await page.keyboard.type("Total: 45");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("কৃষ্ণ, ক্ষমতা ও শিক্ষা মন্ত্রণালয়");
  await page.getByRole("button", { name: "Bold" }).click();
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.fonts.ready);
  const seen = await sheet(page).screenshot();
  const { bytes, file } = await save(page);
  expect(await copied(bytes)).toContain("Total: 45কৃষ্ণ, ক্ষমতা ও শিক্ষা মন্ত্রণালয়");
  expect(bytes.length).toBeLessThan(60_000); // only the letters that are used are stored
  await open(page, file);
  await wholePage(page);
  await expect.poll(() => difference(page, seen)).toBeLessThan(0.002);
});

for (const { name, options } of [
  { name: "a plain page", options: {} },
  { name: "a page that was turned and cropped", options: { turn: 90, crop: true } },
  { name: "a page turned the other way", options: { turn: 270 } },
]) {
  test(`saves what's on the screen: ${name}`, async ({ page }) => {
    await open(page, await letter(options));
    await wholePage(page);
    await pick(page, "Shape");
    await on(page, [[0.55, 0.5], [0.9, 0.62]]);
    await page.getByRole("group", { name: "Fill" }).getByRole("button", { name: "Green" }).click();
    await expect(page.getByText("doesn't remove it from the file")).toBeVisible();
    await pick(page, "Shape");
    await act(page, "Arrow");
    await on(page, [[0.1, 0.9], [0.45, 0.75]]);
    await pick(page, "Draw");
    await on(page, [[0.6, 0.7], [0.7, 0.8], [0.8, 0.7], [0.9, 0.85]]);
    const photo = options.turn ? { name: "photo.jpg", mimeType: "image/jpeg", buffer: withOrientation(await makeImage(page, "image/jpeg"), 6) } : { name: "logo.png", mimeType: "image/png", buffer: await makeImage(page, "image/png") };
    await page.getByLabel("Choose an image").setInputFiles(photo);
    await expect(page.getByRole("button", { name: "Picture" })).toBeVisible();
    for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowUp");
    await pick(page, "Add text");
    await on(page, [[0.1, 0.6]]);
    await page.keyboard.type("Placed here");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    // Turning the page turns everything on it.
    if (options.turn) {
      if (await page.getByRole("button", { name: "Pages", exact: true }).isVisible()) await act(page, "Pages");
      await act(page, "Rotate page");
      if (await page.getByRole("button", { name: "Done" }).isVisible()) await act(page, "Done");
    }
    await wholePage(page);
    await pick(page, "Highlight");
    await ready(page);
    await on(page, [[0.55, 0.92], [0.9, 0.97]]);
    await pick(page, "Note");
    await on(page, [[0.8, 0.1]]);
    await page.getByRole("textbox", { name: "Comment" }).fill("Please check");
    await act(page, "Save comment");
    await page.keyboard.press("Escape");
    await page.mouse.move(1, 1);
    await page.waitForTimeout(400); // the page is drawn again after it was turned
    const seen = await sheet(page).screenshot();
    const { file, doc } = await save(page);
    expect(comments(doc).map(({ kind, text }) => [kind, text])).toEqual([["/Highlight", undefined], ["/Text", "Please check"]]);
    await open(page, file);
    await wholePage(page);
    await expect.poll(() => difference(page, seen)).toBeLessThan(0.004);
  });
}

test("a tap places a shape, and leaves it selected", async ({ page }) => {
  await open(page, await letter());
  await pick(page, "Shape");
  await on(page, [[0.4, 0.4]]);
  await expect(sheet(page).locator("[data-handle]").first()).toBeVisible();
  await act(page, "Duplicate");
  await expect(page.getByRole("button", { name: "Rectangle" })).toHaveCount(2);
});

test("undoes, redoes, moves and deletes with the keyboard", async ({ page }) => {
  await open(page, await letter());
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();
  await pick(page, "Shape");
  await sheet(page).focus();
  await page.keyboard.press("Enter");
  const box = page.getByRole("button", { name: "Rectangle" });
  await expect(box).toBeVisible();
  const before = (await box.boundingBox())!;
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  expect((await box.boundingBox())!.x).toBeGreaterThan(before.x + 10);
  await page.keyboard.press("Control+z"); // both steps, because they followed each other
  expect((await box.boundingBox())!.x).toBeCloseTo(before.x, 0);
  await page.keyboard.press("Control+Shift+z");
  expect((await box.boundingBox())!.x).toBeGreaterThan(before.x + 10);
  await box.focus();
  await page.keyboard.press("Delete");
  await expect(box).toBeHidden();
  await act(page, "Undo");
  await expect(box).toBeVisible();
  await act(page, "Undo");
  await act(page, "Undo");
  await expect(box).toBeHidden();
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();

  // Opening a line with the keyboard, and leaving it as it was, changes nothing.
  await pick(page, "Edit PDF");
  await page.getByRole("button", { name: `Change: ${LINES[0]}` }).focus();
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveValue(LINES[0]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();
});

test("moves, lines up and deletes several things together", async ({ page, isMobile }) => {
  const doc = await PDFDocument.create();
  const one = doc.addPage([400, 500]);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  one.drawImage(await doc.embedPng(await makeImage(page, "image/png")), { x: 40, y: 380, width: 100, height: 60 });
  one.drawText("Next to the picture", { x: 160, y: 400, size: 16, font });
  one.drawText("Further down", { x: 60, y: 200, size: 16, font });
  await open(page, { name: "several.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await wholePage(page);
  await pick(page, "Edit PDF");
  await ready(page);
  const [picture, words, others] = [/Picture$/, /Next to the picture$/, /Further down$/].map((name) => page.getByRole("button", { name }));
  const left = async () => {
    const area = (await sheet(page).boundingBox())!;
    return Promise.all([picture, words, others].map(async (one) => Math.round((((await one.boundingBox())!.x - area.x) / area.width) * 400)));
  };
  const [first, second, third] = await left();

  // A box around two of them. A finger needs the button first, or it scrolls.
  if (isMobile) await act(page, "Select several");
  await on(page, [[0.05, 0.08], [0.9, 0.3]]);
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(others).toHaveAttribute("aria-label", "Change: Further down");
  await on(page, [[0.2, 0.16], [0.3, 0.5]]);
  const went = (await left()).map((x, i) => x - [first, second, third][i]);
  went.forEach((by, i) => expect(Math.abs(by - [40, 40, 0][i])).toBeLessThan(5)); // small things have a wider area to hit
  await page.keyboard.press("Shift+ArrowLeft");

  // One more, by a click.
  await (isMobile ? others.tap() : others.click({ modifiers: ["Shift"] }));
  await expect(page.getByText("3 selected")).toBeVisible();
  await act(page, "Line up left");
  const [a, b, c] = await left();
  expect(Math.max(a, b, c) - Math.min(a, b, c)).toBeLessThan(5);
  await page.keyboard.press("Escape");
  await page.mouse.move(1, 1);
  await expect(sheet(page).locator("image")).toHaveCount(0);
  if (await page.getByRole("button", { name: "Select several", pressed: true }).isVisible()) await act(page, "Select several");
  await pick(page, "Select");
  const seen = await sheet(page).screenshot();
  const { file } = await save(page);
  await open(page, file);
  await wholePage(page);
  await expect.poll(() => difference(page, seen)).toBeLessThan(0.004);

  await pick(page, "Edit PDF");
  await ready(page);
  await act(page, "Select several");
  await on(page, [[0.02, 0.02], [0.98, 0.98]]);
  await expect(page.getByText("3 selected")).toBeVisible();
  await act(page, "Delete");
  await expect(page.getByRole("button", { name: /^Change: / })).toHaveCount(0);
  await act(page, "Undo"); // one step
  await expect(page.getByRole("button", { name: /^Change: / })).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();
});

test("annotating leaves the page alone and saves comments that other readers can use", async ({ page }) => {
  const original = await letter();
  await open(page, original, "annotate-pdf");
  await expect(page.getByRole("button", { name: "Add text" })).toHaveCount(0);
  await pick(page, "Highlight");
  await ready(page);
  await on(page, [[0.2, 0.19], [0.4, 0.19]]);
  await expect(page.getByRole("button", { name: /^Highlight: / })).toHaveCount(1);
  await act(page, "Underline");
  await on(page, [[0.2, 0.27], [0.4, 0.27]]);
  await pick(page, "Select");
  await page.getByRole("button", { name: /^Underline: / }).click();
  await act(page, "Add comment");
  await page.getByRole("textbox", { name: "Comment" }).fill("ঠিক আছে?");
  await act(page, "Save comment");
  await pick(page, "Shape");
  await on(page, [[0.2, 0.5], [0.6, 0.6]]);
  await pick(page, "Draw");
  await on(page, [[0.2, 0.7], [0.5, 0.75], [0.6, 0.7]]);
  const { name, bytes, doc } = await save(page);
  expect(name).toBe("letter-annotated.pdf");
  const found = comments(doc);
  expect(found.map(({ kind, text }) => [kind, text])).toEqual([["/Highlight", undefined], ["/Underline", "ঠিক আছে?"], ["/Square", undefined], ["/Ink", undefined]]);
  for (const one of found) expect(one.has("AP")).toBe(true);
  // The highlight covers whole words of the first line, in the page's own measures.
  const [left, , right] = found[0].list("QuadPoints");
  const top = found[0].list("QuadPoints")[1];
  expect(left).toBeGreaterThanOrEqual(59);
  expect(right).toBeLessThan(250);
  expect(top).toBeGreaterThan(400);
  expect(top).toBeLessThan(425);
  expect(await pageTexts(bytes)).toEqual([LINES]);
  expect((await PDFDocument.load(original.buffer)).getPage(0).node.Contents()!.toString()).toBe(doc.getPage(0).node.Contents()!.toString());
});

test("arranges pages, with everything that's on them", async ({ page, isMobile }) => {
  await open(page, await makePdf("doc.pdf", { pages: 3, width: 300, vary: true, bookmarks: true }));
  await pick(page, "Add text");
  await on(page, [[0.2, 0.6]]);
  await page.keyboard.type("On the first page");
  await page.keyboard.press("Escape");
  if (isMobile) await act(page, "Pages");
  await act(page, "Move page down");
  await act(page, "Rotate page");
  await act(page, "Add blank page");
  await expect(page.getByText("This PDF has bookmarks.")).toBeVisible();
  await page.getByRole("button", { name: "Go to page 4" }).click();
  await act(page, "Delete page");
  await expect(page.getByRole("list", { name: "Pages" }).getByRole("listitem")).toHaveCount(3);
  if (isMobile) await act(page, "Done");
  const { bytes, doc } = await save(page);
  expect(doc.getPages().map((one) => [one.getWidth(), one.getHeight(), one.getRotation().angle])).toEqual([[301, 400, 0], [300, 400, 90], [400, 300, 0]]);
  expect(await pageTexts(bytes)).toEqual([["doc.pdf page 2"], ["doc.pdf page 1", "On the first page"], []]);
});

test("finds words, in the PDF and in new text", async ({ page }) => {
  await open(page, await letter({ pages: 3 }));
  await pick(page, "Add text");
  await on(page, [[0.2, 0.6]]);
  await page.keyboard.type("QUICK note");
  await page.keyboard.press("Escape");
  await act(page, "Search");
  const search = page.getByRole("search");
  await search.getByRole("searchbox").fill("quick");
  await expect(search.getByRole("status")).toHaveText("1 of 4");
  await expect(page.locator("[data-hit]").first()).toBeVisible();
  await act(page, "Previous result");
  await expect(search.getByRole("status")).toHaveText("4 of 4");
  await expect(page.getByRole("textbox", { name: "Page", exact: true })).toHaveValue("3");
  await search.getByRole("searchbox").fill("nowhere");
  await expect(search.getByRole("status")).toHaveText("Not found");
  await act(page, "Close search");
  await expect(page.locator("[data-hit]")).toHaveCount(0);
});

test("finds and changes Bangla in a PDF made by Chrome", async ({ page }) => {
  await page.goto("/robots.txt"); // has no scripts that could put the page back
  await page.evaluate(async () => {
    document.fonts.add(await new FontFace("Bangla", "url(/fonts/NotoSansBengali_400Regular.ttf)").load());
    document.body.innerHTML = `<div style="font: 20px Bangla"><p>গণপ্রজাতন্ত্রী বাংলাদেশ সরকার<p>কর্তৃপক্ষ বিজ্ঞপ্তি প্রকাশ করেছে</div>`;
  });
  await open(page, { name: "bangla.pdf", mimeType: "application/pdf", buffer: await page.pdf() });
  await act(page, "Search");
  const search = page.getByRole("search");
  for (const word of ["বাংলাদেশ সরকার", "কর্তৃপক্ষ"]) {
    await search.getByRole("searchbox").fill(word);
    await expect(search.getByRole("status")).toHaveText("1 of 1");
  }
  await act(page, "Close search");
  await pick(page, "Edit PDF");
  await page.getByRole("button", { name: "Change: গণপ্রজাতন্ত্রী বাংলাদেশ সরকার" }).click();
  await field(page).fill("গণপ্রজাতন্ত্রী বাংলাদেশ");
  // The new file still says what its shapes spell.
  const { file } = await save(page);
  await open(page, file);
  await pick(page, "Edit PDF");
  await expect(page.getByRole("button", { name: /^Change: / })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Change: গণপ্রজাতন্ত্রী বাংলাদেশ", exact: true })).toBeVisible();
});

test("explains pages whose words can't be changed", async ({ page }) => {
  await open(page, { name: "blank.pdf", mimeType: "application/pdf", buffer: Buffer.from(await (async () => { const doc = await PDFDocument.create(); doc.addPage(); return doc.save(); })()) });
  await pick(page, "Edit PDF");
  await expect(page.getByText("This page has no words to change.")).toBeVisible();
});

test("asks before changes are lost", async ({ page }) => {
  await open(page, await letter());
  await act(page, "Close the editor"); // nothing to lose
  await expect(page.getByText("Drop your PDF here")).toBeVisible();

  await open(page, await letter());
  await pick(page, "Shape");
  await on(page, [[0.2, 0.5], [0.6, 0.6]]);
  await page.goBack();
  const question = page.getByRole("dialog", { name: "Close without saving?" });
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Rectangle" })).toBeVisible();

  // The result can be looked at, and then work goes on.
  await act(page, "Save PDF");
  await act(page, "Keep editing");
  await expect(page.getByRole("button", { name: "Rectangle" })).toBeVisible();
  await act(page, "Close the editor");
  await question.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.getByText("Drop your PDF here")).toBeVisible();
});

test("works with fingers", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await open(page, await letter({ pages: 2 }));
  await pick(page, "Add text");
  await sheet(page).tap({ position: { x: 80, y: 250 } });
  await page.keyboard.type("Touch me");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const text = page.getByRole("button", { name: "Text: Touch me" });
  await text.tap();
  await expect(text).toHaveAttribute("aria-pressed", "true");
  const { x, y } = (await text.boundingBox())!;
  await page.touchscreen.tap(x + 20, y + 8); // again, to type
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");

  // Two fingers moving apart zoom in.
  const percent = async () => Number(/\d+/.exec((await page.getByRole("button", { name: /^Zoom \d+%/ }).getAttribute("aria-label"))!)![0]);
  const before = await percent();
  const client = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", apart?: number) => client.send("Input.dispatchTouchEvent", { type, touchPoints: apart ? [{ x: 200 - apart, y: 300, id: 0 }, { x: 200 + apart, y: 300, id: 1 }] : [] });
  await touch("touchStart", 40);
  for (const apart of [50, 60, 70, 80]) await touch("touchMove", apart);
  await touch("touchEnd");
  await settle(page);
  expect(await percent()).toBeGreaterThan(before * 1.7);
});
