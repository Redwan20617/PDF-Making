import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, type PDFRawStream } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { dateAt, placeOf, scaleFor, stepsOf, ticksOf, trendOf, unitOf } from "@/lib/chart-math";
import { act, choose, download, expect, pageTexts, test } from "./fixtures";
import { pack, RELATIONS } from "./office-files";

const C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const list = (values: (string | number | undefined)[], kind: string) =>
  `<c:${kind}Ref><c:f>x</c:f><c:${kind}Cache><c:ptCount val="${values.length}"/>${values.map((value, i) => (value === undefined ? "" : `<c:pt idx="${i}"><c:v>${value}</c:v></c:pt>`)).join("")}</c:${kind}Cache></c:${kind}Ref>`;
type Series = { name: string; values: (number | string | undefined)[]; color?: string; more?: string };
const series = ({ name, values, color, more = "" }: Series, i: number, names: string[]) =>
  `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${list([name], "str")}</c:tx>${color ? `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr>` : ""}${more}<c:cat>${list(names, "str")}</c:cat><c:val>${list(values, "num")}</c:val></c:ser>`;
const axes = '<c:catAx><c:axId val="1"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx>';
const space = (plot: string, title = "", more = "") =>
  `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${RELATIONS}"><c:chart>${title && `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>${title}</a:t></a:r></a:p></c:rich></c:tx></c:title>`}<c:plotArea>${plot}</c:plotArea><c:legend><c:legendPos val="r"/></c:legend>${more}</c:chart></c:chartSpace>`;
const bars = (all: string, kind = "barChart") => `<c:${kind}><c:barDir val="col"/><c:grouping val="clustered"/>${all}<c:gapWidth val="100"/><c:axId val="1"/><c:axId val="2"/></c:${kind}>${axes}`;
const graphic = (id: string) => `<a:graphic xmlns:a="${A}"><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" xmlns:r="${RELATIONS}" r:id="${id}"/></a:graphicData></a:graphic>`;
const links = (inside: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inside}</Relationships>`;
const link = (id: string, kind: string, to: string) => `<Relationship Id="${id}" Type="${RELATIONS}/${kind}" Target="${to}"/>`;

function word(charts: string[]) {
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const p = (inside: string) => `<w:p><w:r>${inside}</w:r></w:p>`;
  return pack("report.docx", "word/document.xml", "wordprocessingml.document", {
    "word/document.xml": `<w:document xmlns:w="${W}"><w:body>${p("<w:t>Before</w:t>")}${charts.map((_, i) => p(`<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="4572000" cy="2743200"/>${graphic(`c${i}`)}</wp:inline></w:drawing>`)).join("")}${p("<w:t>After</w:t>")}</w:body></w:document>`,
    "word/_rels/document.xml.rels": links(charts.map((_, i) => link(`c${i}`, "chart", `charts/chart${i}.xml`)).join("")),
    ...Object.fromEntries(charts.map((xml, i) => [`word/charts/chart${i}.xml`, xml])),
  });
}

/** An Excel file with a sheet of cells and a chart next to them. */
function excel(rows: (string | number)[][], chart: string, more = "", theme = "") {
  const cells = rows.map((row, y) => `<row r="${y + 1}">${row.map((value, x) => (value === "" ? "" : typeof value === "number" ? `<c r="${"ABCDEF"[x]}${y + 1}"><v>${value}</v></c>` : `<c r="${"ABCDEF"[x]}${y + 1}" t="inlineStr"><is><t>${value}</t></is></c>`)).join("")}</row>`).join("");
  const NAMES = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${RELATIONS}"`;
  return pack("book.xlsx", "xl/workbook.xml", "spreadsheetml.sheet", {
    "xl/workbook.xml": `<workbook ${NAMES}><sheets><sheet name="My data" sheetId="1" r:id="s"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": links(link("s", "worksheet", "worksheets/sheet1.xml") + link("t", "theme", "theme/theme1.xml")),
    "xl/theme/theme1.xml": `<a:theme xmlns:a="${A}">${theme}</a:theme>`,
    "xl/worksheets/sheet1.xml": `<worksheet ${NAMES}><sheetData>${cells}</sheetData><pageSetup orientation="landscape"/><drawing r:id="d"/>${more}</worksheet>`,
    "xl/worksheets/_rels/sheet1.xml.rels": links(link("d", "drawing", "../drawings/drawing1.xml")),
    "xl/drawings/drawing1.xml": `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:absoluteAnchor><xdr:pos x="3175000" y="0"/><xdr:ext cx="4572000" cy="2743200"/><xdr:graphicFrame>${graphic("c")}</xdr:graphicFrame></xdr:absoluteAnchor></xdr:wsDr>`,
    "xl/drawings/_rels/drawing1.xml.rels": links(link("c", "chart", "../charts/chart1.xml")),
    "xl/charts/chart1.xml": chart,
  });
}

function powerpoint(charts: string[]) {
  const NAMES = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="${A}" xmlns:r="${RELATIONS}"`;
  return pack("talk.pptx", "ppt/presentation.xml", "presentationml.presentation", {
    "ppt/presentation.xml": `<p:presentation ${NAMES}><p:sldIdLst><p:sldId id="256" r:id="s"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": links(link("s", "slide", "slides/slide1.xml")),
    "ppt/slides/slide1.xml": `<p:sld ${NAMES}><p:cSld><p:spTree>${charts.map((_, i) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${i + 2}" name="c"/></p:nvGraphicFramePr><p:xfrm><a:off x="${i * 4572000}" y="635000"/><a:ext cx="4445000" cy="3810000"/></p:xfrm>${graphic(`c${i}`)}</p:graphicFrame>`).join("")}</p:spTree></p:cSld></p:sld>`,
    "ppt/slides/_rels/slide1.xml.rels": links(charts.map((_, i) => link(`c${i}`, "chart", `../charts/chart${i}.xml`)).join("")),
    ...Object.fromEntries(charts.map((xml, i) => [`ppt/charts/chart${i}.xml`, xml])),
  });
}

async function convert(page: Page, app: string, file: ReturnType<typeof word>) {
  await page.goto(`/tools/${app}-to-pdf`);
  await choose(page, file);
  await act(page, "Convert to PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible({ timeout: 20_000 });
  const { bytes } = await download(page, "Download PDF");
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.lookup(PDFName.of("Contents"));
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
  const drawn = streams.map((stream) => Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode()).toString("latin1")).join("\n");
  /** The outlines of everything filled with a color, as corners. */
  const shapes = (color: string) => {
    const parts = [0, 2, 4].map((at) => Number((parseInt(color.slice(at, at + 2), 16) / 255).toFixed(3)));
    return [...drawn.matchAll(/^q (?:\/\S+ gs )?([\d.]+) ([\d.]+) ([\d.]+) rg\n([\s\S]*?)f Q$/gm)]
      .filter((match) => parts.every((part, i) => Math.abs(part - Number(match[i + 1])) < 0.003))
      .flatMap((match) => match[4].split("h").map((shape) => [...shape.matchAll(/([-\d.]+) ([-\d.]+) [ml]/g)].map(([, x, y]) => [Number(x), Number(y)])).filter((shape) => shape.length));
  };
  return { drawn, shapes, texts: (await pageTexts(bytes)).map((parts) => parts.join(" ").replace(/\s+/g, " ")) };
}
const high = (shape: number[][]) => Math.max(...shape.map(([, y]) => y)) - Math.min(...shape.map(([, y]) => y));

test("scales, dates and trends are worked out as Excel does it", () => {
  const scale = (low: number, high: number, said = {}, most = 8) => ticksOf(scaleFor(low, high, said, most));
  expect(scale(300, 2640)).toEqual([0, 500, 1000, 1500, 2000, 2500, 3000]);
  expect(scale(-300, 2640)).toEqual([-500, 0, 500, 1000, 1500, 2000, 2500, 3000]);
  expect(scale(1002, 1007, {}, 10)[0]).toBe(999); // close to each other: not from zero
  expect(scale(0, 95, { max: 100, unit: 25 })).toEqual([0, 25, 50, 75, 100]);
  expect(scale(3, 4000, { log: 10 })).toEqual([1, 10, 100, 1000, 10000]);
  for (const [low, high] of [[0, 0], [Infinity, -Infinity], [-1e99, 1e99], [1e99, 1e99], [5, 5.0000000001]]) expect(scale(low, high).length).toBeLessThan(1001);

  const [jan, feb, year] = [45292, 45323, 45658]; // 1 January and 1 February 2024, 1 January 2025
  expect([unitOf([jan, jan + 7]), unitOf([jan, feb]), unitOf([jan, year])]).toEqual(["days", "months", "years"]);
  for (const unit of ["days", "months", "years"] as const) expect(dateAt(placeOf(jan, unit, false), unit, false)).toBe(jan);
  expect(stepsOf(jan, jan + 70, "days", 1, "months", false)).toEqual([jan, feb, feb + 29]);

  expect(trendOf([[1, 3], [2, 5], [3, 7]], "linear", 2)).toMatchObject({ equation: "y = 2x + 1", square: 1 });
  expect(trendOf([[1, 1], [2, 4], [3, 9], [4, 16]], "poly", 2)!.at(5)).toBeCloseTo(25, 6);
  expect(trendOf([[1, 1], [1, 2]], "linear", 2)).toBeUndefined();
});

test.describe("in the browser", () => {
  test.skip(process.env.SERVER_TOOLS === "yes", "With a server, LibreOffice draws the charts.");

  test("a Word file keeps its chart, between the texts around it", async ({ page }) => {
    const all = [{ name: "North", values: [10, 40, 20], color: "4338CA" }, { name: "South", values: [30, -10, 25], color: "D97706" }].map((one, i) => series(one, i, ["Alpha", "Beta", "Gamma"])).join("");
    const { texts, shapes } = await convert(page, "word", word([space(bars(all), "Sales & costs".replace("&", "&amp;"))]));
    expect(texts).toHaveLength(1);
    for (const text of ["Before", "Sales & costs", "Alpha", "Beta", "Gamma", "North", "South", "-20", "50", "After"]) expect(texts[0]).toContain(text);
    // The square in the legend, then three bars as high as their numbers.
    const north = shapes("4338CA").slice(1).map(high);
    expect(north).toHaveLength(3);
    expect(north[1] / north[0]).toBeCloseTo(4, 1);
    expect(high(shapes("D97706")[1]) / north[0]).toBeCloseTo(3, 1);
    await expect(page.getByText(/Left out/)).toBeHidden();
  });

  test("an Excel chart without stored numbers reads the cells, and small charts are drawn too", async ({ page }) => {
    const from = (range: string, kind = "num") => `<c:${kind}Ref><c:f>'My data'!${range}</c:f></c:${kind}Ref>`;
    const chart = space(bars(`<c:ser><c:idx val="0"/><c:tx>${from("$C$1", "str")}</c:tx><c:spPr><a:solidFill><a:srgbClr val="4338CA"/></a:solidFill></c:spPr><c:cat>${from("$A$2:$B$5", "multiLvlStr")}</c:cat><c:val>${from("$C$2:$C$5")}</c:val></c:ser>`));
    const small = `<extLst><ext xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:sparklineGroup type="column"><x14:colorSeries rgb="FF0F766E"/><x14:sparklines><x14:sparkline><xm:f>'My data'!C2:C5</xm:f><xm:sqref>D2</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>`;
    const { texts, shapes } = await convert(page, "excel", excel([["Year", "Part", "Money"], ["2024", "Spring", 100], ["", "Autumn", 300], ["2025", "Summer", 200], ["", "Winter", 400]], chart, small));
    // Each name is in a cell and in the chart. The years stand under two seasons each.
    for (const text of ["Spring", "Winter", "2024", "2025"]) expect(texts[0].split(text)).toHaveLength(3);
    const all = shapes("4338CA").slice(1).map(high);
    expect(all.map((one) => Math.round((one / all[0]) * 10) / 10)).toEqual([1, 3, 2, 4]);
    expect(shapes("0F766E")).toHaveLength(4);
  });

  test("a slide keeps a pie with its shares and a line with a gap", async ({ page }) => {
    const labels = '<c:dLbls><c:showVal val="0"/><c:showPercent val="1"/></c:dLbls>';
    const pie = space(`<c:pieChart><c:varyColors val="1"/>${series({ name: "Votes", values: [1, 1, 2], more: labels }, 0, ["Red", "Green", "Blue"])}</c:pieChart>`);
    const line = space(`<c:lineChart><c:grouping val="standard"/>${series({ name: "Heat", values: [1, 3, undefined, 2, 4], more: '<c:marker><c:symbol val="none"/></c:marker>' }, 0, ["V", "W", "X", "Y", "Z"]).replace("<c:marker>", '<c:spPr><a:ln w="25400"><a:solidFill><a:srgbClr val="BE123C"/></a:solidFill></a:ln></c:spPr><c:marker>')}<c:axId val="1"/><c:axId val="2"/></c:lineChart>${axes}`, "", '<c:dispBlanksAs val="gap"/>');
    const { texts, drawn } = await convert(page, "powerpoint", powerpoint([pie, line]));
    expect(texts[0].match(/\d+%/g)).toEqual(["25%", "25%", "50%"]);
    for (const text of ["Votes", "Red", "Green", "Blue", "Heat"]) expect(texts[0]).toContain(text);
    // The line has two parts of one step each, and there's a piece of it in the legend.
    const lines = [...drawn.matchAll(/0\.745 0\.071 0\.235 RG [\s\S]*?S\n/g)].join("");
    expect([lines.match(/ m\n/g)?.length, lines.match(/ l\n/g)?.length]).toEqual([3, 3]);
  });

  test("nothing in a chart can load something from outside or run code", async ({ page }) => {
    const url = "https://example.org/spy";
    const tag = `&quot;&gt;&lt;img src=${url} onerror=alert(1)&gt;`;
    page.on("dialog", () => expect("a script ran").toBe(""));
    page.on("request", (request) => expect(request.url()).not.toContain("example.org"));
    const chart = space(bars(series({ name: tag, values: [1, 2], color: tag }, 0, [tag, "b"])), tag)
      .replace("<a:r><a:t>", `<a:r><a:rPr sz="${tag}"><a:solidFill><a:schemeClr val="${tag}"/></a:solidFill><a:latin typeface="${tag}"/></a:rPr><a:t>`)
      .replace("</c:chart></c:chartSpace>", `</c:chart><c:spPr><a:ln w="${tag}"><a:solidFill><a:srgbClr val="${tag}"/></a:solidFill><a:prstDash val="${tag}"/></a:ln></c:spPr></c:chartSpace>`);
    const small = `<extLst><ext><x14:sparklineGroups xmlns:x14="x" xmlns:xm="y"><x14:sparklineGroup lineWeight="${tag}"><x14:colorSeries rgb="${tag}"/><x14:sparklines><x14:sparkline><xm:f>'My data'!A1:B1</xm:f><xm:sqref>A2</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>`;
    const colors = ["dk1", "lt1", "accent1"].map((name) => `<a:${name}><a:srgbClr val="${tag}"/></a:${name}>`).join("");
    const { texts } = await convert(page, "excel", excel([[1, 2]], chart, small, `<a:themeElements><a:clrScheme>${colors}</a:clrScheme><a:fontScheme><a:minorFont><a:latin typeface="${tag}"/></a:minorFont></a:fontScheme></a:themeElements>`));
    expect(texts[0].replace(/\s/g, "")).toContain(`"><imgsrc=${url}onerror=alert(1)>`); // shown as the text it is
  });

  test("numbers that make no sense don't stop the tool, and what it can't draw is counted", async ({ page }) => {
    const odd = space(bars(series({ name: "Odd", values: ["NaN", "1e308", -5, "abc", "", "99999999999"] }, 0, ["a"])).replace('<c:axId val="2"/><c:axPos val="l"/>', '<c:axId val="2"/><c:scaling><c:logBase val="1"/><c:min val="1e300"/><c:max val="-1e300"/></c:scaling><c:axPos val="l"/><c:majorUnit val="0.0000001"/>').replace('ptCount val="6"', 'ptCount val="99999999999"'), "Odd numbers");
    const surface = space(bars(series({ name: "Land", values: [1, 2] }, 0, ["a", "b"]), "surfaceChart"));
    const { texts, drawn } = await convert(page, "word", word([odd, surface]));
    expect(texts.join(" ")).toContain("Odd numbers");
    expect(texts.join(" ")).toContain("After");
    expect(drawn).not.toMatch(/NaN|Infinity|undefined/);
    await expect(page.getByText(/can't draw some kinds of charts and SmartArt.*Left out: 1\./)).toBeVisible();
  });
});
