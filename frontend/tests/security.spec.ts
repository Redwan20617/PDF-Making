import { readFile } from "node:fs/promises";
import { EncryptedPDFError, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { protectPdf, unlockPdf } from "@/lib/pdf/security";
import { act, choose, contains, download, expect, makeImage, makePdf, pageTexts, test, withOrientation } from "./fixtures";

const asFile = (name: string, bytes: Uint8Array) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(bytes) });
const PASSWORD = "আমার গোপন café 1";

/** Opens freely, but its owner allows only printing in low quality. */
async function restricted() {
  const doc = await PDFDocument.load((await makePdf("rules.pdf", { pages: 2, width: 300 })).buffer);
  doc.encrypt({ ownerPassword: "boss", permissions: { printing: "lowResolution" } });
  return asFile("rules.pdf", await doc.save());
}

test("protect a PDF, then unlock it with the same password", async ({ page }) => {
  await page.goto("/tools/protect-pdf");
  const source = await PDFDocument.load((await makePdf("report.pdf", { pages: 2, width: 300, form: true })).buffer);
  source.setTitle("Plan");
  await choose(page, asFile("report.pdf", await source.save()));
  const protect = page.getByRole("button", { name: "Protect PDF" });
  await expect(protect).toBeDisabled();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Password again").fill("something else");
  await expect(page.getByText("The passwords don't match.")).toBeVisible();
  await expect(protect).toBeDisabled();
  await page.getByLabel("Password again").fill(PASSWORD);
  await page.getByLabel("Password again").press("Enter");
  const locked = await download(page, "Download PDF");
  expect(locked.name).toBe("report-protected.pdf");
  await expect(PDFDocument.load(locked.bytes)).rejects.toThrow(EncryptedPDFError);
  await expect(PDFDocument.load(locked.bytes, { password: "something else" })).rejects.toThrow();
  expect((await PDFDocument.load(locked.bytes, { password: PASSWORD })).getPageCount()).toBe(2);

  await page.goto("/tools/unlock-pdf");
  await choose(page, asFile(locked.name, locked.bytes));
  await page.getByLabel("Password", { exact: true }).fill("something else");
  await act(page, "Open PDF");
  await expect(page.getByText("That password isn't right. Check it and try again.")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await act(page, "Open PDF");
  await act(page, "Unlock PDF");
  const open = await download(page, "Download PDF");
  expect(open.name).toBe("report-protected-unlocked.pdf");
  const doc = await PDFDocument.load(open.bytes);
  expect(doc.getForm().getFields()).toHaveLength(1);
  expect(doc.getTitle()).toBe("Plan");
  expect(await pageTexts(open.bytes)).toEqual([["report.pdf page 1"], ["report.pdf page 2"]]);
});

test("restrictions are shown, and can be removed without a password", async ({ page }) => {
  await page.goto("/tools/pdf-permissions");
  await choose(page, await restricted());
  const rule = (name: string) => page.getByRole("listitem").filter({ hasText: new RegExp(`^${name}(Not a|A)llowed$`) });
  await expect(rule("Print")).toHaveText("PrintAllowed");
  for (const name of ["Print in high quality", "Copy text and images", "Edit the contents", "Add comments", "Fill in forms"]) await expect(rule(name)).toHaveText(`${name}Not allowed`);
  await expect(page.getByText("AES, 256-bit")).toBeVisible();
  await act(page, "Change file");
  await choose(page, await makePdf("open.pdf", { pages: 1, width: 300 }));
  await expect(page.getByText("This PDF has no password and no restrictions.")).toBeVisible();

  await page.goto("/tools/merge-pdf");
  await choose(page, await restricted());
  await expect(page.getByText("This PDF has restrictions set by its owner. Open it in Unlock PDF first")).toBeVisible();

  await page.goto("/tools/unlock-pdf");
  await choose(page, await makePdf("open.pdf", { pages: 1, width: 300 }));
  await expect(page.getByText("so there is nothing to unlock")).toBeVisible();
  await act(page, "Change file");
  await choose(page, await restricted());
  await expect(page.getByText("Unlock it only if it's yours, or if you have permission.")).toBeVisible();
  await act(page, "Unlock PDF");
  expect((await PDFDocument.load((await download(page, "Download PDF")).bytes)).getPageCount()).toBe(2);
});

test("a file locked by another app keeps its title, brackets and all", async () => {
  const file = new File([await readFile("tests/locked-by-qpdf.pdf")], "locked.pdf");
  for (const password of ["open-me", "boss"]) {
    const { blob, pages } = await unlockPdf(file, password);
    expect([pages, (await PDFDocument.load(await blob.arrayBuffer())).getTitle()]).toEqual([2, "C:\\Plans (draft) খসড়া"]);
  }
});

test("a password in Bangla opens an older kind of protection too", async () => {
  const file = new File([await readFile("tests/locked-in-bangla.pdf")], "locked.pdf");
  expect((await unlockPdf(file, "গোপন")).pages).toBe(2);
  await expect(unlockPdf(file, "ভুল")).rejects.toThrow("That password isn't right.");
});

test("PDF/A files can't have a password", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description></rdf:RDF></x:xmpmeta>`;
  doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(xmp, { Type: "Metadata", Subtype: "XML" })));
  const file = new File([(await doc.save()) as Uint8Array<ArrayBuffer>], "archive.pdf");
  await expect(protectPdf(file, "secret")).rejects.toThrow("This is a PDF/A archive file");
});

test("metadata is shown, then removed from every place it hides", async ({ page }) => {
  await page.goto("/tools/pdf-metadata-viewer");
  const jpeg = await makeImage(page, "image/jpeg");
  const comment = Buffer.from("CAMERA-OWNER");
  const photo = withOrientation(Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, comment.length + 2]), comment, jpeg.subarray(2)]), 1);

  const doc = await PDFDocument.create();
  const { context } = doc;
  const sheet = doc.addPage([595.28, 841.89]);
  sheet.drawText("The visible words", { x: 20, y: 700 });
  sheet.drawImage(await doc.embedJpg(photo), { x: 20, y: 400, width: 80, height: 48 });
  doc.setTitle("SECRET-TITLE");
  doc.setAuthor("SECRET-AUTHOR");
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:publisher>SECRET-XMP</dc:publisher></rdf:Description></rdf:RDF></x:xmpmeta>`;
  const stream = () => context.register(context.stream(xmp, { Type: "Metadata", Subtype: "XML" }));
  doc.catalog.set(PDFName.of("Metadata"), stream());
  sheet.node.set(PDFName.of("Metadata"), stream());
  sheet.node.set(PDFName.of("PieceInfo"), context.obj({ Editor: { Private: PDFName.of("SECRET-EDITOR") } }));
  context.register(context.obj({ Forgotten: PDFName.of("SECRET-LEFTOVER") }));
  const file = asFile("report.pdf", await doc.save());
  const hidden = ["SECRET-TITLE", "SECRET-AUTHOR", "SECRET-XMP", "SECRET-EDITOR", "SECRET-LEFTOVER", "CAMERA-OWNER"];
  const before = await PDFDocument.load(file.buffer, { updateMetadata: false });
  const traces = (source: PDFDocument) => hidden.filter((text) => contains(source, text) || contains(source, Buffer.from(text, "utf16le").swap16().toString("latin1")));
  expect(traces(before)).toEqual(hidden); // the search itself works

  await choose(page, file);
  for (const text of ["SECRET-TITLE", "SECRET-AUTHOR", "SECRET-XMP", "A4 (210 × 297 mm)"]) await expect(page.getByText(text)).toBeVisible();
  await expect(page.locator("dl > div").filter({ hasText: "Photos with camera details" })).toHaveText("Photos with camera details1");

  await page.goto("/tools/remove-pdf-metadata");
  await choose(page, file);
  await act(page, "Remove metadata");
  await expect(page.getByText(/^Removed: .*title.*author.*XMP metadata.*camera details in 1 photo/)).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("report-clean.pdf");
  const after = await PDFDocument.load(bytes, { updateMetadata: false });
  expect(traces(after)).toEqual([]);
  expect([after.getTitle(), after.getAuthor(), after.getProducer(), after.getCreationDate()]).toEqual([undefined, undefined, undefined, undefined]);
  expect(await pageTexts(bytes)).toEqual([["The visible words"]]);

  await act(page, "Start over");
  await choose(page, asFile("clean.pdf", bytes));
  await expect(page.getByText("No title, author or other details are stored.")).toBeVisible();
  await act(page, "Remove metadata");
  await expect(page.getByText("No metadata was found, so nothing was removed.")).toBeVisible();
});
