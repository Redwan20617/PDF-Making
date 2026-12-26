import { strToU8, unzipSync, zipSync } from "fflate";
import { act, choose, deleted, download, expect, pageTexts, test } from "./fixtures";

test.use({ uploads: true });

const OFFICE = "application/vnd.openxmlformats-officedocument";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** The smallest real Office file: one main part, and whatever it points to. */
function pack(name: string, main: string, type: string, parts: Record<string, string>, others = "") {
  const files = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/${main}" ContentType="${OFFICE}.${type}.main+xml"/>${others}</Types>`,
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${RELATIONS}/officeDocument" Target="${main}"/></Relationships>`,
    ...parts,
  };
  const buffer = Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(HEAD + text)]))));
  return { name, mimeType: "application/octet-stream", buffer };
}

const word = (name: string, text: string, font = "Calibri") =>
  pack(name, "word/document.xml", "wordprocessingml.document", {
    "word/document.xml": `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/></w:rPr><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
  });

function excel(name: string, columns: number) {
  const cells = Array.from({ length: columns }, (_, index) => `<c t="inlineStr"><is><t>Column ${index + 1}</t></is></c>`).join("");
  const sheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  return pack(
    name,
    "xl/workbook.xml",
    "spreadsheetml.sheet",
    {
      "xl/workbook.xml": `<workbook xmlns="${sheet}" xmlns:r="${RELATIONS}"><sheets><sheet name="Sales" sheetId="1" r:id="r1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${RELATIONS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/worksheets/sheet1.xml": `<worksheet xmlns="${sheet}"><sheetData><row>${cells}</row></sheetData></worksheet>`,
    },
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${OFFICE}.spreadsheetml.worksheet+xml"/>`,
  );
}

test("a Word file becomes a PDF and is deleted from the server", async ({ page }) => {
  await page.goto("/tools/word-to-pdf");
  await expect(page.getByText("They're uploaded to our server when you press Convert")).toBeVisible();
  await choose(page, word("চিঠি.docx", "Dear customer"));
  await expect(page.getByRole("button", { name: /^Move/ })).toHaveCount(0); // the order means nothing here
  const gone = deleted(page);
  await act(page, "Convert to PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible({ timeout: 20_000 });
  await gone;
  await expect(page.getByAltText("First page of the new PDF")).toBeVisible();
  await expect(page.getByText("Our server doesn't have")).toBeHidden(); // Calibri has a stand-in of the same size
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("চিঠি.pdf");
  expect((await pageTexts(bytes)).map((words) => words.join(" "))).toEqual(["Dear customer"]);
});

test("several files arrive as a ZIP, and one that fails doesn't stop the others", async ({ page }) => {
  await page.goto("/tools/word-to-pdf");
  const broken = { ...word("broken.docx", "Lost"), buffer: word("broken.docx", "Lost").buffer.subarray(0, 300) };
  await choose(page, [word("report.docx", "First", "Nikosh"), broken, word("report.DOCX", "Avgvi", "SutonnyMJ")]);
  await act(page, "Convert 3 files to PDF");
  await expect(page.getByText("Your PDFs are ready")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("broken.docx wasn't converted. This file is damaged")).toBeVisible();
  await expect(page.getByText("Bangla text in SutonnyMJ will show the wrong letters.")).toBeVisible();
  await expect(page.getByText("Our server doesn't have Nikosh, so it used similar fonts.")).toBeVisible();
  const { name, bytes } = await download(page, "Download all 2 files (ZIP)");
  expect(name).toBe("word-to-pdf.zip");
  const files = unzipSync(bytes);
  expect(Object.keys(files)).toEqual(["report.pdf", "report (2).pdf"]);
  expect(await pageTexts(files["report.pdf"])).toEqual([["First"]]);
});

test("a wide Excel sheet can be shrunk to fit the page", async ({ page }) => {
  await page.goto("/tools/excel-to-pdf");
  await choose(page, excel("sales.xlsx", 20));
  await act(page, "Convert to PDF");
  expect((await pageTexts((await download(page, "Download PDF")).bytes)).length).toBeGreaterThan(1);
  await act(page, "Change files or layout");
  await page.getByLabel("Wide sheets").selectOption("Shrink to fit all columns on the page");
  await act(page, "Convert to PDF");
  const pages = await pageTexts((await download(page, "Download PDF")).bytes);
  expect(pages).toHaveLength(1);
  expect(pages[0].join(" ")).toContain("Column 20");
});

test("cancelling deletes the file from the server", async ({ page }) => {
  await page.goto("/tools/word-to-pdf");
  await choose(page, word("letter.docx", "Dear customer"));
  await page.route("**/api/v1/jobs/*-*-*-*-*", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { state: "running", ahead: 0, progress: { stage: "converting" }, result: null, error: null } }) : route.continue()));
  const gone = deleted(page);
  await act(page, "Convert to PDF");
  await expect(page.getByText("Converting it to PDF")).toBeVisible();
  await act(page, "Cancel");
  await gone;
  await expect(page.getByRole("button", { name: "Convert to PDF" })).toBeEnabled();
});

test("a file of another kind is explained", async ({ page }) => {
  await page.goto("/tools/powerpoint-to-pdf");
  await choose(page, word("slides.pptx", "Not slides"));
  await act(page, "Convert to PDF");
  await expect(page.getByText("This file isn't the type that this tool works with.")).toBeVisible({ timeout: 20_000 });
});

test.describe("without an upload", () => {
  test.use({ uploads: false });
  test("files that can't be converted never leave the device", async ({ page }) => {
    await page.goto("/tools/word-to-pdf");
    await choose(page, [
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
      { name: "fake.docx", mimeType: "application/octet-stream", buffer: Buffer.from("hello") },
    ]);
    await expect(page.getByText("1 file skipped. Only Word files (DOCX, DOC) work here.")).toBeVisible();
    await expect(page.getByText("This file is damaged, or isn't really a Word file.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Convert to PDF" })).toBeDisabled();
  });
});
