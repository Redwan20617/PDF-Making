import { PDFDocument } from "@cantoo/pdf-lib";
import { unzipSync } from "fflate";
import type { Page } from "@playwright/test";
import { readNavigation } from "@/lib/pdf/navigation";
import { act, choose, download, expect, pageTexts, test } from "./fixtures";
import { pack, RELATIONS } from "./office-files";

test.skip(process.env.SERVER_TOOLS === "yes", "With a server, office.spec.ts tests this page.");

const NAMES = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${RELATIONS}"`;
const DRAWINGS = 'xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const PAPER = '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><pageSetup paperSize="9"/>';
const letters = (col: number): string => (col >= 26 ? letters(Math.floor(col / 26) - 1) : "") + String.fromCharCode(65 + (col % 26));
/** A cell: a text or a number, with the number of its style. */
const c = (at: string, value: string | number, style = 0) => (typeof value === "number" ? `<c r="${at}" s="${style}"><v>${value}</v></c>` : `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`);
const row = (at: number, cells: string, more = "") => `<row r="${at}" ${more}>${cells}</row>`;
const data = (rows: string[], before = "", after = "") => `<worksheet ${NAMES}>${before}<sheetData>${rows.join("")}</sheetData>${after}</worksheet>`;

type Sheet = { name: string; xml: string; state?: string; /** Other files that it points to. */ links?: string };
/** An Excel file. `formats` are number formats, for the styles 1, 2, 3 and so on. */
function excel(name: string, sheets: Sheet[], { formats = [], looks = "", names = "", parts = {} }: { formats?: string[]; looks?: string; names?: string; parts?: Record<string, string> } = {}) {
  const links = (inside: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inside}</Relationships>`;
  return pack(name, "xl/workbook.xml", "spreadsheetml.sheet", {
    "xl/workbook.xml": `<workbook ${NAMES}><sheets>${sheets.map(({ name, state = "visible" }, i) => `<sheet name="${name}" sheetId="${i + 1}" state="${state}" r:id="s${i}"/>`).join("")}</sheets><definedNames>${names}</definedNames></workbook>`,
    "xl/_rels/workbook.xml.rels": links(`<Relationship Id="styles" Type="${RELATIONS}/styles" Target="styles.xml"/>` + sheets.map((_, i) => `<Relationship Id="s${i}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")),
    "xl/styles.xml": `<styleSheet ${NAMES}><numFmts>${formats.map((code, i) => `<numFmt numFmtId="${200 + i}" formatCode="${code}"/>`).join("")}</numFmts><fonts><font><sz val="11"/><name val="Calibri"/></font><font><sz val="11"/><name val="SutonnyMJ"/></font><font><sz val="11"/><name val="Georgia"/></font></fonts><fills><fill/><fill/></fills><borders><border/></borders><cellXfs><xf/>${formats.map((_, i) => `<xf numFmtId="${200 + i}"/>`).join("")}${looks}</cellXfs></styleSheet>`,
    ...Object.fromEntries(sheets.map(({ xml }, i) => [`xl/worksheets/sheet${i}.xml`, xml])),
    ...Object.fromEntries(sheets.flatMap(({ links: own }, i) => (own ? [[`xl/worksheets/_rels/sheet${i}.xml.rels`, links(own)]] : []))),
    ...parts,
  });
}

async function convert(page: Page, file: ReturnType<typeof excel>) {
  await page.goto("/tools/excel-to-pdf");
  await choose(page, file);
  await act(page, "Convert to PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible({ timeout: 20_000 });
  const { name, bytes } = await download(page, "Download PDF");
  // PDF.js gives Bangla in parts, one for each letter with its signs.
  const texts = (await pageTexts(bytes)).map((parts) => parts.join(" ").replace(/[\s\x07]+/g, " ").replace(/(?<=[\u0980-\u09ff]) (?=[\u0980-\u09ff])/g, ""));
  return { name, bytes, doc: await PDFDocument.load(bytes), texts };
}

test("an Excel file becomes a PDF with its numbers, repeated rows, headers and links", async ({ page }) => {
  const first = data(
    [
      row(1, c("A1", "Item") + c("B1", "Amount") + c("C1", "Day")),
      row(2, c("A2", "আমার সোনার বাংলা") + c("B2", 1234567.5, 1) + c("C2", 46097, 2)),
      row(3, c("A3", "Hidden row"), 'hidden="1"'),
      row(4, c("A4", "Paid") + c("B4", -20, 3) + c("C4", 0.256, 4)),
      row(5, c("A5", "In Bangla") + c("B5", 120, 5) + '<c r="C5" t="b"><v>1</v></c><c r="D5" t="e"><v>#N/A</v></c><c r="E5" t="str"><f>A1&amp;"s"</f><v>Items</v></c>'),
      row(6, c("A6", "Site") + c("B6", "The last")),
      ...Array.from({ length: 94 }, (_, i) => row(i + 7, c(`A${i + 7}`, `Row ${i + 7}`))),
    ],
    '<cols><col min="1" max="1" width="20" customWidth="1"/><col min="2" max="3" width="14" customWidth="1"/></cols>',
    `<hyperlinks><hyperlink ref="A6" r:id="web"/><hyperlink ref="B6" location="'Second one'!A60"/></hyperlinks>${PAPER}<headerFooter><oddHeader>&amp;LThe file &amp;F&amp;R&amp;"Arial,Bold"&amp;A</oddHeader><oddFooter>&amp;CPage &amp;P of &amp;N</oddFooter></headerFooter>`,
  );
  const { name, doc, texts } = await convert(page, excel("accounts.xlsx", [
    { name: "Money", xml: first, links: `<Relationship Id="web" Type="${RELATIONS}/hyperlink" Target="https://example.org/a" TargetMode="External"/>` },
    { name: "Secret", state: "hidden", xml: data([row(1, c("A1", "Nobody sees this"))]) },
    { name: "Second one", xml: data([row(1, c("A1", "Top")), row(60, c("A60", "Goal"))], "", `${PAPER}<rowBreaks><brk id="30" man="1"/></rowBreaks>`) },
    { name: "Empty", xml: data([]) },
  ], {
    formats: ["[&gt;=100000]##\\,##\\,##0.00;##,##0.00", "d mmmm yyyy", "0.00;[Red](0.00)", "0.0%", "[$-5000445]0"],
    names: '<definedName name="_xlnm.Print_Titles" localSheetId="0">Money!$1:$1</definedName>',
  }));
  expect(name).toBe("accounts.pdf");
  expect(doc.getTitle()).toBe("accounts");
  expect(texts).toHaveLength(5);
  for (const part of ["The file accounts.xlsx", "Money", "Item Amount Day", "আমারসোনারবাংলা", "12,34,567.50", "16 March 2026", "(20.00)", "25.6%", "১২০", "TRUE", "#N/A", "Items", "Page 1 of 5"]) expect(texts[0]).toContain(part);
  expect(texts[1]).toContain("Item Amount Day"); // the first row, again on each page
  expect(texts[2]).toContain("Row 100");
  expect(texts[3]).toBe("Top");
  expect(texts[4]).toBe("Goal");
  expect(texts.join()).not.toMatch(/Hidden row|Nobody/);
  const { links, bookmarks } = readNavigation(doc);
  expect(links.map(({ goal }) => goal)).toEqual([{ url: "https://example.org/a" }, { page: 4 }]);
  expect(bookmarks.map(({ title, page }) => [title, page])).toEqual([["Money", 0], ["Second one", 3]]);
});

test("a wide sheet goes on on other pages, or shrinks to fit", async ({ page }) => {
  const cells = Array.from({ length: 20 }, (_, i) => c(`${letters(i)}1`, `Column ${i + 1}`)).join("");
  const file = excel("wide.xlsx", [{ name: "Sales", xml: data([row(1, cells)], "", PAPER) }]);
  const { texts } = await convert(page, file);
  expect(texts.map((text) => text.match(/Column/g)?.length)).toEqual([10, 10]);
  await expect(page.getByText("Some columns didn't fit on the page")).toBeVisible();
  await act(page, "Change files or layout");
  await page.getByLabel("Wide sheets").selectOption("Shrink to fit all columns on the page");
  await act(page, "Convert to PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Some columns didn't fit on the page")).toBeHidden();
  expect((await pageTexts((await download(page, "Download PDF")).bytes)).map((words) => words.join(" ").match(/Column/g)?.length)).toEqual([20]);
});

test("a long text makes the printed part of a sheet wider", async ({ page }) => {
  const long = "This text is long and goes on over empty cells after the last one in use, so it needs a second page to be read to its very end";
  const file = excel("long.xlsx", [{ name: "One", xml: data([row(1, c("A1", long))], "", PAPER) }]);
  const { texts } = await convert(page, file);
  expect(texts).toHaveLength(2);
  await act(page, "Change files or layout");
  await page.getByLabel("Wide sheets").selectOption("Shrink to fit all columns on the page");
  await act(page, "Convert to PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible({ timeout: 20_000 });
  expect((await pageTexts((await download(page, "Download PDF")).bytes)).map((words) => words.join(" "))).toEqual([long]);
});

test("texts stay in their cells, and print areas and joined cells are kept", async ({ page }) => {
  const box = `<xdr:wsDr ${DRAWINGS}><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>9</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>12</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:sp><xdr:spPr><a:prstGeom prst="rect"/></xdr:spPr><xdr:txBody><a:bodyPr/><a:p><a:r><a:t>In a box</a:t></a:r></a:p></xdr:txBody></xdr:sp></xdr:twoCellAnchor></xdr:wsDr>`;
  const { bytes, texts } = await convert(page, excel("cells.xlsx", [{
    name: "Cells",
    xml: data([
      row(1, c("A1", "Outside the area")),
      row(2, c("B2", "Joined", 1) + c("F2", "Not in the area")),
      row(3, c("B3", 123456789012, 0) + c("C3", 1.23456789012345) + c("D3", 5, 2)),
      row(4, c("B4", "Words that need three rows of this cell", 3)),
      row(5, c("B5", "Under them") + c("C5", "Turned", 4)),
    ], "", `<mergeCells><mergeCell ref="B2:D2"/></mergeCells>${PAPER}<drawing r:id="box"/>`),
    links: `<Relationship Id="box" Type="${RELATIONS}/drawing" Target="../drawings/drawing1.xml"/>`,
  }], {
    looks: '<xf><alignment horizontal="right"/></xf><xf numFmtId="49"/><xf><alignment wrapText="1"/></xf><xf><alignment textRotation="90"/></xf>',
    names: '<definedName name="_xlnm.Print_Area" localSheetId="0">Cells!$B$2:$D$12</definedName>',
    parts: { "xl/drawings/drawing1.xml": box },
  }));
  expect(texts).toHaveLength(1);
  expect(texts[0]).not.toContain("area");
  expect(texts[0]).toContain("In a box");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { items } = await (await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(1)).getTextContent();
  const at = (text: string) => {
    const found = items.find((item) => "str" in item && item.str.trim() === text);
    if (!found || !("str" in found)) throw new Error(`“${text}” isn't on the page. There is: ${JSON.stringify(items.map((item) => "str" in item && item.str))}`);
    return { x: found.transform[4] as number, y: found.transform[5] as number, w: found.width, across: found.transform[0] as number };
  };
  const joined = at("Joined");
  expect(joined.x + joined.w).toBeGreaterThan(50.4 + 2 * 48); // on the right of three cells of 48 points
  expect(joined.x + joined.w).toBeLessThan(50.4 + 3 * 48);
  expect(at("1.23E+11 1.234568").x).toBeGreaterThan(50.4); // as many digits as there's room for
  expect(at("Under them").y).toBeLessThan(at("Words").y - 60);
  expect(Math.abs(at("Turned").across)).toBeLessThan(0.01);
});

test("several files come as a ZIP, and each problem is explained", async ({ page }) => {
  await page.goto("/tools/excel-to-pdf");
  const good = excel("one.xlsx", [{ name: "One", xml: data([row(1, c("A1", "First"))]) }]);
  const chart = `<xdr:wsDr ${DRAWINGS}><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:row>1</xdr:row></xdr:from><xdr:to><xdr:col>5</xdr:col><xdr:row>9</xdr:row></xdr:to><xdr:graphicFrame><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></xdr:graphicFrame></xdr:twoCellAnchor></xdr:wsDr>`;
  await choose(page, [
    good,
    excel("two.xlsx", [{
      name: "Two",
      xml: data([row(1, c("A1", "Avgvi", 1) + c("B1", "Text", 2) + '<c r="C1"><f>A1</f></c>')], "", `<conditionalFormatting sqref="A1"><cfRule type="expression" priority="1" dxfId="0"><formula>TRUE</formula></cfRule></conditionalFormatting><drawing r:id="d"/>`),
      links: `<Relationship Id="d" Type="${RELATIONS}/drawing" Target="../drawings/drawing1.xml"/>`,
    }], { looks: '<xf fontId="1"/><xf fontId="2"/>', parts: { "xl/drawings/drawing1.xml": chart } }),
    { ...good, name: "broken.xlsx", buffer: good.buffer.subarray(0, 300) },
    excel("empty.xlsx", [{ name: "Empty", xml: data([]) }]),
  ]);
  await act(page, "Convert 4 files to PDF");
  await expect(page.getByText("Your PDFs are ready")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("broken.xlsx wasn't converted. This file is damaged, or isn't really an Excel file.")).toBeVisible();
  await expect(page.getByText("empty.xlsx wasn't converted. There's nothing to put in a PDF.")).toBeVisible();
  await expect(page.getByText("Bangla text in SutonnyMJ will show the wrong letters.")).toBeVisible();
  await expect(page.getByText("This tool doesn't have Georgia, so it used similar fonts.")).toBeVisible();
  await expect(page.getByText("Left out: 1. In Excel, copy each one")).toBeVisible();
  await expect(page.getByText("so their cells are empty in the PDF: 1.")).toBeVisible();
  await expect(page.getByText("Some colors or icons in this file follow a formula")).toBeVisible();
  const { name, bytes } = await download(page, "Download all 2 files (ZIP)");
  expect(name).toBe("excel-to-pdf.zip");
  const files = unzipSync(bytes);
  expect(Object.keys(files)).toEqual(["one.pdf", "two.pdf"]);
  expect(await pageTexts(files["one.pdf"])).toEqual([["First"]]);
});

test("files that can't be converted say why", async ({ page }) => {
  await page.goto("/tools/excel-to-pdf");
  const old = (name: string, text = "") => ({ name, mimeType: "application/vnd.ms-excel", buffer: Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.from(text, "utf16le")]) });
  await choose(page, [old("list.xls"), old("locked.xlsx", "EncryptedPackage"), { name: "fake.xlsx", mimeType: "text/plain", buffer: Buffer.from("hello") }]);
  await expect(page.getByText("This is the old Excel format (XLS).")).toBeVisible();
  await expect(page.getByText("This file is locked with a password.")).toBeVisible();
  await expect(page.getByText("This file is damaged, or isn't really an Excel file.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Convert/ })).toBeDisabled();
});

test("nothing in a file can load something from outside, run code or take forever", async ({ page }) => {
  const url = "https://example.org/spy";
  const tag = `&quot;&gt;&lt;img src=${url} onerror=alert(1)&gt;`;
  page.on("dialog", () => expect("a script ran").toBe(""));
  const drawing = `<xdr:wsDr ${DRAWINGS} xmlns:r="${RELATIONS}"><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>1${tag}</xdr:colOff><xdr:row>2</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>4</xdr:col><xdr:colOff>${tag}</xdr:colOff><xdr:row>5</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:sp><xdr:spPr><a:prstGeom prst="${tag}"/><a:solidFill><a:srgbClr val="${tag}"/></a:solidFill></xdr:spPr><xdr:txBody><a:bodyPr anchor="${tag}" lIns="${tag}"/><a:p><a:r><a:rPr sz="${tag}"><a:latin typeface="${tag}"/></a:rPr><a:t>${tag}</a:t></a:r></a:p></xdr:txBody></xdr:sp></xdr:twoCellAnchor><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:row>2</xdr:row></xdr:from><xdr:to><xdr:col>4</xdr:col><xdr:row>5</xdr:row></xdr:to><xdr:pic><xdr:blipFill><a:blip r:link="spy" r:embed="spy"/></xdr:blipFill><xdr:spPr/></xdr:pic></xdr:twoCellAnchor></xdr:wsDr>`;
  const { doc, texts } = await convert(page, excel("x.xlsx", [{
    name: "One",
    xml: data([
      row(1, c("A1", tag) + '<c r="C1" t="str"><f>HYPERLINK("javascript:alert(1)")</f><v>Click</v></c>' + c("XFD1", "far"), `ht="${tag}"`),
      row(2, c("A2", 5, 1) + c("B2", 7, 2)),
      row(1048576, c("A1048576", "last")),
    ], `<cols><col min="1" max="99999999" width="${tag}"/></cols>`, `<mergeCells><mergeCell ref="A9:XFD1048576"/><mergeCell ref="${tag}"/></mergeCells><hyperlinks><hyperlink ref="A1" r:id="run"/><hyperlink ref="A2" r:id="local"/><hyperlink ref="A3" location="${tag}"/></hyperlinks><pageMargins left="${tag}"/><pageSetup scale="${tag}" fitToWidth="${tag}"/><headerFooter><oddHeader>&amp;"${tag}"&amp;999999999999${tag}</oddHeader></headerFooter><drawing r:id="d"/>`),
    links: `<Relationship Id="d" Type="${RELATIONS}/drawing" Target="../drawings/drawing1.xml"/><Relationship Id="run" Type="${RELATIONS}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/><Relationship Id="local" Type="${RELATIONS}/hyperlink" Target="file:///etc/passwd" TargetMode="External"/>`,
  }], {
    formats: [tag, "0".repeat(50)],
    names: `<definedName name="_xlnm.Print_Titles" localSheetId="0">${tag}</definedName>`,
    parts: { "xl/drawings/drawing1.xml": drawing, "xl/drawings/_rels/drawing1.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="spy" Type="${RELATIONS}/image" Target="${url}" TargetMode="External"/></Relationships>` },
  }));
  expect(texts.join()).toContain(`"><img src=${url} onerror=alert(1)>`); // shown as the text it is
  expect(readNavigation(doc).links).toEqual([]);
});
