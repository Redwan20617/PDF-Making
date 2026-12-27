import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { jpegOf } from "@/lib/jpeg";
import { act, choose, download, expect, makePdf, pageTexts, test } from "./fixtures";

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

test("a PDF gets smaller and can be compared", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  const file = await scan(page);
  await choose(page, file);
  await act(page, "Compress PDF");
  await expect(page.getByText("Your smaller PDF is ready")).toBeVisible({ timeout: 20_000 });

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

/** One picture of each kind, on a page of its own. Each has 1200 x 900 points, for a place where 625 x 469 are enough. */
async function kinds() {
  const [width, height] = [1200, 900];
  const plane = (from: number) => Uint8Array.from({ length: width * height }, (_, i) => from + (i % width) / 20 + Math.random() * 40);
  const doc = await PDFDocument.create();
  const { context } = doc;
  const dict = { Type: "XObject", Subtype: "Image", Width: width, Height: height, BitsPerComponent: 8 };
  const picture = (bytes: Uint8Array, more: Record<string, unknown>) => context.register(context.stream(bytes, { ...dict, ...more } as Parameters<typeof context.stream>[1]));
  const [cyan, magenta, yellow, black] = [plane(10), plane(150), plane(60), plane(0)];
  const mixed = Uint8Array.from({ length: width * height * 3 }, (_, i) => [cyan, magenta, yellow][i % 3][Math.floor(i / 3)]);
  const edges = context.register(context.flateStream(plane(120), { ...dict, ColorSpace: "DeviceGray" }));
  const pictures = {
    gray: picture(jpegOf([plane(90)], width, height), { ColorSpace: "DeviceGray", Filter: "DCTDecode" }),
    inks: picture(jpegOf([cyan, magenta, yellow, black], width, height), { ColorSpace: "DeviceCMYK", Filter: "DCTDecode" }),
    "inverted inks": picture(jpegOf([cyan, magenta, yellow, black].map((ink) => ink.map((value) => 255 - value)), width, height), { ColorSpace: "DeviceCMYK", Filter: "DCTDecode", Decode: [1, 0, 1, 0, 1, 0, 1, 0] }),
    "soft edges": picture(mixed, { ColorSpace: "DeviceRGB", SMask: edges }),
    "exact colors": picture(mixed, { ColorSpace: "DeviceRGB", Mask: [0, 1, 0, 1, 0, 1] }),
  };
  for (const ref of Object.values(pictures)) {
    const page = doc.addPage([400, 300]);
    page.node.set(PDFName.of("Resources"), context.obj({ XObject: { P: ref } }));
    page.node.set(PDFName.of("Contents"), context.register(context.stream("q 300 0 0 225 50 40 cm /P Do Q")));
  }
  return { names: Object.keys(pictures), file: { name: "kinds.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) } };
}
/** The picture on each page, as "width color-space", and that of its soft edges. */
async function picturesIn(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const about = ({ dict }: PDFRawStream) => `${dict.get(PDFName.of("Width"))} ${dict.get(PDFName.of("ColorSpace"))}`;
  return doc.getPages().map((page) => {
    const picture = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of("P")) as PDFRawStream;
    const edges = picture.dict.lookup(PDFName.of("SMask"));
    return [about(picture), ...(edges instanceof PDFRawStream ? [about(edges)] : [])].join(", ");
  });
}

test("every kind of picture gets smaller and keeps its kind of color", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  const { names, file } = await kinds();
  await choose(page, file);
  await act(page, "Compress PDF");
  // If a color came out wrong, the tool's own check would have put the old pictures back, and the widths would be 1200.
  const made = await picturesIn((await download(page, "Download PDF")).bytes);
  expect(Object.fromEntries(names.map((name, i) => [name, made[i]]))).toEqual({
    gray: "625 /DeviceGray",
    inks: "625 /DeviceCMYK",
    "inverted inks": "625 /DeviceCMYK",
    "soft edges": "625 /DeviceRGB, 625 /DeviceGray",
    "exact colors": "1200 /DeviceRGB",
  });
});

test("a color mistake never reaches the visitor", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...rest) {
      const context = this.getContext("2d")!;
      context.fillStyle = "#0f0";
      context.fillRect(0, 0, this.width, this.height);
      real.apply(this, rest);
    };
  });
  await page.goto("/tools/compress-pdf");
  await choose(page, await scan(page));
  await act(page, "Compress PDF");
  await expect(page.getByText("This setting can't make your PDF any smaller.")).toBeVisible({ timeout: 20_000 });
});

test("cancelling stops the work, and a file that can't get smaller is explained", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  await choose(page, (await kinds()).file);
  await act(page, "Compress PDF");
  await expect(page.getByText(/^Compressing picture/)).toBeVisible();
  await act(page, "Cancel");
  await expect(page.getByRole("button", { name: "Compress PDF" })).toBeEnabled();
  await act(page, "Change file");

  const doc = await PDFDocument.create();
  doc.addPage();
  await doc.attach(new Uint8Array(randomBytes(100_000)), "fixed.bin");
  await choose(page, { name: "text.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await act(page, "Compress PDF");
  await expect(page.getByText("This setting can't make your PDF any smaller.")).toBeVisible({ timeout: 20_000 });
});

test("files that can't be opened are explained", async ({ page }) => {
  await page.goto("/tools/compress-pdf");
  await choose(page, await makePdf("locked.pdf", { pages: 1, width: 210, password: "x" }));
  await expect(page.getByText("This PDF is password-protected.")).toBeVisible();
  await choose(page, { name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nnothing useful") });
  await expect(page.getByText("This PDF is damaged and can't be read.")).toBeVisible();
});
