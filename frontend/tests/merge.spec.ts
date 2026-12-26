import { mergePdfs } from "@/lib/pdf/merge";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { act, choose, contains, download, drag, expect, makeImage, makePdf, pageTexts, pageWidths, test } from "./fixtures";

test("merges files in the chosen order", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  await choose(page, [await makePdf("a.pdf", { pages: 2, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 }), await makePdf("c.pdf", { pages: 1, width: 230 })]);
  await expect(page.getByText("3 files · 4 pages")).toBeVisible();
  await page.getByRole("button", { name: "Move c.pdf up" }).click();
  await page.getByRole("button", { name: "Move c.pdf up" }).click();
  await page.getByRole("button", { name: "Remove b.pdf" }).click();
  await page.getByLabel("Name of the new file").fill("Report 2026");
  await page.getByRole("button", { name: "Merge 2 files" }).click();

  await expect(page.getByText("Your merged PDF is ready")).toBeVisible();
  await expect(page.getByAltText("First page of the new PDF")).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("Report 2026.pdf");
  expect(await pageWidths(bytes)).toEqual([230, 210, 210]);
});

test("files can be dragged into a new order", async ({ page, isMobile }) => {
  test.skip(isMobile, "this test drags with a mouse");
  await page.goto("/tools/merge-pdf");
  await choose(page, [await makePdf("a.pdf", { pages: 1, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 }), await makePdf("c.pdf", { pages: 1, width: 230 })]);
  const rows = page.locator("main ol li").filter({ has: page.getByRole("button", { name: /^Remove/ }) });
  await drag(page, rows.nth(0).getByTitle("Drag to reorder"), rows.nth(2));
  await expect(rows.nth(2)).toContainText("a.pdf");
  await page.getByRole("button", { name: "Merge 3 files" }).click();
  expect(await pageWidths((await download(page, "Download PDF")).bytes)).toEqual([220, 230, 210]);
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
  await expect(page.getByText("1 file skipped. Only PDFs, JPG and PNG images work here.")).toBeVisible();
  await expect(page.getByText("This PDF is password-protected.")).toBeVisible();
  await expect(page.getByText("This PDF is damaged and can't be read.")).toBeVisible();
  await expect(page.getByText("This isn't a PDF file.")).toBeVisible();

  const merge = page.getByRole("button", { name: /^Merge \d files/ });
  await expect(merge).toBeDisabled();
  for (const name of ["locked.pdf", "broken.pdf", "renamed.pdf"]) await page.getByRole("button", { name: `Remove ${name}` }).click();
  await expect(merge).toBeEnabled();
});

test("warns before losing bookmarks, form fields and attached files", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  await choose(page, [await makePdf("form.pdf", { pages: 1, width: 210, form: true }), await makePdf("book.pdf", { pages: 1, width: 220, bookmarks: true })]);
  await expect(page.getByText("Some of these files have bookmarks and fillable form fields.")).toBeVisible();
  const doc = await PDFDocument.create();
  doc.addPage();
  await doc.attach(Buffer.from("figures"), "figures.csv");
  await choose(page, { name: "files.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await expect(page.getByText("Some of these files have bookmarks, fillable form fields and attached files.")).toBeVisible();
});

test("enforces the file limit", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  const file = await makePdf("x.pdf", { pages: 1, width: 210 });
  await choose(page, Array.from({ length: 52 }, (_, i) => ({ ...file, name: `x${i}.pdf` })));
  await expect(page.getByText("2 files not added.")).toBeVisible();
  await expect(page.getByText("50 files · 50 pages")).toBeVisible({ timeout: 20_000 }); // reading 50 files is slow on a busy machine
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
  const steps: unknown[] = [];
  await mergePdfs(files, { onProgress: ({ step }) => steps.push(step) });
  expect(steps).toEqual([0, 1, 2, 3]);

  const controller = new AbortController();
  const seen: unknown[] = [];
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

test("single pages of several files, and an image, can be arranged before merging", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  const image = await makeImage(page, "image/png");
  await choose(page, [
    await makePdf("a.pdf", { pages: 2, width: 210, vary: true }),
    { name: "photo.png", mimeType: "image/png", buffer: image },
    await makePdf("b.pdf", { pages: 3, width: 310, vary: true, bookmarks: true }),
  ]);
  await expect(page.getByText("Image on an A4 page")).toBeVisible();
  await act(page, "Arrange pages");
  await expect(page.getByText("6 pages", { exact: true })).toBeVisible();
  await expect(page.getByText("The new file won't keep them.")).toBeVisible();

  const tile = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}, position`) });
  await expect(tile("photo.png, Page 1").locator("img")).toBeVisible();
  await tile("b.pdf, Page 2").click();
  await act(page, "Delete");
  await expect(page.getByText("5 pages", { exact: true })).toBeVisible();
  await tile("b.pdf, Page 3").click();
  for (let i = 0; i < 4; i++) await act(page, "Move earlier");
  await act(page, "Rotate right");
  await act(page, "Add blank");
  await page.getByLabel("Name of the new file").fill("mixed");
  await act(page, "Merge pages");

  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("mixed.pdf");
  // The blank page copies the size and direction of the page before it. The wide image turns its A4 page sideways.
  expect((await pageWidths(bytes)).map(Math.round)).toEqual([312, 312, 210, 211, 842, 310]);
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPages().map((one) => one.getRotation().angle)).toEqual([90, 90, 0, 0, 0, 0]);
  expect(await pageTexts(bytes)).toEqual([["b.pdf page 3"], [], ["a.pdf page 1"], ["a.pdf page 2"], [], ["b.pdf page 1"]]);
  expect(contains(doc, "b.pdf page 2")).toBe(false);
});

test("going back from the pages keeps the files, and asks before losing changes", async ({ page }) => {
  await page.goto("/tools/merge-pdf");
  await choose(page, [await makePdf("a.pdf", { pages: 1, width: 210 }), await makePdf("b.pdf", { pages: 1, width: 220 })]);
  await act(page, "Arrange pages");
  await act(page, "Back to files");
  await act(page, "Arrange pages");
  await act(page, "Add blank");
  await act(page, "Back to files");
  await act(page, "Go back");
  await expect(page.getByText("2 files · 2 pages")).toBeVisible();
});

test("pages from another PDF go after the selected page, and unreadable files are refused", async ({ page }) => {
  await page.goto("/tools/add-pages-to-pdf");
  await choose(page, await makePdf("report.pdf", { pages: 3, width: 210, vary: true }));
  await expect(page.getByText("3 pages", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();

  await page.getByRole("button", { name: "Page 1, position 1" }).click();
  await choose(page, [await makePdf("locked.pdf", { pages: 1, width: 300, password: "x" }), await makePdf("extra.pdf", { pages: 2, width: 310, vary: true })]);
  await expect(page.getByText("locked.pdf wasn't added. This PDF is password-protected.")).toBeVisible();
  await expect(page.getByText("5 pages · 2 selected")).toBeVisible();
  await act(page, "Undo");
  await expect(page.getByText("3 pages", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Page 1, position 1" }).click();
  await choose(page, await makePdf("extra2.pdf", { pages: 2, width: 410, vary: true }));
  await expect(page.getByText("5 pages · 2 selected")).toBeVisible();
  await act(page, "Save PDF");

  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("report-with-pages.pdf");
  expect(await pageWidths(bytes)).toEqual([210, 410, 411, 211, 212]);
});

test("mergePdfs keeps links working between pages that are mixed with another file", async () => {
  const doc = await PDFDocument.create();
  const [first, second] = [doc.addPage([210, 400]), doc.addPage([211, 400])];
  first.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 50, 50], Dest: [second.ref, "Fit"] }))]));
  const linked = new File([(await doc.save()) as BlobPart], "linked.pdf");
  const other = new File([(await makePdf("other.pdf", { pages: 1, width: 310 })).buffer], "other.pdf");
  const { blob } = await mergePdfs([linked, other], {}, [{ file: 0, page: 1 }, { file: 1, page: 0 }, { file: 0, page: 0 }]);
  const result = await PDFDocument.load(await blob.arrayBuffer());
  expect(result.getPages().map((page) => page.getWidth())).toEqual([211, 310, 210]);
  const link = result.getPage(2).node.Annots()!.lookup(0) as ReturnType<typeof result.context.obj> & { get(key: PDFName): { get(index: number): unknown } };
  expect(link.get(PDFName.of("Dest")).get(0)).toBe(result.getPage(0).ref);
});
