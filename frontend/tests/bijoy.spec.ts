import { strFromU8, unzipSync } from "fflate";
import type { Page } from "@playwright/test";
import { fromBijoy, readBijoy } from "@/lib/bijoy";
import { act, choose, download, expect, makePdf, test } from "./fixtures";
import { pack, RELATIONS } from "./office-files";

const same = (text: string) => text.normalize("NFC");

test("old Bangla text comes out as real letters", ({}, { project }) => {
  test.skip(project.name === "mobile", "doesn't depend on the screen");
  const pairs = {
    "‡Kv‡bv †Kv‡bv w`b, AvKvk‡Rvov †gN K‡i, Kv‡R gb e‡m bv|": "কোনো কোনো দিন, আকাশজোড়া মেঘ করে, কাজে মন বসে না।",
    "†W‡¯‹i mvg‡bi Rvbvjvi c`©v Zz‡j w`B|": "ডেস্কের সামনের জানালার পর্দা তুলে দিই।",
    "w¯Œ‡b ZvKvB, `‚ieZ©x AvKvk I Bgvi‡Z wKQz †LvuR _v‡K|": "স্ক্রিনে তাকাই, দূরবর্তী আকাশ ও ইমারতে কিছু খোঁজ থাকে।",
    "MYcÖRvZš¿x evsjv‡`k miKvi": "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার",
    "mš¿vm ¯¿x ms¯‹…wZ A¯¿ ¯‘wZ e¯‘ ¯’vb D”P B”Qv Aa¨ÿ e½eÜz": "সন্ত্রাস স্ত্রী সংস্কৃতি অস্ত্র স্তুতি বস্তু স্থান উচ্চ ইচ্ছা অধ্যক্ষ বঙ্গবন্ধু",
    "¸iæZ¡ ïµevi ïi“ ûRyi ü`q ¯^vaxbZv m‡¤§jb D¾¡j cÖkœ D™¢e": "গুরুত্ব শুক্রবার শুরু হুজুর হৃদয় স্বাধীনতা সম্মেলন উজ্জ্বল প্রশ্ন উদ্ভব",
    "ˆ`wbK †bŠKv": "দৈনিক নৌকা",
    "Kvh©µg ag©xq D×…Z A_© evK&cUz evK&‡kŠjx i¨vj A¨vc": "কার্যক্রম ধর্মীয় উদ্ধৃত অর্থ বাক্‌পটু বাক্‌শৌলী র‍্যাল অ্যাপ",
    // codes with two meanings
    "wbæ iæ kÖæwZ LÐ AvÍv mgvß †øn †møv": "নিম্ন রু শ্রুতি খণ্ড আত্মা সমাপ্ত স্নেহ স্লো",
    "“evsjv†`k” ‘XvKv’ gvZ… gvm… Ð bvg t †`k – we‡`k": "“বাংলাদেশ” ‘ঢাকা’ মাতৃ মাস… – নাম : দেশ – বিদেশ",
    "5° 10 × 5 6 ÷ 2 2½ hy× eyw× • evsjv A•K": "৫° ১০ × ৫ ৬ ÷ ২ ২½ যুদ্ধ বুদ্ধি • বাংলা অঙ্ক",
    // other ways to store the same letters: as symbols of Word, as bare codes, typed twice
    "\uf0b5\uf067 \x87`k KKyy": "ক্রম দেশ ককু",
    "আমার †`k": "আমার দেশ",
  };
  for (const [old, now] of Object.entries(pairs)) expect(same(fromBijoy(old)), old).toBe(same(now));
  // Every old letter is used once, in order, whatever the text.
  const all = Array.from({ length: 3000 }, (_, i) => String.fromCharCode(...(i < 224 ? [i + 32] : [32 + ((i * 7919) % 224), 32 + ((i * 104729) % 224)]))).join("");
  expect(readBijoy(all).map(({ from, to }) => all.slice(from, to)).join("")).toBe(all);
});

const NAMES = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${RELATIONS}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml"`;
const fonts = (name: string) => `<w:rFonts w:ascii="${name}" w:hAnsi="${name}"/>`;
const OLD = fonts("SutonnyMJ");
const p = (text: string, look = "") => `<w:p><w:pPr>${look}</w:pPr>${text}</w:p>`;
const r = (text: string, look = "") => `<w:r><w:rPr>${look}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;

function word(name: string, body: string, title = r("c„ôv ", OLD)) {
  const parts = {
    styles: `<w:styles ${NAMES}><w:docDefaults><w:rPrDefault><w:rPr>${fonts("Times New Roman")}<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="N"/><w:style w:type="paragraph" w:styleId="Old"><w:basedOn w:val="N"/><w:rPr>${OLD}<w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>`,
    numbering: `<w:numbering ${NAMES}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1|"/><w:rPr>${OLD}</w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    header: `<w:hdr ${NAMES}>${p(`${title}<w:fldSimple w:instr=" PAGE ">${r("1", title && OLD)}</w:fldSimple>`)}</w:hdr>`,
  };
  return pack(name, "word/document.xml", "wordprocessingml.document", {
    "word/document.xml": `<w:document ${NAMES}><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="header"/></w:sectPr></w:body></w:document>`,
    "word/_rels/document.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.keys(parts).map((id) => `<Relationship Id="${id}" Type="${RELATIONS}/${id}" Target="${id}.xml"/>`).join("")}</Relationships>`,
    ...Object.fromEntries(Object.entries(parts).map(([id, xml]) => [`word/${id}.xml`, xml])),
  }, Object.entries({ styles: "styles", numbering: "numbering", header: "header" }).map(([id, kind]) => `<Override PartName="/word/${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`).join(""));
}
const box = (text: string) => `<w:txbxContent>${p(text)}</w:txbxContent>`;
const BODY = [
  p(r("evsjv‡`k miKvi"), '<w:pStyle w:val="Old"/>'),
  // Word splits words anywhere, also between a sign and its letter
  p(r("Avgv", OLD) + '<w:proofErr w:type="spellStart"/>' + r("‡", OLD) + r("`i †mvbvi evsjv ", `${OLD}<w:color w:val="FF0000"/>`) + r("by Rabindranath (1905)") + r(", 1g cÖKvk|", OLD)),
  p(r("cÖ_g welq", OLD), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
  `<w:tbl><w:tr><w:tc>${p(r("Taka") + "<w:r><w:tab/></w:r>" + r("UvKv", OLD))}</w:tc></w:tr></w:tbl>`,
  p(`<w:r><mc:AlternateContent><mc:Choice Requires="wps">${box(r("ev·", OLD))}</mc:Choice><mc:Fallback>${box(r("ev·", OLD))}</mc:Fallback></mc:AlternateContent></w:r>`),
  p('<w:r><w:sym w:font="SutonnyMJ" w:char="F0B6"/></w:r>' + r("gv", OLD)),
].join("");

async function convert(page: Page, file: Parameters<typeof choose>[1]) {
  await page.goto("/tools/bijoy-to-unicode");
  await choose(page, file);
  await act(page, Array.isArray(file) ? `Convert ${file.length} files` : "Convert 1 file");
}

test("a Word file keeps everything but its old letters", async ({ page }) => {
  const old = word("চিঠি.docx", BODY);
  await convert(page, old);
  await expect(page.getByText("Your Word file is ready")).toBeVisible();
  await expect(page.getByText("are now 1, 2, 3")).toBeVisible();
  await expect(page.getByText("WordArt")).toHaveCount(0);
  const text = page.getByRole("region", { name: "Check the text" }).getByRole("paragraph");
  expect(same((await text.textContent())!)).toBe(same("বাংলাদেশ সরকার\nআমাদের সোনার বাংলা by Rabindranath (1905), ১ম প্রকাশ।\nপ্রথম বিষয়\nTaka\tটাকা\nবাক্স\nক্ষমা\nপৃষ্ঠা ১"));

  const { name, bytes } = await download(page, "Download Word file");
  expect(name).toBe("চিঠি-unicode.docx");
  const [before, after] = [old.buffer, bytes].map((data) => unzipSync(new Uint8Array(data)));
  expect(Object.keys(after)).toEqual(Object.keys(before));
  expect(after["word/_rels/document.xml.rels"]).toEqual(before["word/_rels/document.xml.rels"]);
  const xml = (part: string) => strFromU8(after[`word/${part}.xml`]);
  for (const part of ["document", "styles", "numbering", "header"]) {
    expect(xml(part)).not.toContain("SutonnyMJ");
    expect(await page.evaluate((text) => new DOMParser().parseFromString(text, "text/xml").getElementsByTagName("parsererror").length, xml(part))).toBe(0);
  }
  expect(xml("document")).toContain('<w:r><w:rPr/><w:t xml:space="preserve">by Rabindranath (1905)</w:t></w:r>');
  expect(xml("document")).toContain('<w:rFonts w:ascii="Nirmala UI" w:hAnsi="Nirmala UI" w:cs="Nirmala UI"/><w:color w:val="FF0000"/>');
  expect(xml("styles")).toContain('<w:b/><w:bCs w:val="1"/><w:sz w:val="32"/><w:szCs w:val="32"/>'); // the values that Word uses for Bangla
  expect(xml("numbering")).toContain('w:val="%1।"');
});

test("several files work together, and those without old text say so", async ({ page }) => {
  await convert(page, [word("old.docx", p(r("evsjv", OLD))), word("new.docx", p(r("বাংলা")), "")]);
  await expect(page.getByText("Your Word files are ready")).toBeVisible();
  await expect(page.getByText("new.docx wasn't converted. There's no text in an old Bangla font")).toBeVisible();
  const { name } = await download(page, "Download Word file");
  expect(name).toBe("old-unicode.docx");

  await page.goto("/tools/bijoy-to-unicode");
  await choose(page, { name: "letter.docx", mimeType: "application/octet-stream", buffer: Buffer.from("not a Word file") });
  await expect(page.getByText("This file is damaged, or isn't really a Word file.")).toBeVisible();
  await choose(page, await makePdf("report.pdf", { pages: 1, width: 300 }));
  await expect(page.getByText("1 file skipped. Only Word files (DOCX) work here.")).toBeVisible();
});

test("the Bangla page changes text in the same way", async ({ page }) => {
  await page.goto("/bn/tools/bijoy-to-unicode");
  await choose(page, word("letter.docx", BODY));
  await act(page, "১টি ফাইল রূপান্তর করুন");
  await expect(page.getByRole("region").getByText("আমাদের সোনার বাংলা by Rabindranath (1905), ১ম প্রকাশ।".normalize("NFC"))).toBeVisible();
  const { bytes } = await download(page, "Word ফাইল ডাউনলোড করুন");
  expect(strFromU8(unzipSync(bytes)["word/styles.xml"])).toContain('w:cs="Nirmala UI"');
});

test("pasted text changes at once and can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/tools/bijoy-to-unicode");
  await act(page, "Paste text instead");
  await page.getByLabel("Old Bangla text").fill("Avgvi †`k\nevsjv†`k| \u009d");
  await expect(page.getByLabel("In Unicode")).toHaveValue(same("আমার দেশ\nবাংলাদেশ। \u009d"));
  await expect(page.getByText("English words in this text turn into Bangla letters too")).toBeVisible();
  await expect(page.getByText("These signs aren't part of the old Bangla fonts")).toBeVisible();
  await act(page, "Copy all text");
  await expect(page.getByText("Text copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(same("আমার দেশ\nবাংলাদেশ। \u009d\n"));
  await page.getByLabel("Old Bangla text").fill("বাংলা");
  await expect(page.getByLabel("In Unicode")).toHaveValue("বাংলা");
  await expect(page.getByText("Some of this text is Unicode already.")).toBeVisible();
  await act(page, "Use a Word file");
  await expect(page.getByText("Drop your Word files (DOCX) here")).toBeVisible();
});
