import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { act, choose, download, expect, makePdf, pageTexts, test } from "./fixtures";

test.use({ uploads: true });

/** Two pages with text, and a photo-like picture that has far more detail than the page needs. `fixed` bytes can't be made smaller. */
async function scan(page: Page, fixed = 0) {
  const picture = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1600, 1200];
    const context = canvas.getContext("2d")!;
    const data = context.createImageData(1600, 1200);
    for (let i = 0; i < data.data.length; i += 4) data.data.set([120 + Math.random() * 60, 40 + Math.random() * 60, Math.random() * 60, 255], i);
    context.putImageData(data, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.95);
  });
  const doc = await PDFDocument.create();
  doc.addPage([400, 300]).drawText("Cover", { x: 20, y: 270 });
  const second = doc.addPage([800, 600]);
  second.drawImage(await doc.embedJpg(picture), { x: 50, y: 50, width: 700, height: 500 });
  second.drawText("Receipt 42", { x: 20, y: 570 });
  if (fixed) await doc.attach(new Uint8Array(randomBytes(fixed)), "fixed.bin");
  return { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

const deleted = (page: Page) => page.waitForResponse((answer) => answer.request().method() === "DELETE" && answer.status() === 204);

test("a PDF gets smaller, can be compared, and is deleted from the server", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  await expect(page.getByText("It's uploaded to our server when you press Compress")).toBeVisible();
  const file = await scan(page);
  await choose(page, file);
  const gone = deleted(page);
  await act(page, "Compress PDF");
  await expect(page.getByText("Your smaller PDF is ready")).toBeVisible({ timeout: 20_000 });
  await gone;

  await expect(page.getByText("Page 2 of 2")).toBeVisible(); // the page with the picture comes first
  await expect(page.getByAltText("Page 2 of the new PDF")).toBeVisible();
  await page.getByLabel("Move the border").fill("10");
  await act(page, "Previous page");
  await expect(page.getByAltText("Page 1 of the new PDF")).toBeVisible();

  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("scan-compressed.pdf");
  expect(bytes.length).toBeLessThan(file.buffer.length / 2);
  expect(await pageTexts(bytes)).toEqual([["Cover"], ["Receipt 42"]]);
});

test("a chosen size is reached, or the tool says that it can't be", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  await choose(page, await scan(page, 60_000));
  const button = page.getByRole("button", { name: "Compress PDF" });
  await page.getByLabel("How much to compress").selectOption("target");
  await expect(button).toBeDisabled();
  await page.getByLabel("Largest size in MB").fill("50");
  await expect(page.getByText("Enter a smaller size.")).toBeVisible();
  await page.getByLabel("Largest size in MB").fill("০.২"); // Bangla digits
  await button.click();
  expect((await download(page, "Download PDF")).bytes.length).toBeLessThanOrEqual(0.2 * 1024 ** 2);

  await act(page, "Try another setting");
  await page.getByLabel("Largest size in MB").fill("0.01");
  await button.click();
  await expect(page.getByText("This PDF can't get down to 10 KB and stay readable.")).toBeVisible({ timeout: 20_000 });
});

test("custom settings are checked and used", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  await choose(page, await scan(page));
  await page.getByLabel("How much to compress").selectOption("custom");
  await page.getByLabel("Detail (dpi)").fill("9000");
  await expect(page.getByRole("button", { name: "Compress PDF" })).toBeDisabled();
  await page.getByLabel("Detail (dpi)").fill("60");
  await page.getByLabel("Quality (20 to 95)").fill("30");
  await act(page, "Compress PDF");
  expect((await download(page, "Download PDF")).bytes.length).toBeLessThan(100_000);
});

test("cancelling deletes the file from the server", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  await choose(page, await scan(page));
  await page.route("**/api/v1/jobs/*-*-*-*", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { state: "running", ahead: 0, progress: { stage: "pictures", step: 0, steps: 9, attempt: 1 }, result: null, error: null } }) : route.continue()));
  const gone = deleted(page);
  await act(page, "Compress PDF");
  await expect(page.getByText("Compressing picture 1 of 9")).toBeVisible();
  await act(page, "Cancel");
  await gone;
  await expect(page.getByRole("button", { name: "Compress PDF" })).toBeEnabled();
});

test("problems on the server are explained", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  const doc = await PDFDocument.create();
  doc.addPage();
  await doc.attach(new Uint8Array(randomBytes(100_000)), "fixed.bin");
  await choose(page, { name: "text.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await act(page, "Compress PDF");
  await expect(page.getByText("This setting can't make your PDF any smaller.")).toBeVisible({ timeout: 20_000 });

  await page.route("**/api/v1/jobs/compress-pdf*", (route) => route.fulfill({ status: 503, json: { error: { code: "busy", message: "Our server is busy right now. Please try again in a minute." } } }));
  await act(page, "Compress PDF");
  await expect(page.getByText("Our server is busy right now.")).toBeVisible();
  await page.route("**/api/v1/jobs/compress-pdf*", (route) => route.abort());
  await act(page, "Compress PDF");
  await expect(page.getByText("We couldn't reach our server.")).toBeVisible();
});

test.describe("without an upload", () => {
  test.use({ uploads: false });
  test("files that can't be compressed never leave the device", async ({ page }) => {
    await page.goto("/tools/compress-pdf");
    await choose(page, await makePdf("locked.pdf", { pages: 1, width: 210, password: "x" }));
    await expect(page.getByText("This PDF is password-protected.")).toBeVisible();
    await choose(page, { name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nnothing useful") });
    await expect(page.getByText("This PDF is damaged and can't be read.")).toBeVisible();
    await choose(page, await makePdf("fine.pdf", { pages: 1, width: 210 }));
    await expect(page.getByRole("button", { name: "Compress PDF" })).toBeEnabled();
  });
});
