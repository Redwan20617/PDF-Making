import { PDFDocument, PDFName, PDFString, StandardFonts, type PDFPage } from "@cantoo/pdf-lib";
import { strFromU8, unzipSync } from "fflate";
import { numberIn } from "@/lib/pdf/write-excel";
import { act, choose, download, expect, makeImage, photo, test } from "./fixtures";

/** A report with a title, headings, a list, a table with lines, one without, a link, a picture, and page numbers. */
async function report(jpg?: Buffer) {
  const doc = await PDFDocument.create();
  const [plain, bold] = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
  const write = (page: PDFPage, lines: [text: string, x: number, y: number, size?: number, font?: typeof bold][]) => lines.forEach(([text, x, y, size = 11, font = plain]) => page.drawText(text, { x, y, size, font }));
  const pages = [1, 2, 3].map((n) => {
    const page = doc.addPage([500, 700]);
    write(page, [["Yearly report 2025", 60, 675, 9], [`Page ${n} of 3`, 230, 20, 9]]);
    return page;
  });
  write(pages[0], [
    ["Sales in Dhaka", 60, 620, 24, bold],
    ["This year went well for the shop, and most of the numbers", 60, 585],
    ["grew. See our site for the *full* story.", 60, 571],
    ["What we sold", 60, 530, 15, bold],
    ["• Rice and lentils", 70, 505],
    ["• Tea", 70, 491],
    ["Best month", 60, 455, 11, bold],
    ["It was June, when the new bridge opened and people came from the whole country to see it, and", 40, 435, 10],
  ]);
  pages[0].node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [60 + plain.widthOfTextAtSize("grew. See our ", 11), 568, 60 + plain.widthOfTextAtSize("grew. See our site", 11), 582], A: { S: "URI", URI: PDFString.of("https://shop.example/a(1)") } }))]));
  write(pages[1], [["they stayed for lunch.", 40, 630, 10]]);
  const rows = [["Item", "Sold", "Price"], ["Rice", "1,250", "$ 65.50"], ["Tea | green", "=1+1", "(12)"]];
  rows.forEach((row, i) => write(pages[1], row.map((text, column) => [text, 65 + column * 100, 582 - i * 20, 11, i ? plain : bold])));
  for (let i = 0; i < 4; i++) pages[1].drawLine({ start: { x: 60, y: 597 - i * 20 }, end: { x: 360, y: 597 - i * 20 } });
  for (let i = 0; i < 4; i++) pages[1].drawLine({ start: { x: 60 + i * 100, y: 597 }, end: { x: 60 + i * 100, y: 537 } });
  if (jpg) pages[1].drawImage(await doc.embedJpg(jpg), { x: 60, y: 350, width: 160, height: 96 });
  [["Month", "Visitors", "Orders"], ["May", "300", "45"], ["June", "820", "190"], ["July", "790", "171"]].forEach((row, i) => write(pages[2], row.map((text, column) => [text, 60 + column * 120, 600 - i * 18])));
  return { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

test("a PDF becomes Markdown with headings, a list, tables and a link", async ({ page }) => {
  await page.goto("/tools/pdf-to-markdown");
  await choose(page, await report());
  await act(page, "Convert to Markdown");
  await expect(page.getByRole("region", { name: "Preview" })).toContainText("# Sales in Dhaka");
  const { name, bytes } = await download(page, "Download Markdown file");
  expect(name).toBe("report.md");
  expect(bytes.toString()).toBe(`# Sales in Dhaka

This year went well for the shop, and most of the numbers grew. See our [site](https://shop.example/a%281%29) for the \\*full\\* story.

## What we sold

- Rice and lentils
- Tea

### Best month

It was June, when the new bridge opened and people came from the whole country to see it, and they stayed for lunch.

| Item | Sold | Price |
| --- | --- | --- |
| Rice | 1,250 | $ 65.50 |
| Tea \\| green | =1+1 | (12) |

| Month | Visitors | Orders |
| --- | --- | --- |
| May | 300 | 45 |
| June | 820 | 190 |
| July | 790 | 171 |
`);
});

test("headers and pictures are there when asked for", async ({ page }) => {
  await page.goto("/tools/pdf-to-markdown");
  await choose(page, await report(await makeImage(page, "image/jpeg")));
  await page.getByRole("textbox", { name: "Pages" }).fill("2");
  await page.getByLabel("Save the pictures too").check();
  await page.getByLabel("Leave out headers").uncheck();
  await act(page, "Convert to Markdown");
  const text = (await download(page, /report\.md/)).bytes.toString();
  expect(text).toContain("Yearly report 2025");
  expect(text).toContain("Page 2 of 3");
  expect(text).toMatch(/\| Tea \\\| green \| =1\+1 \| \(12\) \|\n\n!\[\]\(page-2-1\.(png|jpg)\)/);
  const picture = await download(page, /page-2-1/);
  const size = await page.evaluate(async (data) => {
    const { width, height } = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))]));
    return [width, height];
  }, picture.bytes.toString("base64"));
  expect(size).toEqual([400, 240]);
});

test("a PDF becomes one web page that runs nothing", async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.setTitle("Notes <b>");
  doc.addPage([400, 400]).drawText('Some <script>alert("hi")</script> & text', { x: 30, y: 300, size: 12 });
  await page.goto("/tools/pdf-to-html");
  await choose(page, { name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await act(page, "Convert to HTML");
  await expect(page.frameLocator('iframe[title="Preview of the new file"]').getByText('Some <script>alert("hi")</script> & text')).toBeVisible();
  const { name, bytes } = await download(page, "Download web page");
  expect(name).toBe("notes.html");
  expect(bytes.toString()).toContain("<title>Notes &lt;b&gt;</title>");
  expect(bytes.toString()).not.toContain("<script");

  await page.goto("/tools/pdf-to-html");
  await choose(page, await report(await makeImage(page, "image/jpeg")));
  await act(page, "Convert to HTML");
  await page.setContent((await download(page, "Download web page")).bytes.toString());
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sales in Dhaka");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "site" })).toHaveAttribute("href", "https://shop.example/a(1)");
  await expect(page.getByRole("columnheader")).toHaveText(["Item", "Sold", "Price", "Month", "Visitors", "Orders"]);
  expect(await page.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(400);
});

test("a PDF becomes an e-book with its headings as chapters", async ({ page }) => {
  await page.goto("/tools/pdf-to-epub");
  await choose(page, await report(await makeImage(page, "image/jpeg")));
  await act(page, "Convert to EPUB");
  const { name, bytes } = await download(page, "Download e-book");
  expect(name).toBe("report.epub");
  expect(bytes.subarray(30, 58).toString()).toBe("mimetypeapplication/epub+zip"); // where readers look for it, and not compressed
  const files = unzipSync(bytes);
  const pages = Object.keys(files).filter((file) => /\.(xhtml|opf|xml)$/.test(file));
  const broken = await page.evaluate((texts) => texts.filter((text) => new DOMParser().parseFromString(text, "application/xml").querySelector("parsererror")), pages.map((file) => strFromU8(files[file])));
  expect(broken).toEqual([]);
  expect(strFromU8(files["book/nav.xhtml"])).toContain("Sales in Dhaka");
  expect(strFromU8(files["book/part-1.xhtml"])).toMatch(/<img src="page-2-1\.(png|jpg)" alt=""\/>/);
  expect(strFromU8(files["book/book.opf"])).toContain("<dc:title>Sales in Dhaka</dc:title>");
});

test("a PDF becomes JSON with the place of everything", async ({ page }) => {
  await page.goto("/tools/pdf-to-json");
  await choose(page, await report());
  await act(page, "Convert to JSON");
  const read = JSON.parse((await download(page, "Download JSON file")).bytes.toString());
  expect(read).toMatchObject({ title: "Sales in Dhaka", pageCount: 3, pages: [{ page: 1, width: 500, height: 700 }, { page: 2 }, { page: 3 }] });
  const [first, second] = read.pages;
  expect(first.blocks.find(({ text }: { text?: string }) => text === "Sales in Dhaka")).toMatchObject({ type: "heading", level: 1, box: { x: 60 } });
  expect(first.blocks.find(({ links }: { links?: string[] }) => links)).toMatchObject({ type: "paragraph", links: ["https://shop.example/a(1)"] });
  expect(second.blocks.find(({ type }: { type: string }) => type === "table")).toMatchObject({ rows: [["Item", "Sold", "Price"], ["Rice", "1,250", "$ 65.50"], ["Tea | green", "=1+1", "(12)"]], box: { x: 60, y: 103, width: 300, height: 60 } });
});

test("tables become Excel sheets with real numbers, or CSV files", async ({ page }) => {
  await page.goto("/tools/extract-pdf-tables");
  await choose(page, await report());
  await act(page, "Get tables");
  await expect(page.getByText("2 tables found")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Tea | green" })).toBeVisible();
  const { name, bytes } = await download(page, "Download Excel file");
  expect(name).toBe("report-tables.xlsx");
  const files = unzipSync(bytes);
  expect(strFromU8(files["xl/workbook.xml"])).toMatch(/name="Page 2".*name="Page 3"/);
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  expect(sheet).toMatch(/<c r="B2" s="\d+"><v>1250<\/v><\/c><c r="C2" s="\d+"><v>65.5<\/v>/);
  expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">=1+1</t>');
  expect(sheet).toMatch(/<c r="C3" s="\d+"><v>-12<\/v>/);

  await act(page, "Change options");
  await page.getByLabel("Save as").selectOption("csv");
  await act(page, "Get tables");
  expect((await download(page, /report-table-1\.csv/)).bytes.toString()).toBe("\ufeffItem,Sold,Price\r\nRice,\"1,250\",$ 65.50\r\nTea | green,'=1+1,(12)\r\n");

  await page.goto("/tools/pdf-to-csv");
  await choose(page, await report());
  await page.getByRole("textbox", { name: "Pages" }).fill("3");
  await act(page, "Convert to CSV");
  const csv = await download(page, "Download CSV file");
  expect(csv.name).toBe("report.csv");
  expect(csv.bytes.toString()).toContain("June,820,190\r\n");
  await act(page, "Change options");
  await page.getByRole("textbox", { name: "Pages" }).fill("1");
  await act(page, "Convert to CSV");
  await expect(page.getByText("No table was found on this page.")).toBeVisible();
});

test("a table that goes on over the next page stays one", async ({ page }) => {
  const doc = await PDFDocument.create();
  for (const [first, last] of [[1, 20], [21, 30]]) {
    const sheet = doc.addPage([400, 500]);
    [["No.", "Name", "Sum"], ...Array.from({ length: last - first + 1 }, (_, i) => [String(first + i), `Name ${first + i}`, String((first + i) * 10)])].forEach((row, i) => row.forEach((text, column) => sheet.drawText(text, { x: 65 + column * 90, y: 455 - i * 20, size: 10 })));
    for (let i = 0; i <= last - first + 2; i++) sheet.drawLine({ start: { x: 60, y: 468 - i * 20 }, end: { x: 330, y: 468 - i * 20 } });
    for (let i = 0; i < 4; i++) sheet.drawLine({ start: { x: 60 + i * 90, y: 468 }, end: { x: 60 + i * 90, y: 468 - (last - first + 2) * 20 } });
  }
  await page.goto("/tools/pdf-to-csv");
  await choose(page, { name: "long.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await act(page, "Convert to CSV");
  await expect(page.getByText("1 table found")).toBeVisible();
  const rows = (await download(page, "Download CSV file")).bytes.toString().trim().split("\r\n");
  expect(rows).toHaveLength(31);
  expect(rows.slice(20, 23)).toEqual(["20,Name 20,200", "21,Name 21,210", "22,Name 22,220"]);
});

test("a scan is sent to OCR", async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawImage(await doc.embedJpg((await photo(page, "a.jpg", ["Some words"])).buffer), { x: 0, y: 0, width: 595, height: 842 });
  for (const [slug, button] of [["pdf-to-json", "Convert to JSON"], ["extract-pdf-tables", "Get tables"]]) {
    await page.goto(`/tools/${slug}`);
    await choose(page, { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
    await act(page, button);
    await expect(page.getByRole("link", { name: "Read it with OCR PDF" })).toBeVisible();
  }
});

test("amounts are numbers, and account numbers aren't", () => {
  const read = (text: string) => numberIn(text)?.value;
  expect(["1,250", "12,34,567", "৳ ১২,৩৪,৫৬৭.৫০", "(12)", "−7", "8.5%", "10.000,00", "Tk. 500", ".5"].map(read)).toEqual([1250, 1234567, 1234567.5, -12, -7, 0.085, 10000, 500, 0.5]);
  expect(["01711000000", "1,25", "12-05", "1.2.3", "A4", "", "12345678901234567", "(12", "27.083.460"].map(read)).toEqual(Array(9).fill(undefined));
  expect(numberIn("12,34,567")!.shown).toContain("##\\,##\\,##0");
  expect(numberIn("১২")!.shown).toBe("[$-5000445]0");
});
