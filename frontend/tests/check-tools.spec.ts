import { PDFDict, PDFDocument, PDFName, PDFString, StandardFonts, degrees } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { toCsv } from "@/lib/csv";
import { act, choose, contains, corners, download, expect, makeImage, makePdf, on, pageTexts, photo, pick, sheet, test, wholePage } from "./fixtures";

const name = PDFName.of;
const pdf = async (doc: PDFDocument, file = "report.pdf") => ({ name: file, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
/** How dark a part of the first page is, from 0 for white to 1 for black. */
const ink = async (page: Page, bytes: Uint8Array, [x, y, w, h]: number[], place = 1) => {
  await page.goto("/tools/pdf-to-png");
  await choose(page, { name: "look.pdf", mimeType: "application/pdf", buffer: Buffer.from(bytes) });
  await page.getByRole("textbox", { name: "Pages" }).fill(String(place));
  await page.getByLabel("Detail").selectOption("96");
  await act(page, "Convert to PNG");
  const picture = (await download(page, /^Download image/)).bytes;
  return page.evaluate(
    async ([data, box]) => {
      const seen = await createImageBitmap(new Blob([Uint8Array.from(atob(data as string), (letter) => letter.charCodeAt(0))]));
      const context = new OffscreenCanvas(seen.width, seen.height).getContext("2d")!;
      context.drawImage(seen, 0, 0);
      const [x, y, w, h] = (box as number[]).map((part, i) => Math.round(part * (i % 2 ? seen.height : seen.width)));
      const { data: pixels } = context.getImageData(x, y, w, h);
      let dark = 0;
      for (let i = 0; i < pixels.length; i += 4) dark += 1 - (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 765;
      return dark / (pixels.length / 4);
    },
    [picture.toString("base64"), [x, y, w, h]],
  );
};

// ---- Sign PDF ----

/** How many things were put on the page that's shown. */
const placed = (page: Page) => sheet(page).locator("[data-item]").evaluateAll((all) => new Set(all.map((one) => one.getAttribute("data-item"))).size);

test("a drawn signature lands on the page, and initials on every page", async ({ page }) => {
  await page.goto("/tools/sign-pdf");
  await choose(page, await makePdf("contract.pdf", { pages: 3, width: 300 }));
  await wholePage(page);
  await pick(page, "Signature");
  await expect(page.getByRole("button", { name: "Use signature" })).toBeDisabled();
  const pad = (await page.getByRole("img", { name: "Draw your signature here" }).boundingBox())!;
  for (const from of [0.2, 0.5]) {
    await page.mouse.move(pad.x + pad.width * from, pad.y + pad.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(pad.x + pad.width * (from + 0.2), pad.y + pad.height * 0.8, { steps: 8 });
    await page.mouse.move(pad.x + pad.width * (from + 0.3), pad.y + pad.height * 0.2, { steps: 8 });
    await page.mouse.up();
  }
  await act(page, "Use signature");
  await expect.poll(() => placed(page)).toBe(1);
  await expect(page.getByRole("button", { name: "On every page" })).toBeVisible();

  await pick(page, "Initials");
  await page.getByRole("tab", { name: "Type" }).click();
  await page.getByRole("textbox", { name: "Your initials" }).fill("র.উ.");
  await page.getByRole("radio", { name: "Galada" }).check({ force: true });
  await act(page, "Use initials");
  await act(page, "On every page");
  await expect(page.getByText("It's now on all 3 pages.")).toBeVisible();
  await pick(page, "Date");
  await expect.poll(() => placed(page)).toBe(3);

  await act(page, "Save PDF");
  await expect(page.getByText("Your signed PDF is ready")).toBeVisible();
  await expect(page.getByText("doesn't come with a certificate")).toBeVisible();
  const { name: file, bytes } = await download(page, "Download PDF");
  expect(file).toBe("contract-signed.pdf");
  const texts = await pageTexts(bytes);
  expect(texts.map(([first]) => first)).toEqual([1, 2, 3].map((n) => `contract.pdf page ${n}`));
  expect(texts[0].join("")).toContain(String(new Date().getFullYear()));
  const doc = await PDFDocument.load(bytes);
  const pictures = doc.getPages().map(({ node }) => node.Resources()!.lookupMaybe(name("XObject"), PDFDict)?.keys().length ?? 0);
  expect(pictures).toEqual([2, 1, 1]);
  expect(await ink(page, bytes, [0.2, 0.3, 0.6, 0.4], 3)).toBeGreaterThan(0.001);
});

test("a photo of a signature loses its paper, and a blank one is refused", async ({ page }) => {
  await page.goto("/tools/sign-pdf");
  await choose(page, await makePdf("letter.pdf", { pages: 1, width: 300 }));
  const shot = (signed: boolean) =>
    page.evaluate((signed) => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [1200, 800];
      const context = canvas.getContext("2d")!;
      const shadow = context.createLinearGradient(0, 0, 1200, 800);
      shadow.addColorStop(0, "#f4f1ea");
      shadow.addColorStop(1, "#8d8a84");
      context.fillStyle = shadow;
      context.fillRect(0, 0, 1200, 800);
      Object.assign(context, { strokeStyle: "#1a2a7a", lineWidth: 10 });
      if (signed) context.stroke(new Path2D("M300 400 C400 200 500 600 600 400 S800 300 900 420"));
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    }, signed);
  await pick(page, "Signature");
  await page.getByRole("tab", { name: "Picture" }).click();
  const input = page.getByLabel("Picture of your signature");
  await input.setInputFiles({ name: "blank.jpg", mimeType: "image/jpeg", buffer: Buffer.from(await shot(false), "base64") });
  await expect(page.getByText("No ink was found in this picture.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Use signature" })).toBeDisabled();
  await input.setInputFiles({ name: "signed.jpg", mimeType: "image/jpeg", buffer: Buffer.from(await shot(true), "base64") });
  const made = page.getByAltText("Your signature");
  await expect(made).toBeVisible();
  // Cut to the ink, with nothing where the paper was.
  const seen = await made.evaluate((image: HTMLImageElement) => {
    const context = new OffscreenCanvas(image.naturalWidth, image.naturalHeight).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.naturalWidth, image.naturalHeight);
    let clear = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 10) clear++;
    return { width: image.naturalWidth, clear: clear / (data.length / 4) };
  });
  expect(seen.width).toBeGreaterThan(560);
  expect(seen.width).toBeLessThan(680);
  expect(seen.clear).toBeGreaterThan(0.8);
  await act(page, "Use signature");
  // The same one again, without making it twice.
  await pick(page, "Signature");
  await act(page, "Use this again");
  await expect.poll(() => placed(page)).toBe(2);
});

// ---- Flatten PDF ----

test("answers and comments become part of the page", async ({ page }) => {
  const doc = await PDFDocument.create();
  const paper = doc.addPage([400, 400]);
  paper.drawText("Name:", { x: 30, y: 355, size: 12 });
  const field = doc.getForm().createTextField("who");
  field.setText("Rahim Uddin");
  field.addToPage(paper, { x: 100, y: 345, width: 200, height: 24 });
  await page.goto("/tools/annotate-pdf");
  await choose(page, await pdf(doc, "form.pdf"));
  await wholePage(page);
  await pick(page, "Shape");
  await on(page, [[0.2, 0.5], [0.8, 0.8]]);
  await act(page, "Add comment");
  await page.getByRole("textbox", { name: "Comment" }).fill("a hidden remark");
  await act(page, "Save comment");
  await act(page, "Save PDF");
  const marked = (await download(page, "Download PDF")).bytes;

  await page.goto("/tools/flatten-pdf");
  await choose(page, { name: "form.pdf", mimeType: "application/pdf", buffer: marked });
  await expect(page.getByRole("checkbox", { name: /1 form field/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /1 comment/ })).toBeChecked();
  await act(page, "Flatten PDF");
  await expect(page.getByText("1 comment held words that only show when it's opened.")).toBeVisible();
  const { name: file, bytes } = await download(page, "Download PDF");
  expect(file).toBe("form-flat.pdf");
  const flat = await PDFDocument.load(bytes);
  expect(flat.catalog.has(name("AcroForm"))).toBe(false);
  expect(flat.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  expect((await pageTexts(bytes))[0].join(" ")).toContain("Rahim Uddin");
  expect(contains(flat, "a hidden remark")).toBe(false);
  expect(await ink(page, bytes, [0.19, 0.48, 0.62, 0.05])).toBeGreaterThan(0.01); // the top of the rectangle

  await page.goto("/tools/flatten-pdf");
  await choose(page, { name: "form.pdf", mimeType: "application/pdf", buffer: marked });
  await page.getByRole("checkbox", { name: /1 form field/ }).uncheck();
  await act(page, "Flatten PDF");
  const half = await PDFDocument.load((await download(page, "Download PDF")).bytes);
  expect(half.getForm().getTextField("who").getText()).toBe("Rahim Uddin");
  expect(half.getPage(0).node.Annots()!.size()).toBe(1);
});

test("a PDF without a form or comments is said to be flat", async ({ page }) => {
  await page.goto("/tools/flatten-pdf");
  await choose(page, await makePdf("plain.pdf", { pages: 1, width: 300 }));
  await expect(page.getByText("it's already flat")).toBeVisible();
  await expect(page.getByRole("button", { name: "Flatten PDF" })).toBeHidden();
});

// ---- Extract Images and Links ----

test("pictures come out once each, photos exactly as they were stored", async ({ page }) => {
  const [jpg, png] = [await makeImage(page, "image/jpeg"), await makeImage(page, "image/png")];
  const see = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [60, 40];
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#f00";
      context.fillRect(0, 0, 30, 40);
      return canvas.toDataURL().split(",")[1];
    }),
    "base64",
  );
  const doc = await PDFDocument.create();
  const [photo, logo, ghost] = [await doc.embedJpg(jpg), await doc.embedPng(png), await doc.embedPng(see)];
  const [one, two] = [doc.addPage([400, 400]), doc.addPage([400, 400])];
  one.drawImage(photo, { x: 20, y: 20, width: 100, height: 60 });
  one.drawImage(logo, { x: 200, y: 20, width: 100, height: 60 });
  two.drawImage(logo, { x: 20, y: 20, width: 100, height: 60 }); // again
  two.drawImage(ghost, { x: 200, y: 20, width: 100, height: 60 });
  doc.addPage([400, 400]).drawText("No pictures here");
  await page.goto("/tools/extract-pdf-images");
  await choose(page, await pdf(doc));
  await act(page, "Get pictures");
  await expect(page.getByRole("link", { name: "Download all 3 files (ZIP)" })).toBeVisible();
  const list = page.getByRole("list", { name: "Files" });
  await expect(list.getByRole("link")).toHaveText([/report-page-1-1\.jpg/, /report-page-1-2\.png/, /report-page-2-1\.png/]);
  expect((await download(page, /page-1-1/)).bytes.equals(jpg)).toBe(true);
  expect(await corners(page, (await download(page, /page-1-2/)).bytes, "image/png")).toEqual({ size: [80, 48], colors: ["R--", "-G-", "--B", "RG-"] });
  const clear = await page.evaluate(async (data) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))]));
    const context = new OffscreenCanvas(60, 40).getContext("2d")!;
    context.drawImage(picture, 0, 0);
    return [context.getImageData(10, 20, 1, 1).data[3], context.getImageData(50, 20, 1, 1).data[3]];
  }, (await download(page, /page-2-1/)).bytes.toString("base64"));
  expect(clear).toEqual([255, 0]);

  await act(page, "Change pages");
  await page.getByRole("textbox", { name: "Pages" }).fill("3");
  await act(page, "Get pictures");
  await expect(page.getByText("There are no pictures on this page.")).toBeVisible();
});

test("links are listed with their words, and written addresses too", async ({ page }) => {
  const doc = await PDFDocument.create();
  const [one, two] = [doc.addPage([400, 400]), doc.addPage([400, 400])];
  one.drawText("Read the rules online or write to help@example.org.", { x: 30, y: 350, size: 12 });
  two.drawText("More at www.example.org/more, today.", { x: 30, y: 350, size: 12 });
  const link = (page: typeof one, x: number, w: number, action: object) => {
    const list = page.node.Annots() ?? doc.context.obj([]);
    list.push(doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, 345, x + w, 365], ...action })));
    page.node.set(name("Annots"), list);
  };
  link(one, 60, 50, { A: { S: "URI", URI: PDFString.of("https://evil.example.com/=1") } });
  link(two, 28, 28, { Dest: [one.ref, "Fit"] });
  link(two, 300, 40, { A: { S: "URI", URI: PDFString.of("javascript:alert(1)") } });
  await page.goto("/tools/extract-pdf-links");
  await choose(page, await pdf(doc));
  await act(page, "Find links");
  await expect(page.getByText("5 links found")).toBeVisible();
  await expect(page.getByText("2 addresses are only written on the page")).toBeVisible();
  await expect(page.getByRole("link", { name: "https://evil.example.com/=1" })).toHaveAttribute("rel", /noopener/);
  await expect(page.getByText("javascript:alert(1)")).toBeVisible();
  await expect(page.getByRole("link", { name: "javascript:alert(1)" })).toHaveCount(0);
  const { name: file, bytes } = await download(page, "Download CSV file");
  expect(file).toBe("report-links.csv");
  expect(bytes.toString().replace("\ufeff", "").trim().split("\r\n")).toEqual([
    "Page,Words,Leads to,Can be clicked",
    "1,the rules,https://evil.example.com/=1,Yes",
    "1,help@example.org,help@example.org,No",
    "2,More,Page 1,Yes",
    "2,,javascript:alert(1),Yes",
    "2,www.example.org/more,www.example.org/more,No",
  ]);
});

test("words from a document can't run as formulas in Excel", async () => {
  const text = await toCsv([["=1+1", "@SUM(A1)", "+cmd|x", "-5", "+8.5%", 'say "hi", you', "-"]]).text();
  expect(text.replace("\ufeff", "")).toBe(`'=1+1,'@SUM(A1),'+cmd|x,-5,+8.5%,"say ""hi"", you",-\r\n`);
});

// ---- Pages that lie the wrong way ----

test("sideways and upside-down pages are found and turned", async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const write = (turned: number, rotate: number) => {
    const sheet = doc.addPage([400, 500]);
    sheet.setRotation(degrees(rotate));
    const [x, y] = { 0: [40, 400], 90: [100, 40], 180: [360, 100], 270: [300, 460] }[turned]!;
    sheet.drawText("A line that says which way is up", { x, y, size: 14, font, rotate: degrees(turned) });
  };
  write(0, 0); // upright
  write(90, 90); // lies on its side in the file, but is shown upright
  write(0, 90); // shown on its side
  write(180, 0);
  write(270, 0);
  await page.goto("/tools/detect-page-orientation");
  await choose(page, await pdf(doc));
  await act(page, "Check pages");
  await expect(page.getByText("3 pages of 5 lie the wrong way.")).toBeVisible();
  const tiles = page.getByRole("list", { name: "Pages" }).getByRole("listitem");
  await expect(tiles).toHaveText(["1", "2", "3 · Sideways", "4 · Upside down", "5 · Sideways"]);
  await page.getByRole("button", { name: "Page 5", exact: true }).click();
  await act(page, "Turn 2 pages upright");
  const { name: file, bytes } = await download(page, "Download PDF");
  expect(file).toBe("report-upright.pdf");
  expect((await PDFDocument.load(bytes)).getPages().map((one) => one.getRotation().angle)).toEqual([0, 90, 0, 180, 0]);
});

test("a scan that lies upside down is read to see which way is up", async ({ page }) => {
  test.slow();
  const doc = await PDFDocument.create();
  const scan = await doc.embedJpg((await photo(page, "scan.jpg", ["The quick brown fox jumps over the lazy dog", "Pack my box with five dozen liquor jugs", "How vexingly quick daft zebras jump"])).buffer);
  doc.addPage([595, 842]).drawImage(scan, { x: 595, y: 842, width: 595, height: 842, rotate: degrees(180) });
  doc.addPage([595, 842]); // blank
  await page.goto("/tools/detect-page-orientation");
  await choose(page, await pdf(doc));
  await act(page, "Check pages");
  await expect(page.getByText("1 page of 2 lies the wrong way.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Page 2 has no words that show which way is up.")).toBeVisible();
  await act(page, "Turn 1 page upright");
  expect((await PDFDocument.load((await download(page, "Download PDF")).bytes)).getPages().map((one) => one.getRotation().angle)).toEqual([180, 0]);
});

// ---- Fonts and accessibility ----

test("fonts are listed with where they're stored", async ({ page }) => {
  await page.goto("/tools/pdf-editor");
  await choose(page, await makePdf("plain.pdf", { pages: 2, width: 300 }));
  await pick(page, "Add text");
  await on(page, [[0.3, 0.5]]);
  await page.keyboard.type("New words");
  await act(page, "Save PDF");
  const { bytes } = await download(page, "Download PDF");
  await page.goto("/tools/pdf-font-inspector");
  await choose(page, { name: "two.pdf", mimeType: "application/pdf", buffer: bytes });
  await expect(page.getByText("1 font of 2 isn't in the file.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Fonts" }).getByRole("listitem")).toHaveText([/^Arimo.*In the file, only the letters it uses.*Page 1$/, /^Helvetica.*Not in the file.*Every page$/]);
});

test("a PDF made for screen readers passes, and a bare one doesn't", async ({ page }) => {
  await page.setContent('<html lang="en"><title>Yearly report</title><h1>Yearly report</h1><p>Some words.</p><table><tr><th>Year<th>Sum<tr><td>2025<td>12</table><p>The end.</p></html>');
  const good = await page.pdf({ tagged: true });
  await page.goto("/tools/pdf-accessibility-checker");
  await choose(page, { name: "good.pdf", mimeType: "application/pdf", buffer: good });
  await expect(page.getByText("The file says that its language is “en”")).toBeVisible();
  const group = (title: string) => page.locator("section", { has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(group("Good").getByRole("heading", { level: 3 })).toContainText(["Real text", "Hidden outline (tags)", "Language"]);
  await expect(group("Good")).toContainText("header cells");
  await expect(page.getByText("Hidden outline (tags)")).toHaveCount(1);

  const doc = await PDFDocument.create();
  doc.addPage([400, 400]).drawImage(await doc.embedJpg(await makeImage(page, "image/jpeg")), { x: 0, y: 0, width: 400, height: 400 });
  doc.getForm().createTextField("a").addToPage(doc.addPage([400, 400]), { x: 20, y: 20, width: 100, height: 20 });
  await page.goto("/tools/pdf-accessibility-checker");
  await choose(page, await pdf(doc, "bare.pdf"));
  await expect(page.getByText("5 things in this PDF make it hard to use with a screen reader.")).toBeVisible();
  await expect(group("Needs work").getByRole("heading", { level: 3 })).toHaveText(["Real text", "Hidden outline (tags)", "Language", "Title", "Form fields"]);
  await expect(page.getByText("Page 1 is a picture without text.")).toBeVisible();
  await page.getByRole("link", { name: "Open in OCR PDF" }).click();
  await expect(page).toHaveURL(/ocr-pdf$/);
  await expect(page.getByText("bare.pdf")).toBeVisible();
});
