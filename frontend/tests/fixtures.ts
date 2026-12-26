import { readFile } from "node:fs/promises";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** Every test fails if the page contacts another server or sends anything to its own. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const sent: string[] = [];
    page.on("request", (request) => {
      const local = /^(blob|data):/.test(request.url()) || new URL(request.url()).host === "localhost:3100";
      if (!local || request.postDataBuffer() || !["GET", "HEAD"].includes(request.method())) sent.push(`${request.method()} ${request.url()}`);
    });
    await use(page);
    expect(sent).toEqual([]);
  },
});
export { expect };

export const choose = (page: Page, files: Parameters<Locator["setInputFiles"]>[0]) => page.locator("main input[type=file]").first().setInputFiles(files);

/** Clicks a download link and returns the saved file. */
export async function download(page: Page, link: string | RegExp) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: link }).click()]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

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
