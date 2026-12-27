import { PDFDocument } from "@cantoo/pdf-lib";
import { strFromU8, unzipSync } from "fflate";
import { act, choose, deleted, download, expect, makePdf, photo, test } from "./fixtures";

test.use({ uploads: true });
test.setTimeout(60_000);

const LINES = ["The committee met on 14 March 2026", "to review the annual budget."];
const BANGLA = ["স্থানীয় প্রশাসন শুকনো খাবার বিতরণ", "শুরু করেছে। মাসিক ভাড়া ১৫,৫০০ টাকা।"];
const ROWS = [["Item", "Amount"], ["Rice", "1,200"], ["Lentils", "12,34,567"]];

/** The text of one part of an Office file. */
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(new Uint8Array(bytes))[name]);
const words = (xml: string) => xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");

test("a scan becomes a Word file that can be compared with it", async ({ page }) => {
  await page.goto("/tools/scanned-pdf-to-word");
  const doc = await PDFDocument.create();
  for (const lines of [LINES, [], BANGLA]) doc.addPage([595, 842]).drawImage(await doc.embedJpg((await photo(page, "", lines)).buffer), { width: 595, height: 842 });
  doc.addPage([595, 842]).drawText("Typed page", { x: 50, y: 700 });
  await choose(page, { name: "নথি.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await page.getByRole("textbox", { name: "Pages" }).fill("1-3");
  const gone = deleted(page);
  await act(page, "Convert to Word");
  await expect(page.getByText("Your Word file is ready")).toBeVisible({ timeout: 40_000 });
  await gone;
  await expect(page.getByText("Page 2: no words could be read.")).toBeVisible();
  await expect(page.getByText("Check names, numbers and dates against the scan.")).toBeVisible();
  await expect(page.getByAltText("Page 1 of your original")).toBeVisible();
  await expect(page.getByAltText("Page 1 of the Word file")).toBeVisible();

  const { name, bytes } = await download(page, "Download Word file");
  expect(name).toBe("নথি.docx");
  const text = words(part(bytes, "word/document.xml"));
  expect(text).toContain(LINES.join(" "));
  expect(text).toContain("মাসিক ভাড়া ১৫,৫০০ টাকা।");
  expect(text).not.toContain("Typed page"); // it wasn't chosen
});

test("a photo of a table becomes numbers in Excel", async ({ page }) => {
  await page.goto("/tools/scanned-pdf-to-excel");
  await choose(page, [await photo(page, "prices.jpg", LINES, ROWS)]);
  await act(page, "Convert to Excel");
  await expect(page.getByText("Your Excel file is ready")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("1 table from 1 picture")).toBeVisible();
  await expect(page.getByAltText("Page 1 of the Excel file")).toBeVisible();
  const { name, bytes } = await download(page, "Download Excel file");
  expect(name).toBe("prices.xlsx");
  const sheet = part(bytes, "xl/worksheets/sheet1.xml");
  expect(sheet).toContain("<v>1200</v>");
  expect(sheet).toContain("<v>1234567</v>");
  expect(part(bytes, "xl/sharedStrings.xml")).not.toContain("committee"); // only the table was asked for
});

test("the file still arrives when the preview doesn't", async ({ page }) => {
  await page.goto("/tools/scanned-pdf-to-word");
  await choose(page, await photo(page, "letter.jpg", LINES));
  await page.route("**/preview", (route) => route.abort());
  await act(page, "Convert to Word");
  await expect(page.getByText("Your Word file is ready")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("heading", { name: "Compare it with your scan" })).toHaveCount(0);
  expect((await download(page, "Download Word file")).bytes.length).toBeGreaterThan(1000);
});

test("what can't be converted is explained", async ({ page }) => {
  await page.goto("/tools/scanned-pdf-to-excel");
  await choose(page, await photo(page, "letter.jpg", LINES));
  await act(page, "Convert to Excel");
  await expect(page.getByText("We didn't find a table on these pages.")).toBeVisible({ timeout: 30_000 });
  await page.goto("/tools/scanned-pdf-to-word");
  await choose(page, [await makePdf("one.pdf", { pages: 1, width: 300 }), await photo(page, "two.jpg", LINES)]);
  await expect(page.getByText("Choose one PDF, or only pictures.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Convert to Word" })).toBeDisabled();
});
