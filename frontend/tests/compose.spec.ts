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
