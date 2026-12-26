import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { mergePdfs } from "@/lib/pdf/merge";
import { makePdf, pageWidths } from "./fixtures";

const choose = (page: Page, files: Parameters<ReturnType<Page["locator"]>["setInputFiles"]>[0]) => page.locator("main input[type=file]").first().setInputFiles(files);

async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download PDF" }).click()]);
  return { name: file.suggestedFilename(), widths: await pageWidths(await readFile(await file.path())) };
}

test("merges files in the chosen order without sending them anywhere", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  const sent: string[] = [];
  page.on("request", (request) => {
    const local = /^(blob|data):/.test(request.url()) || new URL(request.url()).host === "localhost:3100";
    if (!local || request.postDataBuffer() || !["GET", "HEAD"].includes(request.method())) sent.push(`${request.method()} ${request.url()}`);
  });

  await choose(page, [await makePdf("a.pdf", { pages: 2, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 }), await makePdf("c.pdf", { pages: 1, width: 230 })]);
  await expect(page.getByText("3 files · 4 pages")).toBeVisible();
  await page.getByRole("button", { name: "Move c.pdf up" }).click();
  await page.getByRole("button", { name: "Move c.pdf up" }).click();
  await page.getByRole("button", { name: "Remove b.pdf" }).click();
  await page.getByLabel("Name of the new file").fill("Report 2026");
  await page.getByRole("button", { name: "Merge 2 files" }).click();

  await expect(page.getByText("Your merged PDF is ready")).toBeVisible();
  await expect(page.getByAltText("First page of the merged PDF")).toBeVisible();
  expect(await download(page)).toEqual({ name: "Report 2026.pdf", widths: [230, 210, 210] });
  expect(sent).toEqual([]);
});

test("files can be dragged into a new order", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones use the arrow buttons");
  await page.goto("/tools/merge-pdf");
  await choose(page, [await makePdf("a.pdf", { pages: 1, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 }), await makePdf("c.pdf", { pages: 1, width: 230 })]);
  const rows = page.locator("main ol li").filter({ has: page.getByRole("button", { name: /^Remove/ }) });
  await rows.nth(0).dragTo(rows.nth(2));
  await expect(rows.nth(2)).toContainText("a.pdf");
  await page.getByRole("button", { name: "Merge 3 files" }).click();
  expect((await download(page)).widths).toEqual([220, 230, 210]);
});

test("explains files that can't be merged and blocks the merge until they're removed", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  const good = await makePdf("good.pdf", { pages: 1, width: 210 });
  await choose(page, [
    good,
    { ...good, name: "good2.pdf" },
    await makePdf("locked.pdf", { pages: 1, width: 220, password: "secret" }),
    { name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nnothing useful") },
    { name: "renamed.pdf", mimeType: "application/pdf", buffer: Buffer.from("plain text") },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
  ]);
  await expect(page.getByText("1 file skipped. Only PDFs can be merged.")).toBeVisible();
  await expect(page.getByText("This PDF is password-protected.")).toBeVisible();
  await expect(page.getByText("This PDF is damaged and can't be read.")).toBeVisible();
  await expect(page.getByText("This isn't a PDF file.")).toBeVisible();

  const merge = page.getByRole("button", { name: /^Merge \d files/ });
  await expect(merge).toBeDisabled();
  for (const name of ["locked.pdf", "broken.pdf", "renamed.pdf"]) await page.getByRole("button", { name: `Remove ${name}` }).click();
  await expect(merge).toBeEnabled();
});

test("warns before losing bookmarks and form fields", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  await choose(page, [await makePdf("form.pdf", { pages: 1, width: 210, form: true }), await makePdf("book.pdf", { pages: 1, width: 220, bookmarks: true })]);
  await expect(page.getByText("Some of these files have bookmarks and fillable form fields.")).toBeVisible();
});

test("enforces the file limit", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  const file = await makePdf("x.pdf", { pages: 1, width: 210 });
  await choose(page, Array.from({ length: 52 }, (_, i) => ({ ...file, name: `x${i}.pdf` })));
  await expect(page.getByText("2 files not added.")).toBeVisible();
  await expect(page.getByText("50 files · 50 pages")).toBeVisible();
});

test("files chosen on the homepage open in the merge tool", async ({ page }) => {
  await page.goto("/");
  await choose(page, [await makePdf("a.pdf", { pages: 1, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 })]);
  await expect(page).toHaveURL(/\/tools\/merge-pdf$/);
  await expect(page.getByText("2 files · 2 pages")).toBeVisible();
});

test("mergePdfs reports real steps and stops when cancelled", async () => {
  const { buffer } = await makePdf("a.pdf", { pages: 1, width: 210 });
  const files = [1, 2, 3].map((n) => new File([buffer], `${n}.pdf`));
  const steps: number[] = [];
  await mergePdfs(files, { onProgress: ({ step }) => steps.push(step) });
  expect(steps).toEqual([0, 1, 2, 3]);

  const controller = new AbortController();
  const seen: number[] = [];
  const run = mergePdfs(files, {
    signal: controller.signal,
    onProgress: ({ step }) => {
      seen.push(step);
      controller.abort();
    },
  });
  await expect(run).rejects.toThrow(/abort/i);
  expect(seen).toEqual([0]);
});
