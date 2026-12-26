import { inflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, type PDFRawStream } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { act, choose, download, expect, makePdf, pageTexts, sheet, test } from "./fixtures";
import { application } from "./form-files";

const key = PDFName.of;

const open = async (page: Page, file: Parameters<typeof choose>[1], tool = "fill-pdf-form") => {
  await page.goto(`/tools/${tool}`);
  await choose(page, file);
  await expect(page.getByRole("application")).toBeVisible();
};

const fields = (page: Page) => page.getByRole("complementary", { name: "List of fields" });

async function save(page: Page, lock = false) {
  await act(page, "Save PDF");
  const dialog = page.getByRole("dialog", { name: "Save the form" });
  if (lock) await dialog.getByRole("radio", { name: /^Lock the answers/ }).check();
  await dialog.getByRole("button", { name: "Save PDF" }).click();
  await expect(page.getByText("Your filled form is ready")).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  return { name, bytes, doc: await PDFDocument.load(bytes) };
}
/** Everything drawn in a field. */
const look = (doc: PDFDocument, name: string, place = 0) => {
  const stream = doc.getForm().getField(name).acroField.getWidgets()[place].dict.lookup(key("AP"), PDFDict).lookup(key("N"));
  return stream instanceof PDFDict ? stream.keys().map(String) : inflateSync(Buffer.from((stream as PDFRawStream).contents)).toString("latin1");
};

test("fills in every kind of field, on the page and in the list", async ({ page }) => {
  await open(page, await application());
  const paper = sheet(page);
  await expect(page.getByText("0 of 8 filled in")).toBeVisible();
  await paper.getByRole("textbox", { name: "Full name", exact: true }).first().fill("মোঃ রিদওয়ান ক্ষণ");
  await expect(paper.getByRole("textbox", { name: "Full name", exact: true }).nth(1)).toHaveValue("মোঃ রিদওয়ান ক্ষণ"); // the same field, shown twice
  await paper.getByRole("textbox", { name: "Address" }).fill("House 7, Road 12\nDhanmondi, a rather long line that has to go on below");
  await paper.getByRole("textbox", { name: "ID number" }).pressSequentially("1234567");
  await paper.getByRole("textbox", { name: "Birthday" }).fill("21/02/1998");
  await paper.getByRole("radio", { name: "Gender: Female" }).check();
  await paper.getByRole("radio", { name: "Gender: Male" }).check();
  await paper.getByRole("combobox", { name: "District" }).selectOption("Khulna");
  await paper.getByRole("checkbox", { name: "I agree" }).check();
  await expect(paper.getByRole("textbox", { name: "Office" })).toHaveAttribute("readonly");
  if (!(await fields(page).isVisible())) await act(page, "List of fields");
  await expect(fields(page).getByRole("textbox", { name: "ID number" })).toHaveValue("123456"); // it takes no more
  await fields(page).getByRole("listbox", { name: "Languages" }).selectOption(["Bangla", "Hindi"]);
  await expect(page.getByText("8 of 8 filled in")).toBeVisible();
  if (await page.getByRole("button", { name: "Show the pages" }).isVisible()) await act(page, "Show the pages");

  const { name, doc, bytes } = await save(page);
  expect(name).toBe("application-filled.pdf");
  const form = doc.getForm();
  expect(form.getTextField("full_name").getText()).toBe("মোঃ রিদওয়ান ক্ষণ");
  expect(form.getTextField("address").getText()).toContain("Road 12\nDhanmondi");
  expect(form.getTextField("id").getText()).toBe("123456");
  expect(form.getTextField("birthday").getText()).toBe("21/02/1998");
  expect(form.getRadioGroup("gender").getSelected()).toBe("Male");
  expect(form.getDropdown("district").acroField.dict.lookup(key("V"), PDFHexString).decodeText()).toBe("D2"); // the value, not the words people see
  expect(form.getCheckBox("agree").isChecked()).toBe(true);
  expect(form.getOptionList("languages").getSelected()).toEqual(["Bangla", "Hindi"]);
  for (const place of [0, 1]) expect(look(doc, "full_name", place)).toContain("ActualText"); // Bangla is drawn in both places
  expect((look(doc, "address") as string).match(/ Tm /g)!.length).toBeGreaterThan(2);

  // Opened again, everything is there to go on with.
  await open(page, { name: "again.pdf", mimeType: "application/pdf", buffer: bytes });
  await expect(page.getByText("8 of 8 filled in")).toBeVisible();
  await expect(paper.getByRole("combobox", { name: "District" })).toHaveValue("D2");
  await expect(paper.getByRole("radio", { name: "Gender: Male" })).toBeChecked();
});

for (const turn of [0, 90]) {
  test(`locks the answers into a page turned by ${turn}`, async ({ page }) => {
    await open(page, await application({ turn }));
    await sheet(page).getByRole("textbox", { name: turn ? /full name/i : "Full name" }).first().fill("Rahima Khatun");
    const { doc, bytes } = await save(page, true);
    const words = (await pageTexts(bytes))[0];
    expect(words.filter((one) => one === "Rahima Khatun")).toHaveLength(2);
    expect(words).toContain("For office use");
    // Only the place for a signature is left.
    expect(doc.getForm().getFields().map((field) => field.getName())).toEqual(["sign"]);
    expect(doc.getPage(0).node.lookup(key("Annots"), PDFArray).size()).toBe(1);
  });
}

test("asks about empty required fields, and before leaving", async ({ page }) => {
  await open(page, await application());
  await sheet(page).getByRole("textbox", { name: "Address" }).fill("Sylhet");
  await act(page, "Save PDF");
  await expect(page.getByText("One required field is still empty.")).toBeVisible();
  await act(page, "Show it");
  await expect(sheet(page).getByRole("textbox", { name: "Full name", exact: true }).first()).toBeFocused();
  await act(page, "Close the editor");
  await expect(page.getByText("Your answers will be lost.")).toBeVisible();
  await act(page, "Cancel");
  await expect(sheet(page).getByRole("textbox", { name: "Address" })).toHaveValue("Sylhet");
});

test("a flat form goes on to the tool that finds blanks", async ({ page }) => {
  await page.goto("/tools/fill-pdf-form");
  await choose(page, await makePdf("flat.pdf", { pages: 1, width: 300 }));
  await expect(page.getByText("This PDF has nothing to fill in yet")).toBeVisible();
  await page.getByRole("link", { name: "Open in PDF Editor" }).click();
  await expect(page.getByRole("application", { name: "Editing flat.pdf" })).toBeVisible();
});
