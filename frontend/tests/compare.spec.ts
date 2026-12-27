import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString, rgb, StandardFonts } from "@cantoo/pdf-lib";
import { diff } from "@/lib/diff";
import { act, choose, download, expect, makePdf, test } from "./fixtures";

const words = (text: string) => text.split(" ");
const shown = (a: string, b: string) => diff(words(a), words(b)).map(({ before, after }) => [words(a).slice(...before).join(" "), words(b).slice(...after).join(" ")]);

test("finds the changed words, also in long texts", () => {
  expect(shown("one two three", "one two three")).toEqual([]);
  expect(shown("the rent is 500 taka a month", "the rent is 650 taka a month")).toEqual([["500", "650"]]);
  expect(shown("pay at once please", "pay please")).toEqual([["at once", ""]]);
  expect(shown("pay please", "pay at once please")).toEqual([["", "at once"]]);
  expect(shown("he came home in the late evening rain", "she went out to the very early morning sun")).toHaveLength(1);
  // Long enough to need anchors, with words that repeat all the time.
  const long = Array.from({ length: 6000 }, (_, i) => `w${i % 97} ${i % 89} ${i}`).join(" ").split(" ");
  const other = [...long.slice(0, 5000), "new", "words", ...long.slice(5000, 12000), ...long.slice(12003, 15000), "last", ...long.slice(15001)];
  expect(diff(long, other).map(({ before, after }) => [long.slice(...before).length, other.slice(...after).join(" ")])).toEqual([[0, "new words"], [3, ""], [1, "last"]]);
  expect(diff(Array(3000).fill("a"), Array(3000).fill("b"))).toHaveLength(1);
});

/** A contract. Each paragraph is one long line, broken at `wide` letters. */
async function contract(name: string, pages: string[][], { wide = 60, spot = "#ffffff" } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const paragraphs of pages) {
    const page = doc.addPage([420, 500]);
    let y = 460;
    for (const text of paragraphs) {
      let line = "";
      const write = () => (page.drawText(line, { x: 30, y, size: 11, font }), (y -= 15), (line = ""));
      for (const word of text.split(" ")) {
        if (line.length + word.length > wide) write();
        line += `${line && " "}${word}`;
      }
      write();
      y -= 10;
    }
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(spot.slice(at, at + 2), 16) / 255);
    page.drawRectangle({ x: 200, y: 40, width: 60, height: 40, color: rgb(r, g, b) });
  }
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}
const FIRST = ["This contract is between Karim and the owner of the shop at Mirpur Road.", "The rent is 500 taka a month, and it must be paid on the first day.", "Pets are not allowed in the building."];
const SECOND = ["Both sides can end this contract with two months of notice."];

async function comments(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const list = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    return (list?.asArray() ?? []).map((_, i) => {
      const dict = list!.lookup(i, PDFDict);
      const text = dict.lookup(PDFName.of("Contents"));
      return [String(dict.get(PDFName.of("Subtype"))), text instanceof PDFString || text instanceof PDFHexString ? text.decodeText() : ""];
    });
  });
}

async function compare(page: Parameters<typeof choose>[0], older: Awaited<ReturnType<typeof contract>>, newer: typeof older) {
  await page.goto("/tools/compare-pdf");
  await choose(page, older);
  await expect(page.getByText("Now drop the newer version here")).toBeVisible();
  await choose(page, newer);
  await act(page, "Compare");
}

test("marks what was changed, added and removed, although the lines break elsewhere", async ({ page }) => {
  const newer = ["This contract is between Karim and the owner of the shop at Mirpur Road.", "The rent is 650 taka a month, and it must be paid on the first working day.", ""];
  await compare(page, await contract("old.pdf", [FIRST, SECOND]), await contract("new.pdf", [newer, SECOND], { wide: 44 }));
  await expect(page.getByText("3 changes found")).toBeVisible();
  const list = page.getByRole("group", { name: "Text of page 1" }).getByRole("listitem");
  await expect(list).toHaveText(["Changed500650", "Addedworking", "RemovedPets are not allowed in the building."]);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Nothing changed on this page.")).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  expect(name).toBe("new-changes.pdf");
  expect(await comments(bytes)).toEqual([[["/Highlight", "Was: 500"], ["/Highlight", "Added"], ["/Text", "Removed: Pets are not allowed in the building."]], []]);
});

test("the same words with another look, and no change at all", async ({ page }) => {
  await compare(page, await contract("old.pdf", [FIRST, SECOND]), await contract("new.pdf", [FIRST, SECOND], { spot: "#cc0000" }));
  await expect(page.getByText("2 changes found")).toBeVisible();
  await expect(page.getByRole("group", { name: "Text of page 1" }).getByRole("listitem")).toContainText("Looks different");
  const [first] = await comments((await download(page, "Download PDF")).bytes);
  expect(first).toEqual([["/Square", "The words here are the same, but something looks different."]]);

  await compare(page, await contract("old.pdf", [FIRST, SECOND]), await contract("same.pdf", [FIRST, SECOND]));
  await expect(page.getByText("No changes found")).toBeVisible();
  // A new page in between doesn't make all the others different.
  await compare(page, await contract("old.pdf", [FIRST, SECOND]), await contract("more.pdf", [FIRST, ["A new page about parking."], SECOND]));
  await expect(page.getByText("1 change found")).toBeVisible();
  await expect(page.getByText("The older version has 2 pages, and the newer one 3.")).toBeVisible();
  await expect(page.getByText("Page 2 of 3")).toBeVisible();
});

test("either file can be swapped", async ({ page }) => {
  await page.goto("/tools/compare-pdf");
  await choose(page, await makePdf("a.pdf", { pages: 1, width: 300 }));
  await choose(page, await makePdf("b.pdf", { pages: 2, width: 300 }));
  await expect(page.getByRole("button", { name: "Compare", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Change file" }).nth(1).click();
  await expect(page.getByText("Now drop the newer version here")).toBeVisible();
  await page.getByRole("button", { name: "Change file" }).click();
  await expect(page.getByText("Drop the older version here")).toBeVisible();
});
