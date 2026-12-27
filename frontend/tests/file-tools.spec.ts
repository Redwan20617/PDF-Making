import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { fromBER } from "asn1js";
import { Attribute, ContentInfo, SignedAndUnsignedAttributes, SignedData } from "pkijs";
import { act, choose, download, expect, makePdf, pageTexts, test } from "./fixtures";

const file = (name: string, buffer: Uint8Array) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(buffer) });
/** Three pages with words, with every part of the file on its own, as older apps write them. */
async function book() {
  const doc = await PDFDocument.create();
  for (const n of [1, 2, 3]) doc.addPage([300, 400]).drawText(`Chapter ${n}`, { x: 40, y: 300, size: 20 });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

test.describe("repairing", () => {
  const repaired = async (page: Parameters<typeof choose>[0], bytes: Uint8Array) => {
    await page.goto("/tools/repair-pdf");
    await choose(page, file("old.pdf", bytes));
    await expect(page.getByRole("link", { name: "Download PDF" })).toBeVisible();
    const { name, bytes: made } = await download(page, "Download PDF");
    expect(name).toBe("old-repaired.pdf");
    return { made, texts: (await pageTexts(made)).flat(), said: await page.getByRole("main").innerText() };
  };

  test("a file with a wrong index, or something around it, comes back whole", async ({ page }) => {
    const whole = await book();
    const all = ["Chapter 1", "Chapter 2", "Chapter 3"];
    const wrong = await repaired(page, Buffer.concat([whole.subarray(0, 15), Buffer.from("\n\n\n\n\n\n"), whole.subarray(15)]));
    expect(wrong.said).toContain("The index of the file pointed to the wrong places.");
    expect(wrong.texts).toEqual(all);
    const cut = await repaired(page, whole.subarray(0, whole.lastIndexOf("xref", whole.lastIndexOf("startxref") - 1)));
    expect(cut.said).toContain("The end of the file was missing.");
    expect(cut.texts).toEqual(all);
    const more = await repaired(page, Buffer.concat([whole, Buffer.from("<html>Not found</html>")]));
    expect(more.said).toContain("There was something after the end of the file.");
    expect(more.texts).toEqual(all);
    const start = await repaired(page, Buffer.concat([Buffer.from("12 lost words "), whole.subarray(whole.indexOf(" obj") - 3)]));
    expect(start.said).toContain("The start of the file was missing.");
    expect(start.texts).toEqual(all);
  });

  test("pages that no list leads to are found again", async ({ page }) => {
    const text = (await book()).toString("latin1");
    const broken = text.replace(/\/Type \/Catalog/, "/Type /Cat").replace(/\/Type \/Pages/, "/Type /Page5");
    const { said, texts } = await repaired(page, Buffer.from(broken, "latin1"));
    expect(said).toContain("The list of pages was damaged.");
    expect(texts).toEqual(["Chapter 1", "Chapter 2", "Chapter 3"]);
  });

  test("lost contents are pointed out", async ({ page }) => {
    const bytes = await book();
    const start = bytes.indexOf("\nstream\n") + 8;
    bytes.fill(0, start + 4, start + 24);
    const { said } = await repaired(page, bytes);
    expect(said).toMatch(/Something on page \d is damaged|Page \d shows nothing/);
    expect(said).not.toContain("No damage found");
    const healthy = await repaired(page, await book());
    expect(healthy.said).toContain("No damage found");
  });

  test("what can't be repaired says so", async ({ page }) => {
    await page.goto("/tools/repair-pdf");
    await choose(page, file("not.pdf", Buffer.from("just some words")));
    await expect(page.getByText("This isn't a PDF file, or nothing in it can be read any more.")).toBeVisible();
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.encrypt({ userPassword: "secret", ownerPassword: "secret" });
    await choose(page, file("locked.pdf", await doc.save()));
    await expect(page.getByText("This PDF is password-protected.")).toBeVisible();
    await choose(page, file("cut.pdf", (await book()).subarray(0, 30)));
    await expect(page.getByText("No page of this PDF can be read any more.")).toBeVisible();
  });
});

test("a PDF is put in order for the web", async ({ page }) => {
  await page.goto("/tools/optimize-pdf-for-web");
  await choose(page, await makePdf("report.pdf", { pages: 4, width: 300 }));
  await act(page, "Optimize for web");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("report-web.pdf");
  expect(Number(bytes.subarray(0, 1024).toString("latin1").match(/\/Linearized 1 .*?\/L (\d+)/)?.[1])).toBe(bytes.length);
  expect(await pageTexts(bytes)).toEqual(await pageTexts((await makePdf("report.pdf", { pages: 4, width: 300 })).buffer));
  await act(page, "Start over");
  await choose(page, file("again.pdf", bytes));
  await act(page, "Optimize for web");
  await expect(page.getByText("Your PDF was already set up this way")).toBeVisible();
});

test.describe("signatures", () => {
  let folder: string;
  const run = (...args: string[]) => execFileSync("openssl", args, { cwd: folder, stdio: ["ignore", "pipe", "ignore"] });
  test.beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "signing-"));
    run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "office.key", "-out", "office.pem", "-days", "30", "-subj", "/CN=Test Office");
    run("req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", "rahim.key", "-out", "rahim.csr", "-subj", "/CN=Rahim Uddin/O=Shop");
    run("x509", "-req", "-in", "rahim.csr", "-CA", "office.pem", "-CAkey", "office.key", "-CAcreateserial", "-days", "20", "-out", "rahim.pem");
    writeFileSync(join(folder, "ts.cnf"), "[ext]\nextendedKeyUsage=critical,timeStamping\n[tsa]\ndefault_tsa=one\n[one]\nserial=./serial\ndefault_policy=1.2.3.4\ndigests=sha256\nsigner_digest=sha256\ness_cert_id_alg=sha256\n");
    writeFileSync(join(folder, "serial"), "01\n");
    run("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "clock.key", "-out", "clock.csr", "-subj", "/CN=Test Clock");
    run("x509", "-req", "-in", "clock.csr", "-CA", "office.pem", "-CAkey", "office.key", "-CAcreateserial", "-days", "20", "-extfile", "ts.cnf", "-extensions", "ext", "-out", "clock.pem");
  });
  /** What a time service answers for some bytes. */
  function stamp(bytes: Uint8Array) {
    writeFileSync(join(folder, "seen"), bytes);
    run("ts", "-query", "-data", "seen", "-sha256", "-cert", "-out", "ask");
    run("ts", "-reply", "-config", "ts.cnf", "-queryfile", "ask", "-signer", "clock.pem", "-inkey", "clock.key", "-token_out", "-out", "token");
    return readFileSync(join(folder, "token"));
  }
  test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

  /** Signs a PDF with OpenSSL, as an app for signing does: the signature is put in a gap that was left for it. */
  async function signed(who: string, { more = [], stamped }: { more?: string[]; stamped?: "file" | "signature" } = {}) {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 400]);
    page.drawText("I owe you 100 taka", { x: 40, y: 300, size: 16 });
    const { context } = doc;
    const sum = context.register(context.obj({ Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: stamped === "file" ? "ETSI.RFC3161" : "adbe.pkcs7.detached", ByteRange: [0, 1111111111, 1111111111, 1111111111], Contents: PDFHexString.of("0".repeat(16000)), Reason: PDFString.of("I agree"), M: PDFString.of("D:20260301093000+06'00'") }));
    const field = context.register(context.obj({ FT: "Sig", T: PDFString.of("First"), V: sum, Type: "Annot", Subtype: "Widget", Rect: [0, 0, 0, 0], P: page.ref }));
    const empty = context.register(context.obj({ FT: "Sig", T: PDFString.of("Second"), Type: "Annot", Subtype: "Widget", Rect: [0, 0, 0, 0], P: page.ref }));
    page.node.set(PDFName.of("Annots"), context.obj([field, empty]));
    doc.catalog.set(PDFName.of("AcroForm"), context.obj({ Fields: [field, empty], SigFlags: 3 }));
    let bytes = Buffer.from(await doc.save({ useObjectStreams: false }));
    const [from, to] = [bytes.indexOf("<00000000"), bytes.indexOf("00000000>") + 9];
    const range = bytes.toString("latin1").match(/\[ 0 1111111111 1111111111 1111111111 \]/)![0];
    bytes = Buffer.from(bytes.toString("latin1").replace(range, `[ 0 ${from} ${to} ${bytes.length - to} ]`.padEnd(range.length)), "latin1");
    const data = Buffer.concat([bytes.subarray(0, from), bytes.subarray(to)]);
    writeFileSync(join(folder, "data"), data);
    run("cms", "-sign", "-binary", "-in", "data", "-signer", `${who}.pem`, "-inkey", `${who}.key`, "-outform", "DER", "-out", "sum", ...more);
    let made = new Uint8Array(stamped === "file" ? stamp(data) : readFileSync(join(folder, "sum")));
    if (stamped === "signature") {
      const part = new SignedData({ schema: ContentInfo.fromBER(made).content });
      const token = fromBER(stamp(new Uint8Array(part.signerInfos[0].signature.getValue()))).result;
      part.signerInfos[0].unsignedAttrs = new SignedAndUnsignedAttributes({ type: 1, attributes: [new Attribute({ type: "1.2.840.113549.1.9.16.2.14", values: [token] })] });
      made = new Uint8Array(new ContentInfo({ contentType: ContentInfo.SIGNED_DATA, content: part.toSchema(true) }).toSchema().toBER());
    }
    bytes.write(Buffer.from(made).toString("hex"), from + 1, "latin1");
    return bytes;
  }

  test("an unchanged file, one that was added to, and one that was changed", async ({ page }) => {
    const bytes = await signed("rahim");
    const card = page.getByRole("list", { name: "Signatures" }).getByRole("listitem");
    const open = async (one: Uint8Array) => {
      await page.goto("/tools/validate-pdf-signatures");
      await choose(page, file("deal.pdf", one));
      await expect(card).toHaveCount(1);
    };
    await open(bytes);
    await expect(card).toContainText("Signed by Rahim Uddin");
    await expect(card).toContainText("What was signed hasn't changed.");
    await expect(card).toContainText("Test Office");
    await expect(card).toContainText("2026, ");
    await expect(card).toContainText("I agree");
    await expect(page.getByText("1 place to sign is still empty.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Download what was signed" })).toHaveCount(0);

    // As apps do it: what's new is added at the end.
    await open(Buffer.concat([bytes, Buffer.from("\n90 0 obj\n<< /Note (later) >>\nendobj\nxref\n0 0\ntrailer\n<< /Size 91 /Root 1 0 R >>\nstartxref\n0\n%%EOF\n")]));
    await expect(card).toContainText("What was signed hasn't changed.");
    await expect(card).toContainText("Something was added to the file after this.");
    await expect(page.getByText("something was added after the last signature")).toBeVisible();
    const [saved] = await Promise.all([page.waitForEvent("download"), act(page, "Download what was signed")]);
    expect(saved.suggestedFilename()).toBe("deal-as-signed.pdf");
    expect(readFileSync(await saved.path()).equals(bytes)).toBe(true);

    const changed = Buffer.from(bytes);
    changed.write("20270301", bytes.indexOf("20260301"), "latin1");
    await open(changed);
    await expect(card).toContainText("The file was changed after it was signed");
    await expect(page.getByRole("alert").filter({ hasText: "The signature doesn't match this file." })).toBeVisible();
    await expect(card).not.toContainText("What was signed hasn't changed.");
  });

  test("a certificate made by the signer, an old method, and a gap that hides something", async ({ page }) => {
    const card = page.getByRole("list", { name: "Signatures" }).getByRole("listitem");
    await page.goto("/tools/validate-pdf-signatures");
    await choose(page, file("own.pdf", await signed("office", { more: ["-md", "sha1"] })));
    await expect(card).toContainText("What was signed hasn't changed.");
    await expect(card).toContainText("Anyone can make a certificate like this");
    await expect(card).toContainText("It uses SHA-1");

    const hidden = await signed("office");
    hidden.write("(Pay 900)", hidden.indexOf("00000000>") - 40, "latin1");
    await page.goto("/tools/validate-pdf-signatures");
    await choose(page, file("gap.pdf", hidden));
    await expect(card).toContainText("This signature couldn't be checked. It doesn't say properly which part of the file it covers.");

    await page.goto("/tools/validate-pdf-signatures");
    await choose(page, await makePdf("plain.pdf", { pages: 1, width: 300 }));
    await expect(page.getByText("This PDF has no digital signatures.")).toBeVisible();
  });

  test("the time from a time service counts more than the signer's clock", async ({ page }) => {
    const card = page.getByRole("list", { name: "Signatures" }).getByRole("listitem");
    const year = String(new Date().getFullYear());
    for (const [stamped, title] of [["file", "Time stamp by Test Clock"], ["signature", "Signed by Rahim Uddin"]] as const) {
      const bytes = await signed("rahim", { stamped });
      await page.goto("/tools/validate-pdf-signatures");
      await choose(page, file("deal.pdf", bytes));
      await expect(card).toContainText(title);
      await expect(card).toContainText("What was signed hasn't changed.");
      await expect(card).toContainText("from a time service");
      await expect(card).toContainText(year);
    }
    const bytes = await signed("rahim", { stamped: "file" });
    bytes.write("20270301", bytes.indexOf("20260301"), "latin1");
    await page.goto("/tools/validate-pdf-signatures");
    await choose(page, file("deal.pdf", bytes));
    await expect(card).toContainText("The file was changed after it was signed");
    await expect(card).not.toContainText("from a time service");
  });
});
