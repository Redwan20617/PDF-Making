import { PDFDocument } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { choose, download, drag, expect, makePdf, pageWidths, test } from "./fixtures";

const report = (pages = 4) => makePdf("report.pdf", { pages, width: 301, vary: true });
const tile = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const act = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const saved = async (page: Page) => {
  const { name, bytes } = await download(page, "Download PDF");
  const doc = await PDFDocument.load(bytes);
  return { name, widths: await pageWidths(bytes), turns: doc.getPages().map((item) => item.getRotation().angle) };
};

test("split by ranges, by number of pages and by size", async ({ page }) => {
  await page.goto("/tools/split-pdf");
  await choose(page, await report());
  const split = page.getByRole("button", { name: "Split PDF" });
  await expect(split).toBeDisabled();

  await page.getByLabel("Page ranges").fill("3-9");
  await expect(page.getByText("This PDF has pages 1 to 4.")).toBeVisible();
  await page.getByLabel("Page ranges").fill("1-2, 4, ১-২"); // the last range repeats the first
  await expect(page.getByText("Makes 2 files.")).toBeVisible();
  await split.click();
  const { name, bytes } = await download(page, /^Download all 2 files/);
  expect(name).toBe("report-split.zip");
  const files = unzipSync(bytes);
  expect(Object.keys(files)).toEqual(["report-pages-1-2.pdf", "report-page-4.pdf"]);
  expect(await pageWidths(files["report-pages-1-2.pdf"])).toEqual([301, 302]);
  expect(await pageWidths((await download(page, /^report-page-4/)).bytes)).toEqual([304]);

  await act(page, "Split it another way");
  await page.getByLabel("Split by").selectOption("every");
  await split.click();
  await expect(page.getByRole("list", { name: "Files" }).getByRole("listitem")).toHaveCount(4);

  await act(page, "Split it another way");
  await page.getByLabel("Split by").selectOption("size");
  await expect(page.getByText(/^This PDF is only/)).toBeVisible();
  await page.getByLabel("Largest file size in MB").fill("0.0001");
  await split.click();
  await expect(page.getByText("4 files are larger than you asked for")).toBeVisible();
});

test("extract pages by clicking and by typing", async ({ page }) => {
  await page.goto("/tools/extract-pdf-pages");
  await choose(page, await makePdf("report.pdf", { pages: 4, width: 301, vary: true, form: true }));
  await tile(page, "Page 4").click();
  await tile(page, "Page 2").click();
  await expect(page.getByLabel("Pages to extract")).toHaveValue("2, 4");
  await expect(page.getByText("This PDF has fillable form fields.")).toBeVisible();
  await page.getByLabel("Pages to extract").fill("4, 1-2");
  await expect(tile(page, "Page 1")).toHaveAttribute("aria-pressed", "true");
  await act(page, "Extract 3 pages");
  expect(await saved(page)).toEqual({ name: "report-extracted.pdf", widths: [304, 301, 302], turns: [0, 0, 0] });
});

test("remove pages, but never all of them", async ({ page }) => {
  await page.goto("/tools/remove-pdf-pages");
  await choose(page, await report());
  await page.getByLabel("Pages to remove").fill("1-4");
  await expect(page.getByText("Keep at least one page.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove 4 pages" })).toBeDisabled();
  await tile(page, "Page 1").click();
  await tile(page, "Page 3").click();
  await act(page, "Remove 2 pages");
  expect(await saved(page)).toEqual({ name: "report-shortened.pdf", widths: [301, 303], turns: [0, 0] });
});

test("organize: rotate, move, copy, add, delete and undo", async ({ page }) => {
  await page.goto("/tools/organize-pdf-pages");
  await choose(page, await makePdf("report.pdf", { pages: 4, width: 301, vary: true, bookmarks: true }));
  const save = page.getByRole("button", { name: "Save PDF" });
  const warning = page.getByText("This PDF has bookmarks.");
  await expect(save).toBeDisabled();
  const picture = tile(page, "Page 1").locator("img");
  await expect(picture).toBeVisible();
  const [whole, box] = await Promise.all([picture.boundingBox(), picture.locator("..").boundingBox()]);
  expect(whole!.height).toBeLessThanOrEqual(box!.height + 1); // the page isn't cropped

  await tile(page, "Page 1").click();
  await act(page, "Rotate left");
  await act(page, "Move later");
  await expect(warning).toHaveCount(0); // moving and rotating keep them
  await act(page, "Duplicate");
  await expect(warning).toBeVisible();
  await act(page, "Add blank");
  await act(page, "Clear selection");
  await tile(page, "Page 4").click();
  await act(page, "Delete");
  await expect(tile(page, "Page 4")).toHaveCount(0);
  await act(page, "Undo");
  await expect(tile(page, "Page 4")).toHaveCount(1);
  await act(page, "Rotate right");
  await save.click();
  expect(await saved(page)).toEqual({ name: "report-organized.pdf", widths: [302, 301, 301, 301, 303, 304], turns: [0, 270, 270, 270, 0, 90] });

  await act(page, "Keep arranging"); // nothing is lost after saving
  await expect(tile(page, "Blank")).toHaveCount(1);
});

test("pages can be dragged with a mouse or a finger", async ({ page, isMobile }) => {
  await page.goto("/tools/reorder-pdf-pages");
  await choose(page, await report(3));
  await expect(tile(page, "Page 3").locator("img")).toBeVisible();
  if (isMobile) {
    const [from, to] = await Promise.all(["Page 1", "Page 3"].map(async (name) => (await tile(page, name).boundingBox())!));
    const touch = await page.context().newCDPSession(page);
    const point = (share: number) => [{ x: from.x + 40 + (to.x - from.x) * share, y: from.y + 40 + (to.y - from.y) * share }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
    await page.waitForTimeout(350); // hold, so a swipe still scrolls the page
    for (let i = 1; i <= 10; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(i / 10) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await drag(page, tile(page, "Page 1"), tile(page, "Page 3"));
  }
  await expect(tile(page, "Page 1")).toHaveAccessibleName("Page 1, position 3");
  await act(page, "Save PDF");
  expect((await saved(page)).widths).toEqual([302, 303, 301]);
});

test("rotate starts with every page selected, reverse starts reversed", async ({ page }) => {
  await page.goto("/tools/rotate-pdf");
  await choose(page, await report(2));
  await act(page, "Rotate right");
  await act(page, "Save PDF");
  expect(await saved(page)).toEqual({ name: "report-rotated.pdf", widths: [301, 302], turns: [90, 90] });

  await page.goto("/tools/reverse-pdf");
  await choose(page, await report(3));
  await act(page, "Save PDF");
  expect(await saved(page)).toEqual({ name: "report-reversed.pdf", widths: [303, 302, 301], turns: [0, 0, 0] });
});

test("one-file tools explain files they can't use", async ({ page }) => {
  await page.goto("/tools/split-pdf");
  const refused = async (file: Parameters<typeof choose>[1], reason: string) => {
    await choose(page, file);
    await expect(page.getByText(reason)).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose a PDF" })).toBeVisible();
  };
  await refused(await makePdf("locked.pdf", { pages: 1, width: 300, password: "secret" }), "This PDF is password-protected.");
  await refused({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nnothing useful") }, "This PDF is damaged and can't be read.");
  await refused({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }, "This isn't a PDF file.");

  const two = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    for (const name of ["a.pdf", "b.pdf"]) data.items.add(new File(["%PDF-"], name));
    return data;
  });
  await page.getByTestId("dropzone").dispatchEvent("drop", { dataTransfer: two });
  await expect(page.getByText("This tool works on one PDF at a time.")).toBeVisible();

  await choose(page, await report(1));
  await expect(page.getByText("only one page, so there is nothing to split")).toBeVisible();
});

/** Four colored corners, so every way of turning the picture looks different. Returns the colors a browser shows, corner by corner. */
const corners = (page: Page, image: Uint8Array, type: string) =>
  page.evaluate(
    async ([data, mime]) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], { type: mime }));
      const canvas = new OffscreenCanvas(picture.width, picture.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(picture, 0, 0);
      const at = (x: number, y: number) => {
        const [r, g, b] = context.getImageData(Math.floor(picture.width * x), Math.floor(picture.height * y), 1, 1).data;
        return `${r > 128 ? "R" : "-"}${g > 128 ? "G" : "-"}${b > 128 ? "B" : "-"}`;
      };
      return { size: [picture.width, picture.height], colors: [at(0.2, 0.2), at(0.8, 0.2), at(0.2, 0.8), at(0.8, 0.8)] };
    },
    [Buffer.from(image).toString("base64"), type],
  );

const makeImage = async (page: Page, type: string) =>
  Buffer.from(
    await page.evaluate(async (mime) => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [80, 48];
      const context = canvas.getContext("2d")!;
      ["#f00", "#0f0", "#00f", "#ff0"].forEach((color, i) => {
        context.fillStyle = color;
        context.fillRect((i % 2) * 40, i > 1 ? 24 : 0, 40, 24);
      });
      return canvas.toDataURL(mime, 0.95).split(",")[1];
    }, type),
    "base64",
  );

/** Adds the note a camera writes when it was held sideways. */
function withOrientation(jpeg: Buffer, orientation: number) {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from("Exif\0\0"), tiff]);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, body.length + 2]), body, jpeg.subarray(2)]);
}

test("photos turned any way come out upright, and PDF pages turn back into the same pictures", async ({ page }) => {
  await page.goto("/tools/jpg-to-pdf");
  const jpeg = await makeImage(page, "image/jpeg");
  const photos = Array.from({ length: 8 }, (_, i) => ({ name: `photo${i + 1}.jpg`, mimeType: "image/jpeg", buffer: withOrientation(jpeg, i + 1) }));
  const png = await makeImage(page, "image/png");
  const images = [...photos, { name: "shot.png", mimeType: "image/png", buffer: png }];
  await choose(page, images);
  await page.getByLabel("Page size").selectOption("fit");
  await act(page, "Make PDF from 9 images");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("images.pdf");

  for (const format of ["jpg", "png"]) {
    await page.goto(`/tools/pdf-to-${format}`);
    await choose(page, { name: "images.pdf", mimeType: "application/pdf", buffer: bytes });
    await page.getByLabel("Detail").selectOption("96");
    await act(page, `Convert to ${format.toUpperCase()}`);
    const files = unzipSync((await download(page, /^Download all 9 files/)).bytes);
    for (const [index, { buffer, mimeType }] of images.entries()) {
      const shown = await corners(page, buffer, mimeType);
      expect(await corners(page, files[`images-page-${index + 1}.${format}`], `image/${format === "jpg" ? "jpeg" : "png"}`), `${format} ${index + 1}`).toEqual(shown);
    }
  }
});

test("images fit the paper, and bad images are explained", async ({ page }) => {
  await page.goto("/tools/png-to-pdf");
  const png = await makeImage(page, "image/png");
  await choose(page, [
    { name: "wide.png", mimeType: "image/png", buffer: png },
    { name: "cut.png", mimeType: "image/png", buffer: png.subarray(0, 60) },
    { name: "photo.webp", mimeType: "image/webp", buffer: png },
  ]);
  await expect(page.getByText("1 file skipped. Only JPG and PNG images work here.")).toBeVisible();
  await expect(page.getByText("This image is damaged, or isn't really a JPG or PNG.")).toBeVisible();
  await page.getByRole("button", { name: "Remove cut.png" }).click();
  await act(page, "Make PDF from 1 image");
  const { name, bytes } = await download(page, "Download PDF");
  const { width, height } = (await PDFDocument.load(bytes)).getPage(0).getSize();
  expect([name, Math.round(width), Math.round(height)]).toEqual(["wide.pdf", 842, 595]);
});

test("PDF to JPG converts only the chosen pages", async ({ page }) => {
  await page.goto("/tools/pdf-to-jpg");
  await choose(page, await report(3));
  await expect(page.getByLabel("Pages", { exact: true }).first()).toHaveValue("1-3");
  await tile(page, "Page 1").click();
  await tile(page, "Page 3").click();
  await act(page, "Convert to JPG");
  const { name, bytes } = await download(page, "Download image");
  expect(name).toBe("report-page-2.jpg");
  expect((await corners(page, bytes, "image/jpeg")).size).toEqual([Math.round((302 * 150) / 72), Math.round((400 * 150) / 72)]);
});
