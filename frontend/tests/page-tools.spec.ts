import { cmyk, degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString, rgb } from "@cantoo/pdf-lib";
import { unzipSync } from "fflate";
import type { Page } from "@playwright/test";
import { insert, move, shift, without, type Bookmark } from "@/lib/bookmarks";
import { grayJpeg, stepsOf } from "@/lib/gray-jpeg";
import { addressOf, readable } from "@/lib/links";
import { emptyMargins, pulled } from "@/lib/margins";
import { act, choose, contains, download, expect, makeImage, makePdf, on, pageTexts, pick, sheet, test, wholePage } from "./fixtures";

const asFile = (name: string, bytes: Uint8Array) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(bytes) });
const name = PDFName.of;

/** Four pages, turned each way, that all look 400 wide and 300 high. Only part of each can be seen. */
async function turnedPages() {
  const doc = await PDFDocument.create();
  for (const turn of [0, 90, 180, 270]) {
    const [width, height] = turn % 180 ? [300, 400] : [400, 300];
    const page = doc.addPage([width + 100, height + 130]);
    page.setCropBox(70, 90, width, height);
    page.setRotation(degrees(turn));
  }
  return asFile("turned.pdf", await doc.save());
}

/** Where each text starts on its page, from the top left corner as the page is seen, and the size of the page. */
async function placed(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  return Promise.all(
    Array.from({ length: doc.numPages }, async (_, i) => {
      const page = await doc.getPage(i + 1);
      const view = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const texts = items.flatMap((item) => ("str" in item && item.str.trim() ? [{ text: item.str, at: view.convertToViewportPoint(item.transform[4], item.transform[5]).map(Math.round), width: item.width }] : []));
      return { size: [Math.round(view.width), Math.round(view.height)], texts };
    }),
  );
}

// ---- Page size ----

test("everything moves along when turned pages get another size", async ({ page }) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  /** The first text, the link around it and the place it leads to, as seen on each page. */
  const look = async (bytes: Uint8Array) => {
    const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
    return Promise.all(
      Array.from({ length: doc.numPages }, async (_, i) => {
        const one = await doc.getPage(i + 1);
        const view = one.getViewport({ scale: 1 });
        const [item] = (await one.getTextContent()).items;
        const [{ rect, dest }] = await one.getAnnotations();
        const at = "transform" in item ? item.transform.slice(4) : [];
        const points = [at, rect.slice(0, 2), rect.slice(2), dest.slice(2, 4)].map(([x, y]) => view.convertToViewportPoint(x, y));
        return { size: [view.width, view.height], points };
      }),
    );
  };
  const doc = await PDFDocument.load((await turnedPages()).buffer);
  for (const one of doc.getPages()) {
    one.drawText("Here", { x: 150, y: 200, size: 10 });
    const link = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [145, 195, 180, 212], Border: [0, 0, 0], Dest: [one.ref, "XYZ", 150, 200, null] });
    one.node.addAnnot(doc.context.register(link));
  }
  const file = asFile("turned.pdf", await doc.save());

  await page.goto("/tools/change-pdf-page-size");
  await choose(page, file);
  await page.getByLabel("Pages to change").fill("2-4");
  await expect(page.getByAltText("Preview of page 2")).toBeVisible();
  await act(page, "Change size");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("turned-resized.pdf");
  const [before, after] = [await look(file.buffer), await look(bytes)];
  expect(after[0]).toEqual(before[0]);
  const scale = 595.276 / 300; // A4 on its side is wider than these pages, so white stays on the left and right
  for (const i of [1, 2, 3]) {
    expect(after[i].size.map(Math.round)).toEqual([842, 595]);
    const moved = before[i].points.map(([x, y]) => [x * scale + (841.89 - 400 * scale) / 2, y * scale]);
    expect(after[i].points.flat().map(Math.round)).toEqual(moved.flat().map(Math.round));
  }
});

test("your own page size can add margins without changing what's on the page", async ({ page }) => {
  await page.goto("/tools/change-pdf-page-size");
  await choose(page, await makePdf("small.pdf", { pages: 1, width: 300 }));
  await page.getByLabel("New size").selectOption("Your own size");
  const button = page.getByRole("button", { name: "Change size" });
  await expect(button).toBeDisabled();
  await page.getByLabel("Width (mm)").fill("5");
  await expect(page.getByText("Enter a number from 10 to 5080.")).toBeVisible();
  await page.getByLabel("Width (mm)").fill("২৫৪"); // ten inches
  await page.getByLabel("Height (mm)").fill("254");
  await page.getByLabel("What's on the page").selectOption("Keeps its size");
  await button.click();
  const [{ size, texts }] = await placed((await download(page, "Download PDF")).bytes);
  expect(size).toEqual([720, 720]);
  expect(texts[0].at).toEqual([20 + (720 - 300) / 2, 50 + (720 - 400) / 2]);
});

// ---- Grayscale ----

test("text, drawings and pictures become gray, and the text stays text", async ({ page }) => {
  await page.goto("/tools/grayscale-pdf");
  const doc = await PDFDocument.create();
  const colored = doc.addPage([300, 400]);
  colored.drawRectangle({ x: 20, y: 300, width: 80, height: 80, color: rgb(0.9, 0.1, 0.1) });
  colored.drawRectangle({ x: 110, y: 300, width: 80, height: 80, color: cmyk(1, 0.2, 0, 0) });
  colored.drawText("Red words", { x: 20, y: 250, color: rgb(1, 0, 0) });
  colored.drawImage(await doc.embedJpg(await makeImage(page, "image/jpeg")), { x: 20, y: 100, width: 160, height: 96 });
  colored.drawImage(await doc.embedPng(await makeImage(page, "image/png")), { x: 20, y: 20, width: 80, height: 48 });
  doc.addPage([300, 400]).drawText("Black words", { x: 20, y: 250 });
  await choose(page, asFile("colors.pdf", await doc.save()));
  await act(page, "Make it gray");
  await expect(page.getByRole("heading", { name: "Compare the pages" })).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("colors-gray.pdf");
  expect(await pageTexts(bytes)).toEqual([["Red words"], ["Black words"]]);

  await page.goto("/tools/pdf-to-png"); // shows the new file as a reader does
  await choose(page, asFile("gray.pdf", bytes));
  await page.getByLabel("Pages", { exact: true }).first().fill("1");
  await act(page, "Convert to PNG");
  const image = await download(page, "Download image");
  const { most, shades } = await page.evaluate(async (data) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], { type: "image/png" }));
    const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d")!;
    context.drawImage(picture, 0, 0);
    const { data: colors } = context.getImageData(0, 0, picture.width, picture.height);
    let most = 0;
    for (let i = 0; i < colors.length; i += 4) most = Math.max(most, Math.max(colors[i], colors[i + 1], colors[i + 2]) - Math.min(colors[i], colors[i + 1], colors[i + 2]));
    const at = (x: number, y: number) => context.getImageData((x * picture.width) / 300, ((400 - y) * picture.height) / 400, 1, 1).data[0];
    return { most, shades: [at(60, 340), at(40, 170), at(160, 170), at(40, 120), at(160, 120), at(30, 60), at(80, 60)] };
  }, Buffer.from(image.bytes).toString("base64"));
  expect(most).toBe(0); // no color anywhere
  // Red, then the red, green, blue and yellow of the JPG, then the red and green of the PNG: as light as the eye sees them.
  for (const [i, shade] of [89, 76, 150, 29, 226, 76, 150].entries()) expect(Math.abs(shades[i] - shade), `${i}: ${shades[i]}`).toBeLessThan(5);
});

test("a gray JPG keeps its shades", () => {
  const [width, height] = [37, 21]; // not whole blocks of 8
  const jpeg = Buffer.from(grayJpeg(Uint8Array.from({ length: width * height }, (_, i) => (i % width) * 6), width, height));
  expect([...jpeg.subarray(0, 2), ...jpeg.subarray(-2)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
  const frame = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
  expect([jpeg.readUInt16BE(frame + 5), jpeg.readUInt16BE(frame + 7), jpeg[frame + 9]]).toEqual([height, width, 1]); // one channel
  expect(stepsOf(jpeg)).toHaveLength(64);
});

// ---- Header and footer ----

test("a header and footer stand in their places on turned pages, with each page's own number", async ({ page }) => {
  await page.goto("/tools/pdf-header-footer");
  await choose(page, await turnedPages());
  await expect(page.getByRole("button", { name: "Add header and footer" })).toBeDisabled();
  await page.getByLabel("Header left").fill("Report");
  await page.getByLabel("Footer right", { exact: true }).fill("of {pages}");
  await page.getByLabel("Footer right", { exact: true }).press("Home");
  await act(page, "Page number"); // goes where the cursor is
  await expect(page.getByLabel("Footer right", { exact: true })).toHaveValue("{page}of {pages}");
  await page.getByLabel("Pages", { exact: true }).fill("2-4");
  await expect(page.getByAltText("Preview of page 2")).toBeVisible();
  await act(page, "Add header and footer");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("turned-with-header.pdf");
  const pages = await placed(bytes);
  expect(pages[0].texts).toEqual([]);
  for (const [i, { size, texts }] of pages.slice(1).entries()) {
    expect(size).toEqual([400, 300]);
    expect(texts.map(({ text }) => text)).toEqual(["Report", `${i + 2}of 4`]);
    const [[left, top], [right, bottom]] = texts.map(({ at }) => at);
    expect(left).toBe(28);
    expect(top).toBeGreaterThan(28);
    expect(top).toBeLessThan(44);
    expect(right + texts[1].width).toBeGreaterThan(370);
    expect(right + texts[1].width).toBeLessThan(373);
    expect(bottom).toBeGreaterThan(262);
    expect(bottom).toBeLessThan(272);
  }
});

test("long and Bangla footers stay on the page, and the rest of the file is kept", async ({ page }) => {
  await page.goto("/tools/pdf-header-footer");
  await choose(page, await makePdf("report.pdf", { pages: 2, width: 300, form: true, bookmarks: true }));
  await page.getByLabel("Footer left").fill("This footer is far too long for a third of such a narrow page");
  await page.getByLabel("Footer center").fill("পৃষ্ঠা {page} / {pages}");
  await page.getByLabel("Footer right", { exact: true }).fill("{file}");
  await page.getByLabel("Numbers and dates").selectOption("bn-BD");
  await expect(page.getByAltText("Preview of page 1")).toBeVisible();
  await act(page, "Add header and footer");
  const { bytes } = await download(page, "Download PDF");
  const [, { texts }] = await placed(bytes);
  const said = texts.map(({ text }) => text).join(" ").replace(/\s+/g, " ");
  expect(said).toContain("This footer is far too long");
  expect(said).toContain("২ / ২");
  expect(said).toContain("report");
  for (const { at: [x, y], width } of texts.slice(1)) {
    expect(x).toBeGreaterThanOrEqual(28);
    expect(x + width).toBeLessThan(273);
    expect(y).toBeLessThan(372);
  }
  const doc = await PDFDocument.load(bytes);
  expect(doc.getForm().getFields()).toHaveLength(1);
  expect(doc.catalog.has(name("Outlines"))).toBe(true);
});

// ---- Stamp ----

test("a stamp goes where the visitor points, on turned pages too", async ({ page }) => {
  await page.goto("/tools/stamp-pdf");
  await choose(page, await turnedPages());
  const preview = page.getByAltText("Preview of page 1");
  await expect(preview).toBeVisible();
  await page.getByLabel("Direction").selectOption("0");
  await page.getByLabel("Stamp", { exact: true }).selectOption("CONFIDENTIAL");
  await expect(page.getByLabel("Color")).toHaveValue("#b42318");
  await page.getByLabel("Pages", { exact: true }).fill("1-4");
  const { width, height } = (await preview.boundingBox())!;
  await preview.click({ position: { x: width * 0.5, y: height * 0.75 } });
  await expect(page.getByLabel("Position")).toHaveValue("");
  await expect(preview).toBeVisible();
  await act(page, "Add stamp");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("turned-stamped.pdf");
  for (const { texts } of await placed(bytes)) {
    expect(texts.map(({ text }) => text)).toEqual(["CONFIDENTIAL"]);
    const [{ at: [x, y], width }] = texts;
    expect(Math.abs(x + width / 2 - 200)).toBeLessThan(3);
    expect(Math.abs(y - 225 - 8)).toBeLessThan(5); // the bottom of its letters
  }
});

test("a stamp with your own words shrinks to fit a small page", async ({ page }) => {
  await page.goto("/tools/stamp-pdf");
  await choose(page, await makePdf("small.pdf", { pages: 1, width: 200 }));
  await page.getByLabel("Stamp", { exact: true }).selectOption("");
  await expect(page.getByRole("button", { name: "Add stamp" })).toBeDisabled();
  await page.getByLabel("Your words").fill("Received at the front desk today");
  await page.getByLabel("Second line").fill("রহিম, ২৬ ডিসেম্বর");
  await page.getByLabel("Size").selectOption("40");
  await expect(page.getByAltText("Preview of page 1")).toBeVisible();
  await act(page, "Add stamp");
  const [{ texts }] = await placed((await download(page, "Download PDF")).bytes);
  const [, stamp] = texts;
  expect(stamp.text).toBe("Received at the front desk today");
  expect(stamp.at[0]).toBeGreaterThan(28);
  expect(stamp.width).toBeLessThan(144);
  expect(texts.length).toBeGreaterThan(2);
});

// ---- Crop ----

test("cropping cuts the same sides of turned pages, as they're seen", async ({ page }) => {
  await page.goto("/tools/crop-pdf");
  await choose(page, await turnedPages());
  await expect(page.getByRole("button", { name: "Crop PDF" })).toBeDisabled();
  await page.getByLabel("Top (mm)").fill("২৫.৪"); // an inch
  await page.getByLabel("Left (mm)").fill("12.7");
  await page.getByLabel("Pages to crop").fill("2-4");
  await expect(page.getByText("Page 2 becomes 128 × 80 mm. It was 141 × 106 mm.")).toBeVisible();
  await page.getByLabel("Bottom (mm)").fill("90");
  await expect(page.getByText("That's too much for page 2, which is 141 × 106 mm.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Crop PDF" })).toBeDisabled();
  await page.getByLabel("Bottom (mm)").fill("0");
  await act(page, "Crop PDF");
  await expect(page.getByText("What you cut off is hidden, not deleted.")).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("turned-cropped.pdf");
  const doc = await PDFDocument.load(bytes);
  const boxes = doc.getPages().map((one) => Object.values(one.getCropBox()).map(Math.round));
  // x, y, width, height. The page's own top and left are elsewhere once it's turned.
  expect(boxes).toEqual([[70, 90, 400, 300], [142, 126, 228, 364], [70, 162, 364, 228], [70, 90, 228, 364]]);
});

test("dragging the frame and trimming empty margins fill in the margins", async ({ page }) => {
  await page.goto("/tools/crop-pdf");
  const doc = await PDFDocument.create();
  doc.addPage([400, 600]).drawRectangle({ x: 100, y: 200, width: 100, height: 300 });
  doc.addPage([400, 600]).drawRectangle({ x: 150, y: 300, width: 200, height: 100 });
  await choose(page, asFile("boxes.pdf", await doc.save()));
  const frame = page.getByRole("img", { name: "Page 1, with a frame around what stays" });
  await frame.scrollIntoViewIfNeeded();
  const value = async (side: string) => Number(await page.getByLabel(`${side} (mm)`).inputValue());

  await act(page, "Trim empty margins");
  await expect(page.getByLabel("Top (mm)")).not.toHaveValue("0");
  // 100, 50, 200 and 100 points, less 3 mm of air.
  for (const [side, points] of [["Top", 100], ["Right", 50], ["Bottom", 200], ["Left", 100]] as const) expect(Math.abs((await value(side)) - (points / 72) * 25.4 + 3)).toBeLessThan(0.6);
  await act(page, "Reset");
  await expect(page.getByLabel("Top (mm)")).toHaveValue("0");

  const pull = async (from: [number, number], to: [number, number]) => {
    await frame.evaluate((one) => one.scrollIntoView({ block: "center" }));
    const { x, y, width, height } = (await frame.boundingBox())!;
    await page.mouse.move(x + width * from[0], y + height * from[1]);
    await page.mouse.down();
    await page.mouse.move(x + width * to[0], y + height * to[1], { steps: 5 });
    await page.mouse.up();
  };
  await pull([0, 0], [0.25, 0.1]);
  expect(await value("Left")).toBeCloseTo(35.3, 0);
  expect(await value("Top")).toBeCloseTo(21.2, 0);
  await pull([0.6, 0.5], [0.5, 0.9]); // the whole frame, no further than the page
  expect(await value("Left")).toBeCloseTo(21.2, 0);
  expect(await value("Right")).toBeCloseTo(14.1, 0);
  expect(await value("Top")).toBeCloseTo(21.2, 0); // the bottom was already at the edge
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("img", { name: "Page 2, with a frame around what stays" })).toBeVisible();
});

test("margins stay on the page, and are found on paper that isn't white", () => {
  expect(pulled([10, 10, 10, 10], "nw", -50, 500, [100, 100])).toEqual([70, 10, 10, 0]);
  expect(pulled([10, 20, 30, 40], "move", 500, -500, [200, 200])).toEqual([0, 0, 40, 60]);
  const picture = (ink: (x: number, y: number) => boolean) => ({ width: 100, height: 50, data: new Uint8ClampedArray(Array.from({ length: 5000 }, (_, i) => (ink(i % 100, Math.floor(i / 100)) ? [20, 20, 20, 255] : [225, 220, 205, 255])).flat()) });
  const found = emptyMargins(picture((x, y) => (x >= 20 && x < 70 && y >= 10 && y < 40) || (x === 2 && y === 2)))!; // and a speck of dust
  expect(found.map((part) => Math.round(part * 100))).toEqual([20, 30, 20, 20]);
  expect(emptyMargins(picture(() => false))).toBeUndefined();
});

// ---- Attachments ----

test("files go in, can be seen and saved, and come out completely", async ({ page }) => {
  const first = await makePdf("report.pdf", { pages: 2, width: 300, form: true, bookmarks: true });
  const files = [
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("the first notes") },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("the second notes") },
    { name: "হিসাব.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2") },
    { name: "Empty", mimeType: "", buffer: Buffer.alloc(0) },
  ];
  await page.goto("/tools/attach-files-to-pdf");
  await choose(page, first);
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();
  await choose(page, files);
  await expect(page.getByText("4 files will be attached.")).toBeVisible();
  await act(page, "Save PDF");
  await expect(page.getByText("4 attached files")).toBeVisible();
  const { name: saved, bytes } = await download(page, "Download PDF");
  expect(saved).toBe("report-with-attachments.pdf");
  const doc = await PDFDocument.load(bytes);
  expect(doc.getForm().getFields()).toHaveLength(1);
  const names = doc.catalog.lookup(name("Names"), PDFDict).lookup(name("EmbeddedFiles"), PDFDict).lookup(name("Names"), PDFArray);
  const keys = [0, 2, 4, 6].map((i) => (names.lookup(i) as PDFHexString).decodeText());
  expect(keys).toEqual(["Empty", "notes (2).txt", "notes.txt", "হিসাব.csv"]); // in the order readers need

  await page.goto("/tools/pdf-attachment-viewer");
  await choose(page, asFile("report.pdf", bytes));
  await expect(page.getByRole("list", { name: "Attached files" }).getByRole("listitem")).toHaveCount(4);
  const saving = async (button: string) => {
    const [file] = await Promise.all([page.waitForEvent("download"), act(page, button)]);
    return { name: file.suggestedFilename(), bytes: await import("node:fs/promises").then(async ({ readFile }) => readFile(await file.path())) };
  };
  const one = await saving("Save হিসাব.csv");
  expect([one.name, String(one.bytes)]).toEqual(["হিসাব.csv", "a,b\n1,2"]);
  const all = await saving("Save all 4 files (ZIP)");
  expect(all.name).toBe("report-attachments.zip");
  expect(Object.entries(unzipSync(all.bytes)).map(([key, value]) => [key, Buffer.from(value).toString()]).sort()).toEqual([["Empty", ""], ["notes (2).txt", "the second notes"], ["notes.txt", "the first notes"], ["হিসাব.csv", "a,b\n1,2"]]);

  await page.goto("/tools/remove-pdf-attachments");
  await choose(page, asFile("report.pdf", bytes));
  await act(page, "Keep notes.txt");
  await expect(page.getByText("3 files will be removed.")).toBeVisible();
  await act(page, "Remove files");
  const left = await PDFDocument.load((await download(page, "Download PDF")).bytes);
  expect(contains(left, "the first notes")).toBe(true);
  expect(contains(left, "the second notes")).toBe(false);
  expect(contains(left, "a,b")).toBe(false);
  expect(left.getForm().getFields()).toHaveLength(1);
});

test("a file pinned to a page is found, and goes with its pin", async ({ page }) => {
  const doc = await PDFDocument.create();
  const [, second] = [doc.addPage([300, 300]), doc.addPage([300, 300])];
  const { context } = doc;
  const contents = context.register(context.stream("pinned secret", { Type: "EmbeddedFile" }));
  const spec = context.register(context.obj({ Type: "Filespec", F: PDFString.of("C:\\\\Users\\\\me\\\\..\\\\plan.txt"), Desc: PDFString.of("The plan"), EF: { F: contents } }));
  const pin = context.register(context.obj({ Type: "Annot", Subtype: "FileAttachment", Rect: [10, 10, 30, 30], FS: spec }));
  const popup = context.register(context.obj({ Type: "Annot", Subtype: "Popup", Rect: [10, 10, 90, 90], Parent: pin }));
  const note = context.register(context.obj({ Type: "Annot", Subtype: "Text", Rect: [50, 50, 70, 70], Contents: PDFString.of("stays") }));
  second.node.set(name("Annots"), context.obj([pin, popup, note]));
  second.node.set(name("AF"), context.obj([spec]));
  const file = asFile("pinned.pdf", await doc.save());

  await page.goto("/tools/remove-pdf-attachments");
  await choose(page, file);
  await expect(page.getByRole("listitem").filter({ hasText: "plan.txt" })).toHaveText("plan.txtWill be removed");
  await act(page, "Remove files");
  await expect(page.getByText("No attached files")).toBeVisible();
  const left = await PDFDocument.load((await download(page, "Download PDF")).bytes);
  expect(contains(left, "pinned secret")).toBe(false);
  expect(contains(left, "plan.txt")).toBe(false);
  expect(left.getPage(1).node.Annots()!.size()).toBe(1);

  // A locked file can be read with its password, but isn't changed.
  const locked = await PDFDocument.load(file.buffer);
  locked.encrypt({ userPassword: "open", ownerPassword: "open" });
  await page.goto("/tools/pdf-attachment-viewer");
  await choose(page, asFile("locked.pdf", await locked.save()));
  await page.getByLabel("Password").fill("open");
  await page.getByLabel("Password").press("Enter");
  await expect(page.getByText("pinned to page 2 · The plan")).toBeVisible();
  const [saved] = await Promise.all([page.waitForEvent("download"), act(page, "Save plan.txt")]);
  expect(saved.suggestedFilename()).toBe("plan.txt");

  await act(page, "Change file");
  await choose(page, await makePdf("plain.pdf", { pages: 1, width: 300 }));
  await expect(page.getByText("No files are attached to this PDF.")).toBeVisible();
});

// ---- Links and bookmarks ----

/** Three pages with links to an address, to a page by name, and to a file, and with bookmarks on two levels. */
async function linked() {
  const doc = await PDFDocument.create();
  const pages = [1, 2, 3].map((i) => {
    const page = doc.addPage([400, 300]);
    page.drawText(`Chapter ${i}`, { x: 40, y: 250, size: 20 });
    page.drawText("Some smaller words", { x: 40, y: 200, size: 10 });
    return page;
  });
  const { context, catalog } = doc;
  const link = (Rect: number[], more: object) => context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect, ...more } as Parameters<typeof context.obj>[0]));
  pages[0].node.set(name("Annots"), context.obj([
    link([40, 240, 140, 270], { A: { S: "URI", URI: PDFString.of("https://old.example/first") }, Contents: PDFString.of("kept words") }),
    link([200, 240, 300, 270], { Dest: PDFString.of("third") }),
    link([40, 40, 140, 60], { A: { S: "Launch", F: PDFString.of("other.exe") } }),
  ]));
  catalog.set(name("Names"), context.obj({ Dests: { Names: [PDFString.of("third"), [pages[2].ref, "Fit"]] } }));
  const [root, one, two] = [context.nextRef(), context.nextRef(), context.nextRef()];
  context.assign(root, context.obj({ Type: "Outlines", First: one, Last: one, Count: -1 }));
  context.assign(one, context.obj({ Title: PDFString.of("First"), Parent: root, Dest: [pages[0].ref, "Fit"], First: two, Last: two, Count: -1, C: [1, 0, 0] }));
  context.assign(two, context.obj({ Title: PDFString.of("Third"), Parent: one, Dest: PDFString.of("third") }));
  catalog.set(name("Outlines"), root);
  return asFile("linked.pdf", await doc.save());
}
const open = async (page: Page, file: Parameters<typeof choose>[1]) => {
  await page.goto("/tools/pdf-links-and-bookmarks");
  await choose(page, file);
  await expect(page.getByRole("application")).toBeVisible();
};
const linksOf = (doc: PDFDocument, index: number) => (doc.getPage(index).node.Annots()?.asArray() ?? []).map((entry) => doc.context.lookup(entry, PDFDict));
const addressIn = (link: PDFDict) => (link.lookup(name("A"), PDFDict).lookup(name("URI")) as PDFString).decodeText();
/** Bookmarks the way PDF.js reads them, with the place of the page each leads to. */
async function outline(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  type Node = NonNullable<Awaited<ReturnType<typeof doc.getOutline>>>[number];
  const read = async ({ title, dest, items }: Node): Promise<unknown[]> => {
    const target = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    return [title, target ? await doc.getPageIndex(target[0]) : undefined, ...(await Promise.all(items.map(read)))];
  };
  return Promise.all(((await doc.getOutline()) ?? []).map(read));
}

test("links can be added, changed and deleted, and the others stay as they were", async ({ page }) => {
  await open(page, await linked());
  await wholePage(page);
  // A new one, over the words in the middle.
  await pick(page, "Add link");
  await on(page, [[0.1, 0.4], [0.5, 0.5]]);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Address").fill("javascript:alert(1)");
  await dialog.getByRole("button", { name: "Save link" }).click();
  await expect(dialog.getByText("This isn't a web or email address.")).toBeVisible();
  await dialog.getByLabel("Address").fill("example.com/ঢাকা (1)");
  await dialog.getByRole("button", { name: "Save link" }).click();
  await expect(page.getByText("Link to https://example.com/ঢাকা (1)")).toBeVisible();
  // Closing the question leaves nothing behind.
  await pick(page, "Add link");
  await on(page, [[0.6, 0.6], [0.9, 0.7]]);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(sheet(page).getByRole("button", { name: /^Link/ })).toHaveCount(4);

  await pick(page, "Select");
  await on(page, [[0.2, 0.15]]);
  await expect(page.getByText("Link to https://old.example/first")).toBeVisible();
  await act(page, "Change");
  await dialog.getByLabel("Opens").selectOption("page");
  await dialog.getByLabel("Page").fill("4");
  await dialog.getByRole("button", { name: "Save link" }).click();
  await expect(dialog.getByText("Enter a page from 1 to 3.")).toBeVisible();
  await dialog.getByLabel("Page").fill("2");
  await dialog.getByRole("button", { name: "Save link" }).click();
  await on(page, [[0.2, 0.83]]);
  await expect(page.getByText("Link that does something else")).toBeVisible();
  await act(page, "Delete");
  await act(page, "Save PDF");
  const { name: saved, bytes } = await download(page, "Download PDF");
  expect(saved).toBe("linked-linked.pdf");

  const doc = await PDFDocument.load(bytes);
  const [changed, same, added, ...rest] = linksOf(doc, 0);
  expect(rest).toEqual([]);
  expect(changed.lookup(name("Dest"), PDFArray).get(0)).toBe(doc.getPage(1).ref);
  expect(changed.has(name("A"))).toBe(false);
  expect((changed.lookup(name("Contents")) as PDFString).decodeText()).toBe("kept words");
  expect((same.lookup(name("Dest")) as PDFString).decodeText()).toBe("third");
  expect(addressIn(added)).toBe("https://example.com/%E0%A6%A2%E0%A6%BE%E0%A6%95%E0%A6%BE%20(1)");
  const [left, bottom, right, top] = added.lookup(name("Rect"), PDFArray).asArray().map((side) => (side as PDFNumber).asNumber());
  for (const [is, should] of [[left, 40], [bottom, 150], [right, 200], [top, 180]]) expect(Math.abs(is - should)).toBeLessThan(2);
  expect(contains(doc, "other.exe")).toBe(false);
  expect(contains(doc, "old.example")).toBe(false);
  expect(await outline(bytes)).toEqual([["First", 0, ["Third", 2]]]);
});

test("a link on a turned page covers what was marked", async ({ page }) => {
  await open(page, await turnedPages());
  await wholePage(page);
  await page.getByRole("textbox", { name: "Page" }).fill("2");
  await page.getByRole("textbox", { name: "Page" }).press("Enter");
  await pick(page, "Add link");
  await on(page, [[0.1, 0.1], [0.3, 0.2]], 2);
  await page.getByLabel("Address").fill("someone@example.com");
  await page.keyboard.press("Enter");
  await act(page, "Save PDF");
  const { bytes } = await download(page, "Download PDF");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const second = await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(2);
  const [link] = await second.getAnnotations();
  expect(link.url).toBe("mailto:someone@example.com");
  const view = second.getViewport({ scale: 1 });
  const [[a, b], [c, d]] = [link.rect.slice(0, 2), link.rect.slice(2)].map(([x, y]) => view.convertToViewportPoint(x, y));
  for (const [is, should] of [[Math.min(a, c), 40], [Math.min(b, d), 30], [Math.max(a, c), 120], [Math.max(b, d), 60]]) expect(Math.abs(is - should)).toBeLessThan(2);
});

test("bookmarks can be added, renamed, moved and undone", async ({ page }) => {
  await open(page, await linked());
  const list = page.getByRole("navigation", { name: "Bookmarks" });
  const show = async () => (await list.isVisible()) || (await act(page, "Bookmarks"));
  await page.getByRole("textbox", { name: "Page" }).fill("2");
  await page.getByRole("textbox", { name: "Page" }).press("Enter");
  await pick(page, "Add bookmark");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Name")).toHaveValue("Chapter 2"); // the largest words on the page
  await dialog.getByLabel("Name").fill("দ্বিতীয় অধ্যায়");
  await dialog.getByRole("button", { name: "Save bookmark" }).click();
  await show();
  await expect(list.getByRole("listitem")).toHaveText(["Firstp. 1", "Level 2: দ্বিতীয় অধ্যায়p. 2", "Level 2: Thirdp. 3"]);
  await act(page, "Move out a level");
  await expect(list.getByRole("listitem")).toHaveText(["Firstp. 1", "দ্বিতীয় অধ্যায়p. 2", "Level 2: Thirdp. 3"]);
  await act(page, "Move up");
  await expect(list.getByRole("listitem")).toHaveText(["দ্বিতীয় অধ্যায়p. 2", "Level 2: Thirdp. 3", "Firstp. 1"]);
  await act(page, "Undo");
  await act(page, "Undo");
  await list.getByRole("button", { name: /Third/ }).click();
  await act(page, "Rename or change the page");
  await dialog.getByLabel("Name").fill("");
  await dialog.getByRole("button", { name: "Save bookmark" }).click();
  await expect(dialog.getByText("Enter a name.")).toBeVisible();
  await dialog.getByLabel("Name").fill("The end");
  await dialog.getByRole("button", { name: "Save bookmark" }).click();
  await act(page, "Save PDF");
  const { bytes } = await download(page, "Download PDF");
  expect(await outline(bytes)).toEqual([["First", 0, ["দ্বিতীয় অধ্যায়", 1], ["The end", 2]]]);
  const doc = await PDFDocument.load(bytes);
  const root = doc.catalog.lookup(name("Outlines"), PDFDict);
  const first = root.lookup(name("First"), PDFDict);
  expect([root, first].map((one) => (one.lookup(name("Count")) as PDFNumber).asNumber())).toEqual([1, -2]); // still closed
  expect(first.has(name("C"))).toBe(true); // and still red
  expect(linksOf(doc, 0)).toHaveLength(3);
});

test("bookmarks keep what belongs to them", () => {
  const list = (text: string) => text.split(" ").map((one, id): Bookmark => ({ id, title: one.replace(/-/g, ""), level: one.lastIndexOf("-") + 1, page: id }));
  const show = (all?: Bookmark[]) => all?.map(({ title, level }) => "-".repeat(level) + title).join(" ");
  const all = list("a -b --c -d e");
  expect(show(move(all, 1, 1))).toBe("a -d -b --c e");
  expect(show(move(all, 4, -1))).toBe("e a -b --c -d");
  expect(move(all, 0, -1)).toBeUndefined();
  expect(move(all, 2, 1)).toBeUndefined();
  expect(show(shift(all, 3, 1))).toBe("a -b --c --d e");
  expect(show(shift(all, 1, -1))).toBe("a b -c -d e");
  expect(shift(all, 1, 1)).toBeUndefined();
  expect(show(without(all, 0))).toBe("b -c d e");
  expect(show(insert(all, { id: 9, title: "new", page: 0 }))).toBe("a -new -b --c -d e");
  expect(show(insert([], { id: 9, title: "new", page: 5 }))).toBe("new");
});

test("only addresses that open a site, an email or a call are accepted", () => {
  for (const [typed, url] of [
    ["example.com", "https://example.com/"], [" http://example.com/a?b=1 ", "http://example.com/a?b=1"], ["example.com:8080/x", "https://example.com:8080/x"],
    ["a.b@example.com", "mailto:a.b@example.com"], ["tel:+8801700000000", "tel:+8801700000000"], ["https://বাংলা.com/", "https://xn--54b7fta0cc.com/"],
    ["javascript:alert(1)", undefined], ["file:///etc/passwd", undefined], ["data:text/html,hi", undefined], ["hello", undefined], ["hello world.com", undefined], ["", undefined],
  ] as const) expect([typed, addressOf(typed)]).toEqual([typed, url]);
  expect(readable("https://example.com/%E0%A6%95")).toBe("https://example.com/ক");
  expect(readable("https://example.com/%2520")).toBe("https://example.com/%2520");
});
