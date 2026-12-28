import { PDFDocument } from "@cantoo/pdf-lib";
import { unzipSync } from "fflate";
import type { Page } from "@playwright/test";
import { readNavigation } from "@/lib/pdf/navigation";
import { act, choose, download, expect, pageTexts, test } from "./fixtures";
import { pack, RELATIONS } from "./office-files";

test.skip(process.env.SERVER_TOOLS === "yes", "With a server, office.spec.ts tests this page.");

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NAMES = `xmlns:w="${W}" xmlns:r="${RELATIONS}"`;
const p = (text: string, look = "") => `<w:p><w:pPr>${look}</w:pPr>${text}</w:p>`;
const r = (text: string, look = "") => `<w:r><w:rPr>${look}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
const field = (name: string) => `<w:fldSimple w:instr=" ${name} ">${r("9")}</w:fldSimple>`;
const PAPER = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708"/>';

/** A Word file from the XML of its body. `parts` are other files in it, each with the kind of link to it. */
function word(name: string, body: string, parts: Record<string, [kind: string, xml: string]> = {}, links = "") {
  const list = Object.entries({ styles: ["styles", `<w:styles ${NAMES}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>`] as [string, string], ...parts });
  return pack(name, "word/document.xml", "wordprocessingml.document", {
    "word/document.xml": `<w:document ${NAMES}><w:body>${body}</w:body></w:document>`,
    "word/_rels/document.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links}${list.map(([id, [kind]]) => `<Relationship Id="${id}" Type="${RELATIONS}/${kind}" Target="${id}.xml"/>`).join("")}</Relationships>`,
    ...Object.fromEntries(list.map(([id, [, xml]]) => [`word/${id}.xml`, xml])),
  });
}

async function convert(page: Page, file: ReturnType<typeof word>) {
  await page.goto("/tools/word-to-pdf");
  await choose(page, file);
  await act(page, "Convert to PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible({ timeout: 20_000 });
  const { name, bytes } = await download(page, "Download PDF");
  const doc = await PDFDocument.load(bytes);
  // PDF.js gives Bangla in parts, one for each letter with its signs.
  const texts = (await pageTexts(bytes)).map((parts) => parts.join(" ").replace(/[\s\x07]+/g, " ").replace(/(?<=[\u0980-\u09ff]) (?=[\u0980-\u09ff])/g, ""));
  return { name, bytes, doc, texts };
}

/** Where each text is: points from the left and from the bottom. */
async function places(bytes: Uint8Array, on: number) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { items } = await (await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(on)).getTextContent();
  return items.flatMap((item) => ("str" in item && item.str.trim() ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number }] : []));
}

test("a Word file becomes a PDF with its headers, notes, lists, tables and links", async ({ page }) => {
  const row = (a: string, b: string, head = "") => `<w:tr><w:trPr>${head}</w:trPr>${[a, b].map((text) => `<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/></w:tcPr>${p(r(text))}</w:tc>`).join("")}</w:tr>`;
  const item = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
  const body = [
    p(r("Annual report"), '<w:pStyle w:val="H1"/>'),
    p(r("আমার সোনার বাংলা", '<w:rFonts w:cs="Noto Sans Bengali"/>') + r(" and English") + '<w:r><w:footnoteReference w:id="2"/></w:r>'),
    p(r("Read ") + `<w:hyperlink r:id="web">${r("our site")}</w:hyperlink>` + r(" or ") + `<w:hyperlink w:anchor="money">${r("the numbers")}</w:hyperlink>`),
    p(r("First thing"), item) + p(r("Second thing"), item),
    p(r("Kept ") + `<w:ins w:id="5">${r("added ")}</w:ins><w:del w:id="6"><w:r><w:delText>deleted</w:delText></w:r></w:del>` + r("hidden", "<w:vanish/>") + r("end")),
    p('<w:r><w:br w:type="page"/></w:r>'),
    p('<w:bookmarkStart w:id="1" w:name="money"/><w:bookmarkEnd w:id="1"/>' + r("The numbers"), '<w:pStyle w:val="H1"/>'),
    `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid>${row("Item", "Taka", "<w:tblHeader/>")}${Array.from({ length: 70 }, (_, i) => row(`Row ${i + 1}`, String(i * 5))).join("")}</w:tbl>`,
    p(""),
    `<w:sectPr><w:headerReference w:type="default" r:id="head"/><w:headerReference w:type="first" r:id="cover"/><w:footerReference w:type="default" r:id="foot"/><w:titlePg/>${PAPER}</w:sectPr>`,
  ].join("");
  const { name, doc, texts } = await convert(page, word("report.docx", body, {
    head: ["header", `<w:hdr ${NAMES}>${p(r("Usual header"))}</w:hdr>`],
    cover: ["header", `<w:hdr ${NAMES}>${p(r("Cover header"))}</w:hdr>`],
    foot: ["footer", `<w:ftr ${NAMES}>${p(r("Page ") + field("PAGE") + r(" of ") + field("NUMPAGES"))}</w:ftr>`],
    footnotes: ["footnotes", `<w:footnotes ${NAMES}><w:footnote w:id="2">${p("<w:r><w:footnoteRef/></w:r>" + r(" A note"))}</w:footnote></w:footnotes>`],
    numbering: ["numbering", `<w:numbering ${NAMES}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1)"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
  }, `<Relationship Id="web" Type="${RELATIONS}/hyperlink" Target="https://example.org/a" TargetMode="External"/>`));
  expect(name).toBe("report.pdf");
  expect(doc.getTitle()).toBe("report");
  expect(texts).toHaveLength(3);
  for (const part of ["Cover header", "Annual report", "আমারসোনারবাংলা and English", "Read our site or the numbers", "1) First thing", "2) Second thing", "Kept added end", "A note"]) expect(texts[0]).toContain(part);
  expect(texts.join()).not.toMatch(/deleted|hidden/);
  for (const [i, text] of texts.slice(1).entries()) {
    expect(text).toContain("Usual header");
    expect(text).toContain("Item Taka"); // the head of the table, again on each page
    expect(text).toContain(`Page ${i + 2} of 3`);
  }
  expect(texts[2]).toContain("Row 70 345");
  const { links, bookmarks } = readNavigation(doc);
  expect(bookmarks.map(({ title, level, page }) => [title, level, page])).toEqual([["Annual report", 0, 0], ["The numbers", 0, 1]]);
  expect(links.map(({ goal }) => goal)).toEqual([{ url: "https://example.org/a" }, { page: 1 }]);
  await expect(page.getByText("Changes that were tracked in the file are shown as if you had accepted them.")).toBeVisible();
  await expect(page.getByText("so it used similar fonts")).toBeHidden(); // Arial has a stand-in of the same size
});

test("columns, tabs, landscape pages and text boxes keep their place", async ({ page }) => {
  const story = Array.from({ length: 12 }, (_, i) => p(r(`Story ${i + 1}`), '<w:spacing w:line="280" w:lineRule="exact"/>')).join("");
  const box = `<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;margin-left:300pt;margin-top:400pt;width:100pt;height:50pt;mso-position-horizontal-relative:page;mso-position-vertical-relative:page" filled="f" stroked="f"><v:textbox inset="0,0,0,0"><w:txbxContent>${p(r("In a box"))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
  const { doc, bytes } = await convert(page, word("columns.docx", [
    p(box + r("Left") + "<w:r><w:tab/></w:r>" + r("Right"), `<w:tabs><w:tab w:val="right" w:pos="9026"/></w:tabs><w:sectPr>${PAPER}</w:sectPr>`),
    story,
    p("", `<w:sectPr><w:type w:val="continuous"/>${PAPER}<w:cols w:num="2" w:space="720"/></w:sectPr>`),
    p(r("After the columns"), `<w:sectPr><w:type w:val="continuous"/>${PAPER}</w:sectPr>`),
    p(r("Wide page")),
    '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708"/></w:sectPr>',
  ].join("")));
  expect(doc.getPages().map((one) => [Math.round(one.getWidth()), Math.round(one.getHeight())])).toEqual([[595, 842], [842, 595]]);
  const all = await places(bytes, 1);
  const at = (text: string) => all.find((one) => one.text === text)!;
  expect(at("Left").x).toBeCloseTo(72, 0);
  expect(at("Right").x).toBeGreaterThan(490); // ends at the margin, 523 points from the left
  expect(at("Right").y).toBeCloseTo(at("Left").y, 1);
  expect(at("Story 7").y).toBeCloseTo(at("Story 1").y, 1); // both columns are the same height
  expect(at("Story 7").x).toBeCloseTo(72 + (451.3 - 36) / 2 + 36, 0);
  expect(at("After the columns").y).toBeLessThan(at("Story 6").y);
  expect(at("In a box").x).toBeCloseTo(300, 0);
  expect(at("In a box").y).toBeGreaterThan(842 - 450);
  expect(at("In a box").y).toBeLessThan(842 - 400);
});

test("several files come as a ZIP, and each problem is explained", async ({ page }) => {
  await page.goto("/tools/word-to-pdf");
  const chart = '<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="900000" cy="900000"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  const good = word("one.docx", p(r("First")));
  await choose(page, [
    good,
    word("two.docx", p(r("Avgvi", '<w:rFonts w:ascii="SutonnyMJ" w:hAnsi="SutonnyMJ"/>') + r("Text", '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>') + chart)),
    { ...good, name: "broken.docx", buffer: good.buffer.subarray(0, 300) },
  ]);
  await act(page, "Convert 3 files to PDF");
  await expect(page.getByText("Your PDFs are ready")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("broken.docx wasn't converted. This file is damaged, or isn't really a Word file.")).toBeVisible();
  await expect(page.getByText("Bangla text in SutonnyMJ will show the wrong letters.")).toBeVisible();
  await expect(page.getByText("This tool doesn't have Georgia, so it used similar fonts.")).toBeVisible();
  await expect(page.getByText("Left out: 1. In Word, copy each one")).toBeVisible();
  const { name, bytes } = await download(page, "Download all 2 files (ZIP)");
  expect(name).toBe("word-to-pdf.zip");
  const files = unzipSync(bytes);
  expect(Object.keys(files)).toEqual(["one.pdf", "two.pdf"]);
  expect(await pageTexts(files["one.pdf"])).toEqual([["First"]]);
});

test("files that can't be converted say why", async ({ page }) => {
  await page.goto("/tools/word-to-pdf");
  const old = (name: string, text = "") => ({ name, mimeType: "application/msword", buffer: Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.from(text, "utf16le")]) });
  await choose(page, [old("letter.doc"), old("locked.docx", "EncryptedPackage"), { name: "fake.docx", mimeType: "text/plain", buffer: Buffer.from("hello") }]);
  await expect(page.getByText("This is the old Word format (DOC).")).toBeVisible();
  await expect(page.getByText("This file is locked with a password.")).toBeVisible();
  await expect(page.getByText("This file is damaged, or isn't really a Word file.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Convert/ })).toBeDisabled();
});

test("nothing in a file can load something from outside, run code or leave its place", async ({ page }) => {
  const url = "https://example.org/spy";
  const bad = `red;background:url(${url})`;
  const tag = `&quot;&gt;&lt;img src=${url} onerror=alert(1)&gt;`;
  const text = `&lt;img src="${url}" onerror="alert(1)"&gt;`;
  page.on("dialog", () => expect("a script ran").toBe(""));
  const v = 'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
  const { doc, texts } = await convert(page, word(`x.docx`, [
    p(r(text)),
    ...[bad, tag].map((one) => p(
      `<w:bookmarkStart w:id="1" w:name="${one}"/>` + r("Styled", `<w:rFonts w:ascii="a'${one}" w:hAnsi="a'${one}"/><w:color w:val="${one}"/><w:sz w:val="${one}"/><w:highlight w:val="${one}"/><w:u w:val="${one}" w:color="${one}"/><w:shd w:fill="${one}"/><w:spacing w:val="1${one}"/><w:position w:val="1${one}"/>`),
      `<w:jc w:val="${one}"/><w:spacing w:before="1${one}" w:line="240${one}"/><w:ind w:left="1${one}"/><w:shd w:fill="${one}"/><w:pBdr><w:top w:val="${one}" w:sz="4${one}" w:color="${one}"/></w:pBdr><w:tabs><w:tab w:val="${one}" w:pos="100${one}" w:leader="${one}"/></w:tabs>`,
    )),
    ...[bad, tag].map((one) => `<w:tbl><w:tblPr><w:tblW w:w="5000${one}" w:type="${one}"/><w:jc w:val="${one}"/><w:tblBorders><w:top w:val="${one}" w:sz="4${one}" w:color="${one}"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="5000${one}"/></w:tblGrid><w:tr><w:trPr><w:trHeight w:val="300${one}" w:hRule="exact"/></w:trPr><w:tc><w:tcPr><w:gridSpan w:val="1${one}"/><w:vAlign w:val="${one}"/><w:shd w:fill="${one}"/></w:tcPr>${p(r("Cell"))}</w:tc></w:tr></w:tbl>`),
    ...[bad, tag].map((one) => p(`<w:r><w:pict><v:rect ${v} style="width:50pt;height:50pt;position:absolute;margin-left:1${one}" fillcolor="${one}" strokecolor="${one}" strokeweight="${one}" href="${url}"><v:fill type="gradient" color2="${one}"/><v:textpath string="${one}" style="font-family:'${one}'"/></v:rect><v:shape ${v} style="width:20pt;height:20pt" path="${one}"><v:imagedata r:id="spy"/></v:shape></w:pict></w:r>`)),
    p('<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="900000" cy="900000"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:link="spy" r:embed="drawing"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'),
    p(`<w:hyperlink r:id="run">${r("Click")}</w:hyperlink><w:hyperlink r:id="local">${r("Open")}</w:hyperlink>` + `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "javascript:alert(1)" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("Field")}<w:r><w:fldChar w:fldCharType="end"/></w:r>`),
  ].join(""), {}, [["spy", "image", url], ["run", "hyperlink", "javascript:alert(1)"], ["local", "hyperlink", "file:///etc/passwd"]].map(([id, kind, to]) => `<Relationship Id="${id}" Type="${RELATIONS}/${kind}" Target="${to}" TargetMode="External"/>`).join("")
    + `<Relationship Id="drawing" Type="${RELATIONS}/image" Target="media/spy.svg"/>`));
  expect(texts[0]).toContain(`<img src="${url}" onerror="alert(1)">`); // shown as the text it is
  expect(readNavigation(doc).links.filter(({ goal }) => goal && "url" in goal && goal.url !== url)).toEqual([]);
});
