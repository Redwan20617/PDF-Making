import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { readNavigation } from "@/lib/pdf/navigation";
import { PDFDocument } from "@cantoo/pdf-lib";
import { act, download, expect, pageTexts, test } from "./fixtures";

const file = (name: string, text: string | Buffer) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text as string) });
async function make(page: Page, slug: string, one: ReturnType<typeof file>, choose?: Record<string, string>) {
  await page.goto(`/tools/${slug}`);
  await page.locator('input[type="file"]').first().setInputFiles(one);
  for (const [label, value] of Object.entries(choose ?? {})) await page.getByLabel(label).selectOption(value);
  await act(page, "Make PDF");
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  const doc = await PDFDocument.load(bytes);
  // PDF.js gives Bangla in parts, one for each letter with its signs, and a control character for a shape without a text of its own.
  const texts = (await pageTexts(bytes)).map((parts) => parts.join(" ").replace(/[\s\x07]+/g, " ").replace(/(?<=[\u0980-\u09ff]) (?=[\u0980-\u09ff,।])/g, ""));
  return { name, bytes, doc, texts };
}

test("a text file keeps its lines, Bangla and long texts included", async ({ page }) => {
  const long = Array.from({ length: 90 }, (_, i) => `Line ${i + 1}`).join("\r\n");
  const { name, doc, texts } = await make(page, "text-to-pdf", file("notes.txt", `আমার সোনার বাংলা, আমি তোমায় ভালোবাসি।\r\n\r\n${"many words ".repeat(20)}\r\n${long}\f\tNew page 😀 here`));
  expect(name).toBe("notes.pdf");
  expect(doc.getTitle()).toBe("notes");
  expect(doc.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });
  expect(texts).toHaveLength(3);
  expect(texts[0]).toContain("আমারসোনারবাংলা, আমিতোমায়ভালোবাসি।");
  expect(texts[0]).toContain("many words ".repeat(20).trim());
  expect(texts[1]).toMatch(/Line 90$/);
  // Only the emoji is a picture. The words around it can still be searched.
  expect(texts[2]).toBe("New page here");
  await expect(page.getByText("Some letters, such as emoji, aren't in the fonts of this tool.")).toBeVisible();
});

test("text files from older programs, and files that aren't text", async ({ page }) => {
  expect((await make(page, "text-to-pdf", file("old.txt", Buffer.from("Caf\xe9 \x80 5", "latin1")), { "Page size": "letter", Font: "mono" })).texts).toEqual(["Café € 5"]);
  expect((await make(page, "text-to-pdf", file("wide.txt", Buffer.from("\ufeffঢাকা", "utf16le")))).texts).toEqual(["ঢাকা"]);
  await page.goto("/tools/text-to-pdf");
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles(file("photo.txt", Buffer.from([1, 0, 0, 2, 3])));
  await expect(page.getByText("This isn't a text file.")).toBeVisible();
  await input.setInputFiles(file("huge.txt", Buffer.alloc(3 * 1024 ** 2, "a")));
  await expect(page.getByText("huge.txt is 3 MB. The limit is 2 MB of text.")).toBeVisible();
});

const MARKDOWN = `---
title: not shown
---
# Report &amp; plan

See [the *numbers*](#the-numbers) or https://example.org/a_b. **Bold**, _italic_, ~~old~~ and \`code\`.

- one
  1. inner
- [x] done
- [ ] not yet

> A quote

![A chart](chart.png)

### The numbers

| Item | Taka |
|:-----|-----:|
| চাল | 65 |
| Oil <br> big | 180 |

\`\`\`js
if (a < b) {
    run();
}
\`\`\`

<p align="center">Made &copy; 2026</p>

[bad](javascript:alert(1)) [file](docs/x.md)
`;

test("Markdown becomes a formatted PDF with bookmarks and links", async ({ page }) => {
  const { doc, texts, name } = await make(page, "markdown-to-pdf", file("plan.md", MARKDOWN));
  expect(name).toBe("plan.pdf");
  expect(doc.getTitle()).toBe("Report & plan");
  const [text] = texts;
  for (const part of ["Report & plan", "See the numbers or https://example.org/a_b", "• one 1. inner", "done", "not yet", "A quote", "[Picture: A chart]", "Item Taka", "চাল 65", "if (a < b) {", "run();", "Made © 2026", "bad file"]) expect(text).toContain(part);
  expect(text).not.toMatch(/not shown|\*|#|\||<p|\[x\]|```/);
  const { links, bookmarks } = readNavigation(doc);
  expect(bookmarks.map(({ title, level, page }) => [title, level, page])).toEqual([["Report & plan", 0, 0], ["The numbers", 1, 0]]);
  expect(new Set(links.map(({ goal }) => JSON.stringify(goal)))).toEqual(new Set(['{"page":0}', '{"url":"https://example.org/a_b"}']));
  await expect(page.getByText("1 picture of your text isn't in the PDF")).toBeVisible();
});

test("a long table repeats its head, and nothing runs off the page", async ({ page }) => {
  const rows = Array.from({ length: 80 }, (_, i) => `| ${i + 1} | ${"words that need more than one row ".repeat(i % 4)} | https://example.org/a-very-long-address-without-any-space/${i} |`).join("\n");
  const { texts, doc } = await make(page, "markdown-to-pdf", file("table.md", `| No | What it says | Where |\n|---|---|---|\n${rows}\n\n${"x".repeat(400)}`), { "Letter size": "14" });
  expect(texts.length).toBeGreaterThan(3);
  for (const text of texts) expect(text).toMatch(/^No What it/);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const shown = await getDocument({ data: await doc.save(), verbosity: 0 }).promise;
  for (let i = 1; i <= shown.numPages; i++) {
    for (const item of (await (await shown.getPage(i)).getTextContent()).items) {
      if (!("str" in item) || !item.str.trim()) continue;
      expect(item.transform[4]).toBeGreaterThan(55);
      expect(item.transform[4] + item.width).toBeLessThan(595.28 - 54);
      expect(item.transform[5]).toBeGreaterThan(56);
    }
  }
});

test("text can be typed, changed and made again", async ({ page }) => {
  await page.goto("/tools/markdown-to-pdf");
  await page.getByRole("button", { name: "Write or paste Markdown instead" }).click();
  await expect(page.getByRole("button", { name: "Make PDF" })).toBeDisabled();
  await page.getByLabel("Your Markdown").fill("# First");
  await act(page, "Make PDF");
  await act(page, "Change text or layout");
  await expect(page.getByLabel("Your Markdown")).toHaveValue("# First");
  await page.getByLabel("Your Markdown").fill("# Second\n\ntext");
  await act(page, "Make PDF");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("document.pdf");
  expect((await pageTexts(bytes)).flat()).toEqual(["Second", "text"]);
});

const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("a web page becomes a PDF with real text, links and bookmarks", async ({ page }) => {
  const rows = Array.from({ length: 60 }, (_, i) => `<tr><td>Row ${i + 1}.<td style="text-align:right">${i * 5} ৳</tr>`).join("");
  const { name, bytes, doc, texts } = await make(
    page,
    "html-to-pdf",
    file(
      "report.html",
      `<!doctype html><meta charset="utf-8"><title>The report</title><style>
        .gone { display: none } @media print { .screen { display: none } } @media screen { .paper { display: none } }
        .tip::before { content: "Tip: " } .loud { text-transform: uppercase } .next { break-before: page } ol { list-style: bengali }
      </style>
      <p style="position: absolute; top: 0; right: 0">Corner</p><h1 id="top">Report</h1><p class="tip">Read <a href="https://example.org/a">this</a> or <a href="#end">the end</a>, not <a href="javascript:alert(1)">that</a>.</p>
      <p class="gone">Hidden</p><p class="screen">Only for screens</p><p class="paper">Only for paper</p><p class="loud">loud</p><details><summary>Question</summary>Secret answer</details>
      <h2>হিসাব</h2><p>আমার সোনার বাংলা, আমি তোমায় ভালোবাসি।</p><ol><li>প্রথম<li>দ্বিতীয়</ol>
      <table border="1"><thead><tr><th>Name<th>Amount</thead>${rows}</table><h2 id="end" class="next">The end</h2><img src="data:image/png;base64,${DOT}" width="50" height="50">`,
    ),
  );
  expect(name).toBe("report.pdf");
  expect(doc.getTitle()).toBe("The report");
  expect(texts[0]).toMatch(/^Corner Report Tip: /); // drawn last, but read first
  expect(texts[0]).toContain("Report Tip: Read this or the end, not that. Only for paper LOUD Question হিসাবআমারসোনারবাংলা, আমিতোমায়ভালোবাসি।");
  expect(texts[0]).toMatch(/১ ?\. প্রথম ?২ ?\. দ্বিতীয় Name Amount Row 1\. 0 ৳/);
  expect(texts.join()).not.toMatch(/Hidden|screens|Secret/);
  // The heading of the table is on each of its pages, and no row is cut or shown twice.
  expect(texts.at(-1)).toBe("The end");
  for (const text of texts.slice(1, -1)) expect(text).toMatch(/^Name Amount Row/);
  expect(texts.join(" ").match(/Row \d+\./g)).toEqual(Array.from({ length: 60 }, (_, i) => `Row ${i + 1}.`));
  expect(doc.getPage(doc.getPageCount() - 1).node.Resources()!.toString()).toContain("XObject");

  const { links, bookmarks } = readNavigation(await PDFDocument.load(bytes));
  expect(links.map(({ goal }) => goal)).toEqual([{ url: "https://example.org/a" }, { page: doc.getPageCount() - 1 }]);
  expect(bookmarks.map(({ title, level, page }) => [title, level, page])).toEqual([["Report", 0, 0], ["হিসাব", 1, 0], ["The end", 1, doc.getPageCount() - 1]]);
});

test("nothing in a web page can run, or load something from elsewhere", async ({ page }) => {
  const asked: string[] = [];
  const other = createServer((question, answer) => void (asked.push(question.url!), answer.end())).listen(0);
  const there = `http://localhost:${(other.address() as AddressInfo).port}`;
  const { texts } = await make(
    page,
    "html-to-pdf",
    file(
      "bad.html",
      `<!doctype html><title>Bad</title><base href="${there}/base/"><script>parent.document.title = "taken over"; document.write("It ran")</script><script src="${there}/1.js"></script>
      <link rel="stylesheet" href="${there}/2.css"><link rel="preload" as="image" href="${there}/3.png"><style>@import url(${there}/4.css); @font-face { font-family: x; src: url(${there}/5.woff2) } p { font-family: x; background: url(${there}/6.png) } p::after { content: url(${there}/7.png) }</style>
      <body background="${there}/8.png"><img src="${there}/9.png" srcset="${there}/10.png 2x" onerror="parent.document.title = 'taken over'"><img src="x" onerror="parent.document.title = 'taken over'"><img src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><image href='${there}/11.png' width='9' height='9'/></svg>">
      <picture><source srcset="${there}/12.png"><img src="${there}/13.png"></picture><iframe src="${there}/14"></iframe><object data="${there}/15"></object><embed src="${there}/16"><video poster="${there}/17.png" src="${there}/18.mp4" autoplay></video>
      <svg width="9" height="9"><image href="${there}/19.png" width="9" height="9"/><use href="${there}/20.svg#a"/></svg><input type="image" src="${there}/21.png"><p style="border-image: url(${there}/22.png) 1">Safe words</p><meta http-equiv="refresh" content="0;url=${there}/23">`,
    ),
  );
  await page.waitForTimeout(500);
  other.close();
  expect(asked).toEqual([]);
  expect(await page.title()).not.toBe("taken over");
  expect(texts).toEqual(["Safe words"]);
  await expect(page.getByText("3 pictures of the page aren't in your file, only the address, so the PDF doesn't have them. Some of the page's styles aren't in your file, so the PDF can look plainer than the page. To get everything, save the page in Chrome or Edge")).toBeVisible();
});

test("a page saved as one file keeps its styles and pictures", async ({ page }) => {
  const part = (type: string, place: string, how: string, text: string) => `------part\r\nContent-Type: ${type}\r\nContent-Transfer-Encoding: ${how}\r\nContent-Location: ${place}\r\n\r\n${text}\r\n`;
  const saved = [
    'From: <Saved by Blink>\r\nSubject: Saved\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related;\r\n\ttype="text/html";\r\n\tboundary="----part"\r\n\r\n',
    part("text/html", "https://example.org/a/page.html", "quoted-printable", '<!DOCTYPE html><html><head><meta charset=3D"utf-8"><title>Saved</title><link rel=3D"stylesheet" href=3D"../look.css"></head><body><p>=E0=A6=A2=E0=A6=BE=E0=A6=95=E0=A6=BE and a long =\r\nline</p><p class=3D"gone">Hidden</p><img src=3D"dot.png" width=3D"40" height=3D"40"></body></html>'),
    part("text/css", "https://example.org/look.css", "quoted-printable", '@charset "utf-8"; .gone { display: none } body { background: #ff0000 }'),
    part("image/png", "https://example.org/a/dot.png", "base64", DOT),
    "------part--\r\n",
  ].join("");
  const { doc, texts } = await make(page, "html-to-pdf", file("saved.mhtml", saved), { "Page size": "letter", Direction: "wide", Margins: "0" });
  expect(texts).toEqual(["ঢাকা and a long line"]);
  expect(doc.getTitle()).toBe("Saved");
  expect(doc.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
  expect(doc.getPage(0).node.Resources()!.toString()).toContain("XObject");
  await expect(page.getByText(/in your file/)).toBeHidden();
});

test("HTML can be pasted, and files without a page say so", async ({ page }) => {
  await page.goto("/tools/html-to-pdf");
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles(file("photo.html", Buffer.from([1, 0, 0, 2, 3])));
  await expect(page.getByText("This isn't a web page.")).toBeVisible();
  await act(page, "Paste HTML instead");
  await page.getByLabel("Your HTML").fill("<div id=app></div><script src=app.js></script>");
  await act(page, "Make PDF");
  await expect(page.getByText("There's nothing to see in this file.")).toBeVisible();
  await page.getByLabel("Your HTML").fill("<b>Pasted</b> words");
  await act(page, "Make PDF");
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("web-page.pdf");
  expect((await pageTexts(bytes))[0].join(" ")).toMatch(/Pasted +words/);
});
