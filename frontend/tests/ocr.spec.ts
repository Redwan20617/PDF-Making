import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { act, choose, deleted, download, expect, makePdf, pageTexts, test } from "./fixtures";

test.use({ uploads: true });
test.setTimeout(60_000);

const ENGLISH = ["The committee met on 14 March 2026", "to review the annual budget."];
const BANGLA = ["স্থানীয় প্রশাসন শুকনো খাবার বিতরণ", "শুরু করেছে। মাসিক ভাড়া ১৫,৫০০ টাকা।"];
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** A photo of printed lines, as a JPG. */
async function photo(page: Page, name: string, lines: string[]) {
  const font = await readFile("node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff2", "base64");
  const picture = await page.evaluate(
    async ([font, ...lines]) => {
      document.fonts.add(await new FontFace("Printed", `url(data:font/woff2;base64,${font})`).load());
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [1240, 1754];
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#eee";
      context.fillRect(0, 0, 1240, 1754);
      context.fillStyle = "#222";
      context.font = "44px Printed, sans-serif";
      lines.forEach((line, i) => context.fillText(line, 120, 200 + i * 80));
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    },
    [font, ...lines],
  );
  return { name, mimeType: "image/jpeg", buffer: Buffer.from(picture, "base64") };
}

test("a scan becomes searchable, and its text can be compared, copied and saved", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/tools/ocr-pdf");
  const doc = await PDFDocument.create();
  for (const lines of [ENGLISH, BANGLA]) doc.addPage([595, 842]).drawImage(await doc.embedJpg((await photo(page, "", lines)).buffer), { width: 595, height: 842 });
  doc.addPage([595, 842]).drawText("Typed page", { x: 50, y: 700 });
  await choose(page, { name: "minutes.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await expect(page.getByRole("textbox", { name: "Pages" })).toHaveValue("1-3");
  const gone = deleted(page);
  await act(page, "Read text");
  await expect(page.getByText("Your searchable PDF is ready")).toBeVisible({ timeout: 40_000 });
  await gone;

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
  const typed = await makePdf("typed.pdf", { pages: 52, width: 300 });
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
  await expect(pages).toHaveValue("1-50"); // the most at a time
  await pages.fill("1-51");
  await expect(page.getByText("Choose up to 50 pages at a time.")).toBeVisible();
  await expect(button).toBeDisabled();
  await pages.fill("51-52");
  await button.click();
  await expect(page.getByText("These pages already have text that can be searched")).toBeVisible({ timeout: 30_000 });
});
