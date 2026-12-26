import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { Cell } from "@/lib/pdf/read-page";
import { textOf } from "@/lib/pdf/to-text";
import { act, choose, download, expect, makePdf, test } from "./fixtures";

const pdf = async (doc: PDFDocument, name = "report.pdf") => ({ name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
const LONG = "The committee met on 14 March 2026 to review the annual budget, and it decided to keep the money for the new school building until the summer.";
const BANGLA = "স্থানীয় প্রশাসন শুকনো খাবার বিতরণ শুরু করেছে, আর ক্ষতিগ্রস্ত পরিবারগুলোর জন্য বিদ্যালয় ভবনে আশ্রয়কেন্দ্র খোলা হয়েছে।";

/** A printed web page, which has real Bangla in it. */
async function printed(page: Page) {
  const font = await readFile("node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff2", "base64");
  await page.setContent(`<style>@font-face { font-family: Bangla; src: url(data:font/woff2;base64,${font}) } body { font: 16px Bangla, sans-serif; width: 420px } td { width: 140px }</style>
    <h1>Minutes</h1><p>${LONG}</p><p>${BANGLA}</p><table><tr><td>Rice<td>5 kg<td>৳৩৫০<tr><td>Lentils<td>2 kg<td>৳২৪০</table>
    <p>12 Lake Road<br>Dhanmondi<br>Dhaka 1209</p><p style="break-before: page">The second page.</p>`);
  await page.evaluate(() => document.fonts.ready);
  return { name: "minutes.pdf", mimeType: "application/pdf", buffer: await page.pdf() };
}

test("the words of a PDF can be compared with the page, copied and saved", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const file = await printed(page);
  await page.goto("/tools/pdf-to-text");
  await choose(page, file);
  await expect(page.getByRole("textbox", { name: "Pages" })).toHaveValue("1-2");
  await act(page, "Get text");
  await expect(page.getByText("Your text is ready")).toBeVisible();
  await expect(page.getByAltText("Page 1 of your PDF")).toBeVisible();
  await expect(page.getByLabel("Text of page 1")).toContainText(BANGLA);
  await act(page, "Next page");
  await expect(page.getByLabel("Text of page 2")).toHaveText("The second page.");

  const { name, bytes } = await download(page, "Download text file");
  expect(name).toBe("minutes.txt");
  const text = bytes.toString("utf8").normalize("NFC");
  expect(text).toBe(`— 1 —\n\nMinutes\n\n${LONG}\n\n${BANGLA}\n\nRice\t5 kg\t৳৩৫০\nLentils\t2 kg\t৳২৪০\n\n12 Lake Road\nDhanmondi\nDhaka 1209\n\n— 2 —\n\nThe second page.\n`.normalize("NFC"));
  await act(page, "Copy all text");
  await expect(page.getByText("Text copied.")).toBeVisible();
  expect((await page.evaluate(() => navigator.clipboard.readText())).normalize("NFC")).toBe(text);

  await act(page, "Change pages");
  await page.getByRole("button", { name: "Page 1", exact: true }).click();
  await act(page, "Get text");
  expect((await download(page, "Download text file")).bytes.toString()).toBe("The second page.\n");
});

test("pages without text are named, and go on to OCR", async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]).drawText("Typed page", { x: 50, y: 300 });
  doc.addPage([400, 400]).drawRectangle({ x: 50, y: 50, width: 300, height: 300 });
  await page.goto("/tools/pdf-to-text");
  await choose(page, await pdf(doc));
  await act(page, "Get text");
  await expect(page.getByText("Page 2 has no text to copy. It's a picture, such as a scan, or it's blank.")).toBeVisible();
  await expect(page.getByLabel("Text of page 1")).toHaveText("Typed page");

  await act(page, "Change pages");
  await page.getByRole("textbox", { name: "Pages" }).fill("2");
  await act(page, "Get text");
  await expect(page.getByText("There's no text to copy on this page. It's a picture, such as a scan or a photo, or it's blank.")).toBeVisible();
  await page.getByRole("link", { name: "Read it with OCR PDF" }).click();
  await expect(page).toHaveURL(/ocr-pdf$/);
  await expect(page.getByText("report.pdf")).toBeVisible();
});

test("answers in a form stand next to their labels", async ({ page }) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([400, 400]);
  sheet.drawText("Full name:", { x: 30, y: 350, size: 12 });
  sheet.drawText("District:", { x: 30, y: 320, size: 12 });
  sheet.drawText("Remarks", { x: 30, y: 280, size: 12 });
  sheet.drawText("Thank you for your answers.", { x: 30, y: 150, size: 12 });
  for (const [label, answer, y] of [["name", "Rahim Uddin", 345], ["district", "Khulna", 315], ["remarks", "None so far", 255]] as const) {
    const field = doc.getForm().createTextField(label);
    field.setText(answer);
    field.addToPage(sheet, { x: label === "remarks" ? 30 : 130, y, width: 200, height: 20, borderWidth: 0 });
    field.setFontSize(12);
  }
  await page.goto("/tools/pdf-to-text");
  await choose(page, await pdf(doc));
  await act(page, "Get text");
  const { bytes } = await download(page, "Download text file");
  expect(bytes.toString().split(/\s+/).join(" ").trim()).toBe("Full name: Rahim Uddin District: Khulna Remarks None so far Thank you for your answers.");
});

test("a locked PDF is turned away", async ({ page }) => {
  await page.goto("/tools/pdf-to-text");
  await choose(page, await makePdf("locked.pdf", { pages: 1, width: 300, password: "secret" }));
  await expect(page.getByText(/Unlock PDF/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Get text" })).toBeHidden();
});

test("letters become words the way a person reads them", () => {
  /** Letters of ten points, each at its place. */
  const write = (text: string, x: number, y: number, wide = 5): Cell[] => [...text].map((char, i) => (char === " " ? { text: " ", box: { x: 0, y: 0, w: 0, h: 0 } } : { text: char, piece: 0, box: { x: x + i * wide, y, w: wide, h: 10 } }));
  const read = (...lines: Cell[][]) => textOf(lines.flat(), [600, 800]);

  // Arabic, stored as it stands on the page. Numbers and English words inside it keep their own direction.
  expect(read(write("2026 ماع PDF انه", 50, 50))).toBe("هنا PDF عام 2026");
  expect(read(write("the word تيب means house", 50, 50))).toBe("the word بيت means house");
  // Drawn twice, to look bold.
  expect(read(write("Total", 50, 50), write("Total", 50.4, 50))).toBe("Total");
  // Joined letters, a bullet of an old font, and a letter that only its own font knows.
  expect(read(write("\uf0b7 \ufb01nal\ue123", 50, 50))).toBe("• final");
  // A word that goes on in the next line, and Chinese, which has no spaces.
  expect(read(write("a consider\u2010", 50, 50, 10), write("able sum", 50, 62, 10))).toBe("a considerable sum");
  expect(read(write("中文没有空格所以", 50, 50, 11), write("不加空格", 50, 62, 11))).toBe("中文没有空格所以不加空格");
  // Beside a picture the column is narrower than the lines above it.
  const beside = ["But a report creeps into the", "camp that Johnston is coming", "with fifty thousand men now,", "and I do not believe any of", "it."].map((line, i) => write(line, 50, 74 + i * 12));
  expect(read(write("It lasted a while, and then it became much too conspicuous and", 50, 50), write("dangerous for use.", 50, 62), ...beside)).toBe(
    "It lasted a while, and then it became much too conspicuous and dangerous for use.\nBut a report creeps into the camp that Johnston is coming with fifty thousand men now, and I do not believe any of it.",
  );
  // A list of short names stays a list.
  expect(read(write("Rahim", 50, 50), write("Karim", 50, 62), write("Salma", 50, 74))).toBe("Rahim\nKarim\nSalma");
  // Cut off the page.
  expect(read(write("Seen", 50, 50), write("Gone", 700, 50))).toBe("Seen");
});
