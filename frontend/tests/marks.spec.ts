import { degrees, PDFArray, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { unzipSync } from "fflate";
import { addPageNumbers } from "@/lib/pdf/stamp";
import { act, choose, corners, download, expect, makeImage, makePdf, pageTexts, test } from "./fixtures";

const asFile = (name: string, bytes: Uint8Array) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(bytes) });

test("a watermark sits upright in the middle of turned and cropped pages", async ({ page }) => {
  await page.goto("/tools/watermark-pdf");
  const doc = await PDFDocument.create();
  for (const turn of [0, 90, 180, 270]) {
    // Each page looks 320 wide and 192 high, and only part of it is visible.
    const [width, height] = turn % 180 ? [192, 320] : [320, 192];
    const sheet = doc.addPage([width + 100, height + 130]);
    sheet.setCropBox(70, 90, width, height);
    sheet.setRotation(degrees(turn));
  }
  await choose(page, asFile("turned.pdf", await doc.save()));
  await page.getByLabel("Watermark", { exact: true }).selectOption("image");
  await expect(page.getByRole("button", { name: "Add watermark" })).toBeDisabled();
  const png = await makeImage(page, "image/png");
  await page.getByLabel("Choose image").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await page.getByLabel("Direction").selectOption("0");
  await page.getByLabel("Strength").selectOption("1");
  await expect(page.getByAltText("Preview of page 1")).toBeVisible();
  await act(page, "Add watermark");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("turned-watermarked.pdf");

  await page.goto("/tools/pdf-to-png");
  await choose(page, asFile("turned.pdf", bytes));
  await act(page, "Convert to PNG");
  const images = Object.values(unzipSync((await download(page, /^Download all 4 files/)).bytes));
  const { colors } = await corners(page, png, "image/png");
  for (const image of images) expect((await corners(page, image, "image/png")).colors).toEqual(colors);
});

test("a Bangla watermark goes only on the chosen pages", async ({ page }) => {
  await page.goto("/tools/watermark-pdf");
  await choose(page, await makePdf("report.pdf", { pages: 3, width: 300 }));
  const font = page.waitForResponse((response) => response.url().includes("noto-sans-bengali")); // the letters don't depend on the visitor's fonts
  await page.getByLabel("Text", { exact: true }).fill("গোপনীয়");
  expect((await font).ok()).toBe(true);
  await page.getByLabel("Pages", { exact: true }).fill("২-3");
  await expect(page.getByAltText("Preview of page 2")).toBeVisible();
  await page.getByLabel("Position").selectOption("repeat");
  await act(page, "Add watermark");
  const doc = await PDFDocument.load((await download(page, "Download PDF")).bytes);
  expect(doc.getPages().map((sheet) => sheet.node.Resources()!.lookup(PDFName.of("XObject"))?.toString().includes("Mark") ?? false)).toEqual([false, true, true]);

  await act(page, "Change the watermark");
  await page.getByLabel("Watermark", { exact: true }).selectOption("image");
  await page.getByLabel("Choose image").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByText("The preview couldn't be drawn.")).toBeVisible();
  await act(page, "Add watermark");
  await expect(page.getByText("logo.png is damaged, or isn't really a JPG or PNG.")).toBeVisible();
});

test("page numbers skip the cover and keep bookmarks and form fields", async ({ page }) => {
  await page.goto("/tools/add-page-numbers");
  await choose(page, await makePdf("report.pdf", { pages: 4, width: 300, form: true, bookmarks: true }));
  await page.getByLabel("First number").fill("-1");
  await expect(page.getByText("Enter a whole number from 0 to 99999.")).toBeVisible();
  await page.getByLabel("First number").fill("৫");
  await page.getByLabel("Pages to number").fill("2-4");
  await page.getByLabel("Style").selectOption("pageTotal");
  await expect(page.getByText("3 pages will be numbered 5 to 7.")).toBeVisible();
  await expect(page.getByAltText("Preview of page 2")).toBeVisible();
  await act(page, "Add page numbers");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("report-numbered.pdf");
  expect(await pageTexts(bytes)).toEqual([
    ["report.pdf page 1"],
    ["report.pdf page 2", "Page 5 of 7"],
    ["report.pdf page 3", "Page 6 of 7"],
    ["report.pdf page 4", "Page 7 of 7"],
  ]);
  const doc = await PDFDocument.load(bytes);
  expect(doc.getForm().getFields()).toHaveLength(1);
  expect(doc.catalog.has(PDFName.of("Outlines"))).toBe(true);

  await act(page, "Change the numbers");
  await page.getByLabel("Language", { exact: true }).selectOption("bn");
  await act(page, "Add page numbers");
  await expect(page.getByRole("link", { name: "Download PDF" })).toBeVisible();
  const texts = await pageTexts((await download(page, "Download PDF")).bytes);
  expect(texts.map((parts) => parts.slice(1).join(""))).toEqual(["", "পৃষ্ঠা৫/৭", "পৃষ্ঠা৬/৭", "পৃষ্ঠা৭/৭"]); // pageTexts leaves out the spaces
});

test("pages that share their contents still get their own number", async () => {
  const doc = await PDFDocument.create();
  const [first, second] = [doc.addPage([300, 400]), doc.addPage([300, 400])];
  first.drawText("shared", { x: 20, y: 300 });
  await doc.flush();
  const contents = doc.context.register(first.node.lookup(PDFName.of("Contents"), PDFArray));
  for (const page of [first, second]) page.node.set(PDFName.of("Contents"), contents);
  second.node.set(PDFName.of("Resources"), first.node.Resources()!);
  const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "shared.pdf");
  const { blob } = await addPageNumbers(file, { pages: [0, 1], start: 1, style: "page", language: "en", place: "top-left", size: 11 });
  expect(await pageTexts(await blob.bytes())).toEqual([["shared", "Page 1"], ["shared", "Page 2"]]);
});

test("marking a long PDF barely changes its size", async () => {
  const doc = await PDFDocument.create();
  const fonts = doc.context.register(doc.context.obj({}));
  for (let i = 0; i < 300; i++) doc.addPage([300, 400]).node.set(PDFName.of("Resources"), doc.context.obj({ Font: fonts })); // one list for every page
  const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "long.pdf");
  const { blob } = await addPageNumbers(file, { pages: Array.from({ length: 300 }, (_, page) => page), start: 1, style: "total", language: "en", place: "bottom-center", size: 11 });
  expect(blob.size - file.size).toBeLessThan(300 * 400);
});
