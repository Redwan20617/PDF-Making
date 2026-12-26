import { PDFDict, PDFDocument, PDFName, StandardFonts, rgb } from "@cantoo/pdf-lib";
import { strFromU8, unzipSync } from "fflate";
import { act, choose, deleted, download, expect, makePdf, test } from "./fixtures";

test.use({ uploads: true });

const TEXT = "The committee looked at every proposal in detail and wrote";
const ROWS = [["Item", "Amount"], ["Rice", "1,200"], ["Oil", "12,34,567"]];

/** A PDF whose pages have a heading, a paragraph of two lines and a table with lines. The last page is only a picture. */
async function report(name: string, pages: number) {
  const doc = await PDFDocument.create();
  for (let number = 1; number <= pages; number++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Chapter ${number}`, { x: 72, y: 740, size: 24 });
    [TEXT, "down what it thought of each one."].forEach((line, index) => page.drawText(line, { x: 72, y: 700 - index * 16, size: 12 }));
    ROWS.forEach((row, r) =>
      row.forEach((text, c) => {
        page.drawRectangle({ x: 72 + c * 150, y: 600 - r * 24, width: 150, height: 24, borderWidth: 1, borderColor: rgb(0, 0, 0) });
        page.drawText(text, { x: 78 + c * 150, y: 608 - r * 24, size: 12 });
      }),
    );
  }
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

/** The text of one part of an Office file. */
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(new Uint8Array(bytes))[name]);

test("chosen pages become a Word file that can be compared with the PDF", async ({ page }) => {
  await page.goto("/tools/pdf-to-word");
  await expect(page.getByText("They're uploaded to our server when you press Convert")).toBeVisible();
  await choose(page, await report("প্রতিবেদন.pdf", 3));
  await expect(page.getByLabel("Pages", { exact: true }).first()).toHaveValue("1-3");
  await act(page, "Page 2");
  await expect(page.getByRole("textbox", { name: "Pages" })).toHaveValue("1, 3");
  const gone = deleted(page);
  await act(page, "Convert to Word");
  await expect(page.getByText("Your Word file is ready")).toBeVisible({ timeout: 25_000 });
  await gone;
  await expect(page.getByText("2 pages ·")).toBeVisible();
  await expect(page.getByAltText("Page 1 of your original")).toBeVisible();
  await act(page, "Next page");
  await expect(page.getByAltText("Page 3 of your original")).toBeVisible();
  await expect(page.getByAltText("Page 2 of the Word file")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open" })).toHaveCount(0); // a browser can't show a Word file

  const { name, bytes } = await download(page, "Download Word file");
  expect(name).toBe("প্রতিবেদন.docx");
  const text = part(bytes, "word/document.xml");
  expect(text).toContain("Chapter 1");
  expect(text).not.toContain("Chapter 2");
  expect(text).toContain(`${TEXT} down what it thought of each one.`); // one paragraph
  expect(text.match(/<w:tbl>/g)).toHaveLength(2);
});

test("tables become numbers in Excel, and a page without one says what to do", async ({ page }) => {
  await page.goto("/tools/pdf-to-excel");
  await choose(page, await makePdf("letter.pdf", { pages: 1, width: 400 }));
  await act(page, "Convert to Excel");
  await expect(page.getByText("We didn't find a table on these pages.")).toBeVisible({ timeout: 25_000 });
  await page.getByLabel("What to take").selectOption("Tables and text");
  await act(page, "Convert to Excel");
  await expect(page.getByText("Your Excel file is ready")).toBeVisible({ timeout: 25_000 });
  await act(page, "Start over");

  await choose(page, await report("prices.pdf", 2));
  await page.getByLabel("What to take").selectOption("Only the tables");
  await page.getByLabel("Sheets").selectOption("A sheet for each page");
  await act(page, "Convert to Excel");
  await expect(page.getByText("2 tables from 2 pages")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByAltText("Page 1 of the Excel file")).toBeVisible();
  await expect(page.getByRole("slider")).toHaveCount(0);
  const { name, bytes } = await download(page, "Download Excel file");
  expect(name).toBe("prices.xlsx");
  expect(part(bytes, "xl/workbook.xml")).toMatch(/name="Page 1".*name="Page 2"/);
  expect(part(bytes, "xl/worksheets/sheet1.xml")).toContain("<v>1234567</v>");
});

test("several PDFs become PowerPoint files, and a scan is explained", async ({ page }) => {
  await page.goto("/tools/pdf-to-powerpoint");
  await choose(page, [await report("first.pdf", 2), await makePdf("second.pdf", { pages: 1, width: 400 }), { ...(await emptyPdf()), name: "scan.pdf" }]);
  await expect(page.getByText("All pages are converted.")).toBeVisible();
  await act(page, "Convert 3 files to PowerPoint");
  await expect(page.getByText("Your PowerPoint files are ready")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("scan.pdf wasn't converted. There's no text on these pages")).toBeVisible();
  const { name, bytes } = await download(page, "Download all 2 files (ZIP)");
  expect(name).toBe("pdf-to-powerpoint.zip");
  const files = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(files)).toEqual(["first.pptx", "second.pptx"]);
  expect(part(files["first.pptx"], "ppt/slides/slide2.xml")).toContain("Chapter 2");
});

async function emptyPdf() {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]).drawRectangle({ x: 50, y: 50, width: 300, height: 300, color: rgb(0.5, 0.2, 0.2) });
  return { mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

test("an old Bangla font is kept and explained", async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([595, 842]).drawText("evsjv miKvi", { x: 72, y: 740, size: 14, font });
  await doc.flush();
  doc.context.lookup(font.ref, PDFDict).set(PDFName.of("BaseFont"), PDFName.of("SutonnyMJ"));
  await page.goto("/tools/pdf-to-word");
  await choose(page, { name: "old.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await act(page, "Convert to Word");
  await expect(page.getByText("SutonnyMJ is an old kind of Bangla font.")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText("We used similar fonts")).toHaveCount(0);
  const { bytes } = await download(page, "Download Word file");
  expect(part(bytes, "word/document.xml")).toContain("evsjv miKvi");
  expect(part(bytes, "word/styles.xml")).toContain('w:ascii="SutonnyMJ"');
});

test("the file still arrives when the preview doesn't", async ({ page }) => {
  await page.goto("/tools/pdf-to-word");
  await choose(page, await makePdf("letter.pdf", { pages: 1, width: 400 }));
  await page.route("**/preview", (route) => route.abort());
  await act(page, "Convert to Word");
  await expect(page.getByText("Your Word file is ready")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("heading", { name: "Compare it with your PDF" })).toHaveCount(0);
  expect((await download(page, "Download Word file")).bytes.length).toBeGreaterThan(1000);
});

test("cancelling deletes the PDF from the server", async ({ page }) => {
  await page.goto("/tools/pdf-to-word");
  await choose(page, await makePdf("letter.pdf", { pages: 4, width: 400 }));
  const running = { state: "running", ahead: 0, progress: { stage: "reading", step: 1, steps: 4 }, result: null, error: null };
  await page.route("**/api/v1/jobs/*-*-*-*-*", (route) => (route.request().method() === "GET" ? route.fulfill({ json: running }) : route.continue()));
  const gone = deleted(page);
  await act(page, "Convert to Word");
  await expect(page.getByText("Working out page 2 of 4")).toBeVisible();
  await act(page, "Cancel");
  await gone;
  await expect(page.getByRole("button", { name: "Convert to Word" })).toBeEnabled();
});

test.describe("without an upload", () => {
  test.use({ uploads: false });
  test("locked and damaged PDFs never leave the device", async ({ page }) => {
    await page.goto("/tools/pdf-to-word");
    await choose(page, [await makePdf("locked.pdf", { pages: 1, width: 400, password: "secret" }), { name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello") }]);
    await expect(page.getByText("This PDF is password-protected. Open it in Unlock PDF first")).toBeVisible();
    await expect(page.getByText("This isn't a PDF file.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Convert 2 files to Word" })).toBeDisabled();
  });

  test("no pages, or too many, can't be sent", async ({ page }) => {
    await page.goto("/tools/pdf-to-word");
    await choose(page, await makePdf("long.pdf", { pages: 205, width: 300 }));
    const field = page.getByRole("textbox", { name: "Pages" });
    await expect(field).toHaveValue("1-200");
    await field.fill("1-201");
    await expect(page.getByText("Choose up to 200 pages at a time.")).toBeVisible();
    await field.fill("");
    await expect(page.getByText("No pages selected.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Convert to Word" })).toBeDisabled();
  });
});
