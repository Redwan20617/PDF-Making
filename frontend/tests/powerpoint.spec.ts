import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, type PDFRawStream } from "@cantoo/pdf-lib";
import { unzipSync } from "fflate";
import type { Page } from "@playwright/test";
import { readNavigation } from "@/lib/pdf/navigation";
import { act, choose, download, expect, pageTexts, test } from "./fixtures";
import { pack, RELATIONS } from "./office-files";

test.skip(process.env.SERVER_TOOLS === "yes", "With a server, office.spec.ts tests this page.");

const NAMES = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RELATIONS}"`;
const PT = 12700; // units of the file in a point
const COLORS = { dk1: "000000", lt1: "FFFFFF", dk2: "1F497D", lt2: "EEECE1", accent1: "4F81BD", accent2: "C0504D", accent3: "9BBB59", accent4: "8064A2", accent5: "4BACC6", accent6: "F79646", hlink: "0000FF", folHlink: "800080" };

const r = (text: string, look = "", inside = "") => `<a:r><a:rPr ${look}>${inside}</a:rPr><a:t>${text}</a:t></a:r>`;
const p = (text: string, look = "", inside = "") => `<a:p><a:pPr ${look}>${inside}</a:pPr>${text}</a:p>`;
const frame = ([x, y, w, h]: number[], look = "", more = "") => `<a:xfrm ${look}><a:off x="${x * PT}" y="${y * PT}"/><a:ext cx="${w * PT}" cy="${h * PT}"/>${more}</a:xfrm>`;
const about = (more = "", holder = "") => `<p:nvSpPr><p:cNvPr id="2" name="x">${more}</p:cNvPr><p:cNvSpPr/><p:nvPr>${holder}</p:nvPr></p:nvSpPr>`;
const holder = (type: string, text: string, own = "") => `<p:sp>${about("", `<p:ph ${type}/>`)}<p:spPr>${own}</p:spPr><p:txBody><a:bodyPr/>${text}</p:txBody></p:sp>`;
/** A shape or a text box. Its text starts at its top left corner. */
const box = (at: number[], text: string, { kind = "rect", look = "", fill = "", turn = "", more = "" } = {}) =>
  `<p:sp>${about(more)}<p:spPr>${frame(at, turn)}<a:prstGeom prst="${kind}"/>${fill}</p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" ${look}/>${text}</p:txBody></p:sp>`;
const solid = (color: string) => `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;
const link = (id: string, kind: string, to: string, outside = false) => `<Relationship Id="${id}" Type="${RELATIONS}/${kind}" Target="${to}"${outside ? ' TargetMode="External"' : ""}/>`;
const links = (inside: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inside}</Relationships>`;

type Slide = { xml: string; links?: string; look?: string };
/** A PowerPoint file with one layout: a title, a list and the number of the slide. */
function powerpoint(name: string, slides: Slide[], { parts = {}, colors = COLORS }: { parts?: Record<string, string>; colors?: Record<string, string> } = {}) {
  const tree = (inside: string) => `<p:cSld><p:spTree>${inside}</p:spTree></p:cSld>`;
  const level = (at: number, left: number, sign: string) => `<a:lvl${at}pPr marL="${left * PT}" indent="${-18 * PT}"><a:buFont typeface="Arial"/><a:buChar char="${sign}"/><a:defRPr sz="${2400 - at * 200}"/></a:lvl${at}pPr>`;
  return pack(name, "ppt/presentation.xml", "presentationml.presentation", {
    "ppt/presentation.xml": `<p:presentation ${NAMES} firstSlideNum="5"><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${960 * PT}" cy="${540 * PT}"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": links(slides.map((_, i) => link(`s${i}`, "slide", `slides/slide${i}.xml`)).join("")),
    "ppt/theme/theme1.xml": `<a:theme ${NAMES}><a:themeElements><a:clrScheme>${Object.entries(colors).map(([name, color]) => `<a:${name}><a:srgbClr val="${color}"/></a:${name}>`).join("")}</a:clrScheme><a:fontScheme><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:cs typeface="Noto Sans Bengali"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
    "ppt/slideMasters/master.xml": `<p:sldMaster ${NAMES}>${tree(holder('type="title"', p(r("Click to edit")), frame([48, 24, 864, 80])) + holder('type="body" idx="1"', p(r("Click to edit")), frame([48, 120, 864, 340])))}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" hlink="hlink"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="3600"/></a:lvl1pPr></p:titleStyle><p:bodyStyle>${level(1, 27, "•")}${level(2, 58, "–")}</p:bodyStyle></p:txStyles></p:sldMaster>`,
    "ppt/slideMasters/_rels/master.xml.rels": links(link("theme", "theme", "../theme/theme1.xml")),
    "ppt/slideLayouts/layout.xml": `<p:sldLayout ${NAMES}>${tree(holder('type="title"', p(r("Click to edit"))) + holder('idx="1"', p(r("Click to edit"))) + holder('type="sldNum" idx="12"', p('<a:fld type="slidenum"><a:t>9</a:t></a:fld>'), frame([800, 500, 100, 30])))}</p:sldLayout>`,
    "ppt/slideLayouts/_rels/layout.xml.rels": links(link("master", "slideMaster", "../slideMasters/master.xml")),
    ...Object.fromEntries(slides.flatMap(({ xml, look = "", links: own = "" }, i) => [
      [`ppt/slides/slide${i}.xml`, `<p:sld ${NAMES} ${look}>${tree(xml)}</p:sld>`],
      [`ppt/slides/_rels/slide${i}.xml.rels`, links(link("layout", "slideLayout", "../slideLayouts/layout.xml") + own)],
    ])),
    ...parts,
  });
}

async function convert(page: Page, file: ReturnType<typeof powerpoint>) {
  await page.goto("/tools/powerpoint-to-pdf");
  await choose(page, file);
  await act(page, "Convert to PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible({ timeout: 20_000 });
  const { name, bytes } = await download(page, "Download PDF");
  // PDF.js gives Bangla in parts, one for each letter with its signs.
  const texts = (await pageTexts(bytes)).map((parts) => parts.join(" ").replace(/[\s\x07]+/g, " ").replace(/(?<=[\u0980-\u09ff]) (?=[\u0980-\u09ff])/g, ""));
  return { name, bytes, doc: await PDFDocument.load(bytes), texts };
}

/** Where each text on a page starts and which way it goes: points from the left and from the top, and degrees clockwise. */
async function places(bytes: Uint8Array, on = 1) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const page = await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(on);
  const all = (await page.getTextContent()).items.flatMap((item) => ("str" in item && item.str.trim() ? [{ text: item.str, x: item.transform[4] as number, y: page.view[3] - item.transform[5], turn: Math.round((-Math.atan2(item.transform[1], item.transform[0]) * 180) / Math.PI) }] : []));
  return (text: string) => all.find((one) => one.text.startsWith(text))!;
}

/** Browsers round places to whole pixels of the screen, so phones and computers differ a little. */
const near = (value: number, goal: number) => expect(Math.abs(value - goal), `${value} is near ${goal}`).toBeLessThan(1);

/** The drawing commands of a page. */
const commands = (doc: PDFDocument, at = 0) => {
  const contents = doc.getPage(at).node.Contents()!;
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
  return streams.map((one) => Buffer.from(decodePDFRawStream(one as PDFRawStream).decode()).toString("latin1")).join("\n");
};

test("a PowerPoint file becomes a PDF with a page for each slide", async ({ page }) => {
  const list = [
    p(r("আমার সোনার বাংলা")),
    p(r("Read ") + r("our site", "", '<a:hlinkClick r:id="web"/>')),
    p(r("Below it"), 'lvl="1"'),
    p(r("One"), "", '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>') + p(r("Two"), "", '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>'),
  ].join("");
  const cell = (text: string, more = "") => `<a:tc ${more}><a:txBody><a:bodyPr/>${p(r(text))}</a:txBody><a:tcPr/></a:tc>`;
  const table = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="t"/><p:nvPr/></p:nvGraphicFramePr>${frame([48, 130, 400, 60]).replaceAll("a:xfrm", "p:xfrm")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="${200 * PT}"/><a:gridCol w="${200 * PT}"/></a:tblGrid><a:tr h="${30 * PT}">${cell("Item")}${cell("Taka")}</a:tr><a:tr h="${30 * PT}">${cell("Joined", 'gridSpan="2"')}${cell("", 'hMerge="1"')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  const number = holder('type="sldNum" idx="12"', p('<a:fld type="slidenum"><a:t>9</a:t></a:fld>'));
  const { name, bytes, doc, texts } = await convert(page, powerpoint("plans.pptx", [
    { xml: holder('type="title"', p(r("The plan"))) + holder('idx="1"', list) + number, links: link("web", "hyperlink", "https://example.org/a", true) },
    { xml: holder('type="title"', p(r("Nobody sees this"))), look: 'show="0"' },
    { xml: holder('type="title"', p(r("The numbers"))) + table + holder('idx="1"', p("")) + number + box([48, 400, 200, 30], p(r("Back to the plan", "", '<a:hlinkClick r:id="back" action="ppaction://hlinksldjump"/>'))), links: link("back", "slide", "slide0.xml") },
  ]));
  expect(name).toBe("plans.pdf");
  expect(doc.getTitle()).toBe("The plan");
  expect(doc.getPages().map((one) => [one.getWidth(), one.getHeight()])).toEqual([[960, 540], [960, 540]]);
  for (const part of ["The plan", "• আমারসোনারবাংলা", "Read our site", "– Below it"]) expect(texts[0]).toContain(part);
  expect(texts[0]).toMatch(/1\. ?One 2\. ?Two/);
  expect(texts[0]).toMatch(/ 5$/); // slide numbers start where the file says, and count hidden slides
  expect(texts[1]).toMatch(/Item Taka Joined .*7/);
  expect(texts.join()).not.toMatch(/Nobody|Click to edit/);
  await expect(page.getByText("Hidden slides aren't in the PDF: 1.")).toBeVisible();
  const { links: found, bookmarks } = readNavigation(doc);
  expect(found.map(({ sheet, goal }) => [sheet, goal])).toEqual([[1, { url: "https://example.org/a" }], [2, { page: 0 }]]);
  expect(bookmarks.map(({ title, page }) => [title, page])).toEqual([["The plan", 0], ["The numbers", 1]]);
  const at = await places(bytes);
  near(at("The plan").x, 410); // in the middle, as the master says
  near(at("– Below it").x, 48 + 7.2 + 58 - 18); // hangs in front of the text
  expect(commands(doc, 1)).toContain("0.31 0.506 0.741 rg"); // the head of the table, in the first accent color
});

test("shapes, groups, SmartArt and formulas keep their place", async ({ page }) => {
  const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="g"/></p:nvGrpSpPr><p:grpSpPr>${frame([500, 100, 200, 200], "", `<a:chOff x="0" y="0"/><a:chExt cx="${100 * PT}" cy="${100 * PT}"/>`)}</p:grpSpPr>${box([50, 50, 50, 20], p(r("Grouped")))}</p:grpSp>`;
  const art = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="s"/></p:nvGraphicFramePr>${frame([100, 300, 300, 200]).replaceAll("a:xfrm", "p:xfrm")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><d:relIds xmlns:d="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="data"/></a:graphicData></a:graphic></p:graphicFrame>`;
  const math = `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="a14">${box([500, 400, 200, 40], p('<a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>E=9</m:t></m:r></m:oMath></a14:m>'))}</mc:Choice><mc:Fallback>${box([500, 400, 200, 40], p(r("Picture instead")))}</mc:Fallback></mc:AlternateContent>`;
  const line = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="6" name="l"/></p:nvCxnSpPr><p:spPr>${frame([700, 450, 100, 0])}<a:prstGeom prst="line"/><a:ln w="${3 * PT}">${solid("00FF00")}<a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>`;
  const { bytes, doc, texts } = await convert(page, powerpoint("shapes.pptx", [{
    xml: [
      box([100, 100, 200, 100], p(r("Star")), { kind: "star5", fill: solid("FF0000") + `<a:ln>${solid("0000FF")}</a:ln>` }),
      box([300, 60, 100, 40], p(r("Turned")), { turn: 'rot="5400000"' }),
      box([20, 20, 60, 200], p(r("Upwards")), { look: 'vert="vert270"' }),
      box([720, 100, 200, 100], p(r("Low")), { look: 'anchor="b"', fill: `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFF00"/></a:gs><a:gs pos="100000"><a:srgbClr val="FF00FF"><a:alpha val="20000"/></a:srgbClr></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill>` }),
      group, art, math, line,
    ].join(""),
    links: link("data", "diagramData", "../diagrams/data1.xml") + link("drawing", "diagramDrawing", "../diagrams/drawing1.xml"),
  }], {
    parts: {
      "ppt/diagrams/data1.xml": '<d:dataModel xmlns:d="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:ext><s:dataModelExt xmlns:s="http://schemas.microsoft.com/office/drawing/2008/diagram" relId="drawing"/></a:ext></d:dataModel>',
      "ppt/diagrams/drawing1.xml": `<p:drawing ${NAMES}><p:spTree>${box([20, 30, 100, 40], p(r("Step one")), { fill: solid("123456") })}</p:spTree></p:drawing>`,
    },
  }));
  const at = await places(bytes);
  near(at("Grouped").x, 600);
  near(at("Grouped").y, 200 + 16.3);
  near(at("Step one").x, 120);
  near(at("Step one").y, 330 + 16.3);
  expect(at("Turned")).toMatchObject({ turn: 90 });
  near(at("Turned").y, 80 - 50);
  expect(at("Upwards")).toMatchObject({ turn: -90 });
  near(at("Upwards").y, 220);
  expect(at("Low").y).toBeGreaterThan(190);
  expect(at("Star").x).toBeGreaterThan(110); // inside the star
  expect(texts[0]).toMatch(/E\s?=\s?9/);
  expect(texts[0]).not.toContain("Picture instead");
  const drawn = commands(doc);
  for (const color of ["1 0 0 rg", "0 0 1 RG", "0 1 0 RG", "0 1 0 rg", " sh"]) expect(drawn).toContain(color);
  expect(drawn).not.toContain("NaN");
});

test("several files come as a ZIP, and each problem is explained", async ({ page }) => {
  await page.goto("/tools/powerpoint-to-pdf");
  const good = powerpoint("one.pptx", [{ xml: box([50, 50, 200, 50], p(r("First"))) }]);
  const chart = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="c"/></p:nvGraphicFramePr>${frame([48, 130, 400, 60]).replaceAll("a:xfrm", "p:xfrm")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></p:graphicFrame>`;
  const picture = `<p:pic><p:nvPicPr><p:cNvPr id="7" name="p"/></p:nvPicPr><p:blipFill><a:blip r:embed="emf"/></p:blipFill><p:spPr>${frame([10, 10, 50, 50])}</p:spPr></p:pic>`;
  await choose(page, [
    good,
    powerpoint("two.pptx", [{ xml: box([50, 50, 200, 50], p(r("Avgvi", "", '<a:latin typeface="SutonnyMJ"/>') + r("Text", "", '<a:latin typeface="Georgia"/>'))) + chart + picture, links: link("emf", "image", "../media/image1.emf") }]),
    { ...good, name: "broken.pptx", buffer: good.buffer.subarray(0, 300) },
    powerpoint("empty.pptx", []),
  ]);
  await act(page, "Convert 4 files to PDF");
  await expect(page.getByText("Your PDFs are ready")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("broken.pptx wasn't converted. This file is damaged, or isn't really a PowerPoint file.")).toBeVisible();
  await expect(page.getByText("empty.pptx wasn't converted. There's nothing to put in a PDF.")).toBeVisible();
  await expect(page.getByText("Bangla text in SutonnyMJ will show the wrong letters.")).toBeVisible();
  await expect(page.getByText("This tool doesn't have Georgia, so it used similar fonts. Check that lines still break where you want them.")).toBeVisible();
  await expect(page.getByText("Left out: 1. In PowerPoint, copy each one")).toBeVisible();
  await expect(page.getByText("such as EMF, WMF and TIFF, so they aren't in the PDF. Left out: 1.")).toBeVisible();
  const { name, bytes } = await download(page, "Download all 2 files (ZIP)");
  expect(name).toBe("powerpoint-to-pdf.zip");
  const files = unzipSync(bytes);
  expect(Object.keys(files)).toEqual(["one.pdf", "two.pdf"]);
  expect(await pageTexts(files["one.pdf"])).toEqual([["First"]]);
});

test("files that can't be converted say why", async ({ page }) => {
  await page.goto("/tools/powerpoint-to-pdf");
  const old = (name: string, text = "") => ({ name, mimeType: "application/vnd.ms-powerpoint", buffer: Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.from(text, "utf16le")]) });
  await choose(page, [old("talk.ppt"), old("locked.pptx", "EncryptedPackage"), { name: "fake.pptx", mimeType: "text/plain", buffer: Buffer.from("hello") }]);
  await expect(page.getByText("This is the old PowerPoint format (PPT).")).toBeVisible();
  await expect(page.getByText("This file is locked with a password.")).toBeVisible();
  await expect(page.getByText("This file is damaged, or isn't really a PowerPoint file.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Convert/ })).toBeDisabled();
});

test("nothing in a file can load something from outside, run code or take forever", async ({ page }) => {
  const url = "https://example.org/spy";
  const tag = `&quot;&gt;&lt;/style&gt;&lt;img src=${url} onerror=alert(1)&gt;`;
  page.on("dialog", () => expect("a script ran").toBe(""));
  const picture = (id: string) => `<p:pic><p:nvPicPr><p:cNvPr id="7" name="p"/></p:nvPicPr><p:blipFill><a:blip ${id}/><a:tile sx="1" sy="1"/></p:blipFill><p:spPr>${frame([10, 10, 50, 50])}</p:spPr></p:pic>`;
  const { doc, texts } = await convert(page, powerpoint("x.pptx", [{
    xml: [
      box([50, 50, 400, 50], p(r(tag, `sz="${tag}" spc="1${tag}" u="${tag}" baseline="${tag}" cap="${tag}"`, `<a:latin typeface="a'${tag}"/><a:hlinkClick r:id="run"/>`), `algn="${tag}" marL="1${tag}" lvl="${tag}"`, `<a:lnSpc><a:spcPct val="${tag}"/></a:lnSpc><a:buChar char="${tag}"/><a:tabLst><a:tab pos="1${tag}" algn="${tag}"/></a:tabLst>`)),
      box([50, 150, 400, 50], p(r("Styled")), { kind: tag, look: `anchor="${tag}" numCol="${tag}" vert="${tag}" rot="${tag}"`, turn: `rot="1${tag}"`, fill: solid(tag) + `<a:ln w="${tag}">${solid(tag)}<a:prstDash val="${tag}"/><a:headEnd type="${tag}"/></a:ln>`, more: '<a:hlinkClick r:id="local"/>' }),
      box([1e7, -1e7, 1e9, 1e9], p(r("Far")), { kind: "sun", fill: solid("FF0000") }),
      box([50, 250, 0, 0], p(r("Flat")), { kind: "gear9", fill: solid("FF0000") }),
      picture('r:link="spy"'), picture('r:embed="spy"'), picture('r:embed="drawing"'),
    ].join(""),
    links: link("spy", "image", url, true) + link("drawing", "image", "../media/spy.svg") + link("run", "hyperlink", "javascript:alert(1)", true) + link("local", "hyperlink", "file:///etc/passwd", true),
  }], {
    colors: { ...COLORS, hlink: tag },
    parts: { "ppt/media/spy.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"><script>alert(1)</script><image href="${url}" width="5" height="5"/></svg>` },
  }));
  expect(texts[0]).toContain(`"></style><img src=${url} onerror=alert(1)>`); // shown as the text it is
  expect(readNavigation(doc).links).toEqual([]);
  expect(commands(doc)).not.toMatch(/NaN|Infinity|undefined/);
  expect(doc.catalog.has(PDFName.of("OpenAction"))).toBe(false);
});
