import { readFile } from "node:fs/promises";
import { beginText, degrees, endText, PDFDocument, PDFHexString, setFontAndSize, setTextMatrix, setTextRenderingMode, showText, StandardFonts } from "@cantoo/pdf-lib";
import { plain } from "@/lib/pdf/read-scan";
import { act, choose, download, expect, makePdf, pageTexts, photo, test } from "./fixtures";

test.setTimeout(60_000);

const ENGLISH = ["The committee met on 14 March 2026", "to review the annual budget."];
const BANGLA = ["স্থানীয় প্রশাসন শুকনো খাবার বিতরণ", "শুরু করেছে। মাসিক ভাড়া ১৫,৫০০ টাকা।"];
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

test("a scan becomes searchable, and its text can be compared, copied and saved", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/tools/ocr-pdf");
  const doc = await PDFDocument.create();
  for (const lines of [ENGLISH, BANGLA]) doc.addPage([595, 842]).drawImage(await doc.embedJpg((await photo(page, "", lines)).buffer), { width: 595, height: 842 });
  doc.addPage([595, 842]).drawText("Typed page", { x: 50, y: 700 });
  await choose(page, { name: "minutes.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await expect(page.getByRole("textbox", { name: "Pages" })).toHaveValue("1-3");
  await act(page, "Read text");
  await expect(page.getByText("Your searchable PDF is ready")).toBeVisible({ timeout: 40_000 });

  await expect(page.getByText("Page 3 already had text, so we left it as it was.")).toBeVisible();
  await expect(page.getByAltText("Page 1 of the new PDF")).toBeVisible();
  await expect(page.getByLabel("Text of page 1")).toHaveText(ENGLISH.join(" "));
  await act(page, "Next page");
  await expect(page.getByLabel("Text of page 2")).toContainText("মাসিক ভাড়া ১৫,৫০০ টাকা।");
  await act(page, "Next page");
  await expect(page.getByLabel("Text of page 3")).toHaveText("This page already had text, so it wasn't read.");

  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("minutes-searchable.pdf");
  const [first, second, third] = await pageTexts(bytes);
  expect(flat(first.join(" "))).toBe(ENGLISH.join(" "));
  expect(flat(second.join(" "))).toContain("মাসিক ভাড়া ১৫,৫০০ টাকা।");
  expect(third).toEqual(["Typed page"]);

  await act(page, "Copy all text");
  await expect(page.getByText("Text copied.")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`— 1 —\n\n${ENGLISH.join(" ")}\n\n— 2 —\n\n`);
  const [file] = await Promise.all([page.waitForEvent("download"), act(page, "Download as text")]);
  expect(file.suggestedFilename()).toBe("minutes.txt");
  expect(await readFile(await file.path(), "utf8")).toBe(copied);
});

test("a scan lying on its side is read, and wrong text from an earlier reading is replaced", async ({ page }) => {
  await page.goto("/tools/ocr-pdf");
  const doc = await PDFDocument.create();
  const [scan, font] = [await doc.embedJpg((await photo(page, "", ENGLISH)).buffer), await doc.embedFont(StandardFonts.Helvetica)];
  const lying = doc.addPage([842, 595]);
  lying.drawImage(scan, { x: 842, width: 595, height: 842, rotate: degrees(90) }); // the top is on the left
  const read = doc.addPage([595, 842]);
  read.drawImage(scan, { width: 595, height: 842 });
  const key = read.node.newFontDictionary("Old", font.ref);
  read.pushOperators(beginText(), setTextRenderingMode(3), setFontAndSize(key, 20), setTextMatrix(1, 0, 0, 1, 57, 742), showText(PDFHexString.of(Buffer.from("Tne cornmittee rnet on").toString("hex"))), endText());
  await choose(page, { name: "scans.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await act(page, "Read text");
  await expect(page.getByText("Page 2 already had text, so we left it as it was.")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByLabel("Text of page 1")).toHaveText(ENGLISH.join(" "));

  await act(page, "Change file or options");
  await page.getByLabel("Scans that already have text").selectOption("Read them again");
  await act(page, "Read text");
  await expect(page.getByText("2 pages read")).toBeVisible({ timeout: 40_000 });
  const { bytes } = await download(page, "Download PDF");
  expect((await pageTexts(bytes)).map((texts) => flat(texts.join(" ")))).toEqual([ENGLISH.join(" "), ENGLISH.join(" ")]);
  // Each word lies on its picture: the first line starts 120 of 1240 from the left and 200 of 1754 from the top.
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const made = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  for (const [number, x, y] of [[1, 96, 57], [2, 57, 746]]) {
    const { items } = await (await made.getPage(number)).getTextContent();
    const [, , , , left, bottom] = "transform" in items[0] ? items[0].transform : [];
    expect([Math.abs(left - x) < 6, Math.abs(bottom - y) < 6], `${left}, ${bottom}`).toEqual([true, true]);
  }
});

test("reading can be cancelled, and a missing part is explained", async ({ page, context }) => {
  await page.goto("/tools/ocr-pdf");
  await context.route("**/ocr/ben.traineddata.gz", (route) => route.abort());
  await choose(page, await photo(page, "page.jpg", ENGLISH));
  await act(page, "Read text");
  await expect(page.getByText("The part that reads text couldn't be loaded, or it stopped.")).toBeVisible({ timeout: 30_000 });

  await context.unroute("**/ocr/ben.traineddata.gz");
  await context.route("**/ocr/ben.traineddata.gz", () => {}); // never answers
  await act(page, "Read text");
  await expect(page.getByText("Getting ready.")).toBeVisible();
  await act(page, "Cancel");
  await expect(page.getByRole("button", { name: "Read text" })).toBeEnabled();
});

test("photos become text, in their order", async ({ page }) => {
  await page.goto("/tools/image-to-text");
  await choose(page, [await photo(page, "one.jpg", ENGLISH), await photo(page, "two.jpg", BANGLA)]);
  await page.getByRole("button", { name: "Move two.jpg up" }).click();
  await act(page, "Read text");
  await expect(page.getByText("Your text is ready")).toBeVisible({ timeout: 40_000 });
  const { name, bytes } = await download(page, "Download text file");
  expect(name).toBe("two.txt");
  expect(Buffer.from(bytes).toString()).toMatch(/^— 1 —\n\nস্থানীয় [^]+\n\n— 2 —\n\nThe committee met on 14 March 2026 to review the annual budget\.\n$/);
});

test("what can't be read is explained", async ({ page }) => {
  await page.goto("/tools/bangla-ocr");
  const typed = await makePdf("typed.pdf", { pages: 202, width: 300 });
  await choose(page, [typed, await photo(page, "empty.jpg", [])]);
  const button = page.getByRole("button", { name: "Read text" });
  await expect(page.getByText("Choose one PDF, or only pictures.")).toBeVisible();
  await expect(button).toBeDisabled();
  await act(page, "Remove typed.pdf");
  await button.click();
  await expect(page.getByText("We couldn't read any words on these pages.")).toBeVisible({ timeout: 30_000 });

  await act(page, "Remove empty.jpg");
  await choose(page, typed);
  const pages = page.getByRole("textbox", { name: "Pages" });
  await expect(pages).toHaveValue("1-200"); // the most at a time
  await pages.fill("1-201");
  await expect(page.getByText("Choose up to 200 pages at a time.")).toBeVisible();
  await expect(button).toBeDisabled();
  await pages.fill("201-202");
  await button.click();
  await expect(page.getByText("These pages already have text that can be searched")).toBeVisible({ timeout: 30_000 });
});

test("lines are joined into paragraphs by where they lie", () => {
  /** Each line is its text, left and top. A letter is 10 wide and a line 20 high. */
  const text = (...lines: [string, number, number][]) =>
    plain(
      lines.flatMap(([words, left, top], line) =>
        [...words.matchAll(/[^ ]+/g)].map(({ 0: text, index }) => ({ text, sure: 90, block: Math.floor(left / 900), line, left: left + 10 * index, right: left + 10 * (index + text.length), top, bottom: top + 20 })),
      ),
    );
  const [first, second] = ["The committee met on Monday to review the budget and to", "agree on a date."];
  expect(text([first, 0, 0], [second, 0, 30], ["Next paragraph", 0, 75])).toBe(`${first} ${second}\n\nNext paragraph`);
  expect(text([first, 0, 0], [second, 0, 30], [first, 40, 60])).toBe(`${first} ${second}\n${first}`); // the first line of a paragraph is moved in
  expect(text(["It is a long line about the infor-", 0, 0], ["mation in it.", 0, 30])).toBe("It is a long line about the information in it.");
  expect(text(["Abdul Karim", 0, 0], ["House 12, Road 5", 0, 30], ["Dhaka 1205", 0, 60])).toBe("Abdul Karim\nHouse 12, Road 5\nDhaka 1205");
  expect(text([`1. ${first}`, 0, 0], ["continue here for a while.", 30, 30], [`২. ${second}`, 0, 60])).toBe(`1. ${first} continue here for a while.\n২. ${second}`);
  expect(text([first, 0, 0], ["month. Then they agree on a date.", 0, 30])).toBe(`${first} month. Then they agree on a date.`); // a word with a point isn't the start of a list
  expect(text([`Paper${" ".repeat(40)}450.00`, 0, 0], [`Pen${" ".repeat(40)}1,250.00`, 0, 30])).toBe("Paper 450.00\nPen 1,250.00");
  expect(text([first, 0, 0], [second, 0, 30], ["Top of the next column", 900, 0])).toBe(`${first} ${second}\n\nTop of the next column`);
});
