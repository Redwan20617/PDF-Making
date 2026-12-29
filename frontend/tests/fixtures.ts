import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import { PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** Every test fails if the page contacts another server, or sends anything to its own without `test.use({ uploads: true })`. */
export const test = base.extend<{ uploads: boolean }>({
  uploads: [false, { option: true }],
  page: async ({ page, uploads, baseURL }, use) => {
    const sent: string[] = [];
    page.on("request", (request) => {
      const local = /^(blob|data):/.test(request.url()) || new URL(request.url()).origin === baseURL;
      if (local && uploads && new URL(request.url()).pathname.startsWith("/api/v1/jobs/")) return;
      if (!local || request.postDataBuffer() || !["GET", "HEAD"].includes(request.method())) sent.push(`${request.method()} ${request.url()}`);
    });
    await use(page);
    expect(sent).toEqual([]);
  },
});
export { expect };

export const choose = (page: Page, files: Parameters<Locator["setInputFiles"]>[0]) => page.locator("main input[type=file]").first().setInputFiles(files);

export const act = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

/** Resolves when our server confirms that it deleted a file. */
export const deleted = (page: Page) => page.waitForResponse((answer) => answer.request().method() === "DELETE" && answer.status() === 204);

/** Clicks a download link and returns the saved file. */
export async function download(page: Page, link: string | RegExp) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: link }).click()]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

/** For 50 ms after a drop, clicks are ignored so that letting go doesn't press anything. A person never clicks that fast, but a test can. */
export const settle = (page: Page) => page.waitForTimeout(100);

/** Drags with real mouse moves. Drag and drop ignores jumps. */
export async function drag(page: Page, from: Locator, to: Locator) {
  const middle = async (item: Locator) => {
    const { x, y, width, height } = (await item.boundingBox())!;
    return [x + width / 2, y + height / 2] as const;
  };
  await page.mouse.move(...(await middle(from)));
  await page.mouse.down();
  await page.mouse.move(...(await middle(to)), { steps: 12 });
  await page.mouse.up();
  await settle(page);
}

type Options = { pages: number; width: number; vary?: boolean; form?: boolean; bookmarks?: boolean; password?: string };

/** Builds a real PDF. A distinct page width marks which file each page came from. `vary` makes each page 1 wider than the last. */
export async function makePdf(name: string, { pages, width, vary, form, bookmarks, password }: Options) {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pages; i++) doc.addPage([vary ? width + i - 1 : width, 400]).drawText(`${name} page ${i}`, { x: 20, y: 350, size: 14 });
  if (form) doc.getForm().createTextField("name").addToPage(doc.getPage(0), { x: 20, y: 200, width: 100, height: 20 });
  if (bookmarks) doc.catalog.set(PDFName.of("Outlines"), doc.context.register(doc.context.obj({ Type: "Outlines", Count: 0 })));
  if (password) doc.encrypt({ userPassword: password, ownerPassword: password });
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

export async function pageWidths(bytes: Uint8Array) {
  return (await PDFDocument.load(bytes)).getPages().map((page) => page.getWidth());
}

/** The words on each page, in the order they were written. */
export async function pageTexts(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const texts: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    texts.push(items.flatMap((item) => ("str" in item && item.str.trim() ? [item.str] : [])));
  }
  return texts;
}

/** The bookmarks: each has its title, its page counted from 0, and the ones below it. */
export async function outline(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  type Node = NonNullable<Awaited<ReturnType<typeof doc.getOutline>>>[number];
  const read = async ({ title, dest, items }: Node): Promise<unknown[]> => {
    const target = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    return [title, target ? await doc.getPageIndex(target[0]) : undefined, ...(await Promise.all(items.map(read)))];
  };
  return Promise.all(((await doc.getOutline()) ?? []).map(read));
}

/** Looks for a text in every object of the file, reachable or not. */
export function contains(doc: PDFDocument, secret: string) {
  const hex = Buffer.from(secret).toString("hex").toUpperCase();
  const wide = Buffer.from(secret, "utf16le").swap16().toString("hex").toUpperCase(); // how titles and answers are often stored
  return doc.context.enumerateIndirectObjects().some(([, object]) => {
    let text = object.toString();
    if (object instanceof PDFRawStream) {
      const bytes = Buffer.from(object.contents);
      try {
        text += inflateSync(bytes).toString("latin1");
      } catch {
        text += bytes.toString("latin1");
      }
    }
    return text.includes(secret) || text.toUpperCase().includes(hex) || text.toUpperCase().includes(wide);
  });
}

/** Four colored corners, so every way of turning the picture looks different. Returns the colors a browser shows, corner by corner. */
export const corners = (page: Page, image: Uint8Array, type: string) =>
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

export const makeImage = async (page: Page, type: string) =>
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
export function withOrientation(jpeg: Buffer, orientation: number) {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from("Exif\0\0"), tiff]);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, body.length + 2]), body, jpeg.subarray(2)]);
}

// ---- The window with the pages, shared by the editor and the form tools ----

export const pick = (page: Page, tool: string) => page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: tool, exact: true }).click();
export const sheet = (page: Page, place = 1) => page.getByRole("group", { name: `Page ${place}`, exact: true });
/** Clicks a point of a page, or drags through several. They're given as parts of its width and height. */
export async function on(page: Page, points: [number, number][], place = 1) {
  const box = (await sheet(page, place).boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(points[0]));
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...at(point), { steps: 6 });
  await page.mouse.up();
}

/** Pages are only drawn when they're on the screen, or nearly. */
export const show = (page: Page, place: number) => page.locator("[data-sheet]").nth(place - 1).evaluate((element) => element.scrollIntoView({ block: "center" }));
/** Shows all of the page, at a size that depends only on its shape. */
export async function wholePage(page: Page, place = 1) {
  if (place > 1) await show(page, place);
  await page.getByRole("button", { name: /Fit to width$/ }).click();
  const seen = (await page.locator("[data-scroller]").boundingBox())!;
  for (let i = 0; i < 6 && (await sheet(page, place).boundingBox())!.height > seen.height - 90; i++) await act(page, "Zoom out");
  if (place > 1) await show(page, place);
}

/** A photo of printed lines, and of a table under them, as a JPG. */
export async function photo(page: Page, name: string, lines: string[], rows: string[][] = []) {
  const font = await readFile("node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff2", "base64");
  const picture = await page.evaluate(
    async ({ font, lines, rows }) => {
      document.fonts.add(await new FontFace("Printed", `url(data:font/woff2;base64,${font})`).load());
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [1240, 1754];
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#eee";
      context.fillRect(0, 0, 1240, 1754);
      context.fillStyle = "#222";
      context.font = "44px Printed, sans-serif";
      lines.forEach((line, i) => context.fillText(line, 120, 200 + i * 80));
      rows.forEach((row, r) =>
        row.forEach((text, c) => {
          context.strokeRect(120 + c * 330, 600 + r * 80, 330, 80);
          context.fillText(text, 140 + c * 330, 655 + r * 80);
        }),
      );
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    },
    { font, lines, rows },
  );
  return { name, mimeType: "image/jpeg", buffer: Buffer.from(picture, "base64") };
}
