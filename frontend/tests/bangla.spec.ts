import { execFileSync } from "node:child_process";
import { decodePDFRawStream, PDFDocument, PDFRawStream } from "@cantoo/pdf-lib";
import { act, choose, download, expect, makePdf, outline, pageWidths, test } from "./fixtures";

test("every text has its Bangla", ({}, { project }) => {
  test.skip(project.name === "mobile", "doesn't depend on the screen");
  execFileSync("node", ["scripts/bangla.cjs"], { stdio: "inherit" }); // lists what's missing
});

test("the language menu leads to the same page in the other language", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  await page.getByRole("button", { name: "Language: English" }).click();
  await page.getByRole("link", { name: "বাংলা" }).click();
  await expect(page).toHaveURL(/\/bn\/tools\/merge-pdf$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PDF একসাথে করুন");
  await page.getByRole("link", { name: "PDF ভাগ করুন" }).first().click();
  await expect(page).toHaveURL(/\/bn\/tools\/split-pdf$/);
  await page.getByRole("button", { name: "ভাষা: বাংলা" }).click();
  await expect(page.getByRole("link", { name: "বাংলা", exact: true })).toHaveAttribute("aria-current", "true");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/(?<!\/bn)\/tools\/split-pdf$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Split PDF");
});

test("the Bangla pages have no English sentences", async ({ page }) => {
  for (const path of ["/bn", "/bn/tools", "/bn/pricing", "/bn/privacy", "/bn/tools/merge-pdf", "/bn/tools/pdf-to-word", "/bn/tools/ocr-pdf"]) {
    await page.goto(path);
    const english = await page.locator("body").evaluate((body) => (body as HTMLElement).innerText.split("\n").filter((line) => /[a-z]{2,}(\s+[a-z]{2,}){2}/.test(line)));
    expect(english, path).toEqual([]);
  }
});

test("tools are found by their Bangla and their English names", async ({ page }) => {
  await page.goto("/bn");
  const list = page.locator("main").getByRole("link", { name: "PDF ভাগ করুন" }).first();
  for (const words of ["ভাগ", "split"]) {
    await page.getByRole("searchbox").fill(words);
    await expect(list).toBeVisible();
    await expect(page.locator("main").getByRole("link", { name: "PDF আনলক করুন" })).toHaveCount(0);
  }
});

test("pages chosen with Bangla digits come out, and the counts are in Bangla", async ({ page }) => {
  await page.goto("/bn/tools/extract-pdf-pages");
  await choose(page, await makePdf("report.pdf", { pages: 5, width: 300, vary: true }));
  await page.getByRole("textbox", { name: "পৃষ্ঠা" }).fill("২-৩, 5");
  await act(page, "৩টি পৃষ্ঠা আলাদা করুন");
  const { name, bytes } = await download(page, "PDF ডাউনলোড করুন");
  expect(name).toBe("report-extracted.pdf");
  expect(await pageWidths(bytes)).toEqual([301, 302, 304]);
});

test("bookmarks made on the Bangla site have the names that every PDF reader knows", async ({ page }) => {
  await page.goto("/bn/tools/pdf-links-and-bookmarks");
  await choose(page, await makePdf("report.pdf", { pages: 2, width: 300 }));
  await page.getByRole("textbox", { name: "পৃষ্ঠা" }).fill("২");
  await page.getByRole("textbox", { name: "পৃষ্ঠা" }).press("Enter");
  await page.getByRole("toolbar", { name: "টুল" }).getByRole("button", { name: "বুকমার্ক দিন" }).click();
  await page.getByRole("dialog").getByLabel("নাম").fill("অধ্যায় ২");
  await page.getByRole("dialog").getByRole("button", { name: "বুকমার্ক সেভ করুন" }).click();
  await act(page, "PDF সেভ করুন");
  const { bytes } = await download(page, "PDF ডাউনলোড করুন");
  expect(await outline(bytes)).toEqual([["অধ্যায় ২", 1]]);
});

test("the long Bangla names of the editor's buttons don't run into each other", async ({ page }) => {
  await page.goto("/bn/tools/pdf-editor");
  await choose(page, await makePdf("report.pdf", { pages: 1, width: 300 }));
  const buttons = page.getByRole("toolbar", { name: "টুল" }).getByRole("button");
  await expect(buttons.first()).toBeVisible();
  expect(await buttons.evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.textContent))).toEqual([]);
});

test("a web page gives the same PDF on both sites", async ({ page }) => {
  const html = `<style>table { border-collapse: collapse } td { border: 1px solid #123456; padding: 4px } h1 { border-left: 5px solid red; background: #eee } p { text-decoration: underline }</style>
    <h1>বাংলা and English</h1><p>Text</p><ul><li>One</ul><table><tr><td>Top<td>Left</table>`;
  const contents: string[] = [];
  for (const [site, make, get] of [["", "Make PDF", "Download PDF"], ["/bn", "PDF বানান", "PDF ডাউনলোড করুন"]]) {
    await page.goto(`${site}/tools/html-to-pdf`);
    await choose(page, { name: "page.html", mimeType: "text/html", buffer: Buffer.from(html) });
    await act(page, make);
    const [sheet] = (await PDFDocument.load((await download(page, get)).bytes)).getPages();
    contents.push(new TextDecoder("latin1").decode(decodePDFRawStream(sheet.node.Contents() as PDFRawStream).decode()));
  }
  expect(contents[0]).toContain("0.071 0.204 0.337 rg");
  expect(contents[1]).toBe(contents[0]);
});
