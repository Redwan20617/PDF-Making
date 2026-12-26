import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { act, choose, contains, download, expect, makePdf, on, pageTexts, pick, sheet, test, wholePage } from "./fixtures";
import { application, flatForm } from "./form-files";

const key = PDFName.of;
type Upload = Parameters<typeof choose>[1];

async function open(page: Page, file: Upload, tool = "create-pdf-form") {
  await page.goto(`/tools/${tool}`);
  await choose(page, file);
  await expect(page.getByRole("application")).toBeVisible();
}
/** Names of all the fields in the list, in the order of the page. */
async function listed(page: Page) {
  const list = page.getByRole("navigation", { name: "List of fields" });
  const hidden = !(await list.isVisible());
  if (hidden) await act(page, "List of fields");
  const names = await list.getByRole("listitem").getByRole("button").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
  if (hidden) await act(page, "Show the pages");
  return names;
}
/** Selects a field with the keyboard, which works at any size of the screen. */
const select = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).focus().then(() => page.keyboard.press("Shift+Tab").then(() => page.keyboard.press("Tab")));
async function rename(page: Page, name: string, label = "Name") {
  await page.getByRole("textbox", { name: label, exact: true }).fill(name);
  await page.keyboard.press("Enter");
}
async function save(page: Page) {
  await act(page, "Save PDF");
  await expect(page.getByText("Your form is ready")).toBeVisible();
  const { name, bytes } = await download(page, "Download PDF");
  const doc = await PDFDocument.load(bytes);
  return { name, bytes, doc, form: doc.getForm(), file: { name, mimeType: "application/pdf", buffer: bytes } };
}
const settings = (page: Page) => page.getByRole("dialog");

test("makes a form with every kind of field", async ({ page }) => {
  await open(page, await makePdf("plain.pdf", { pages: 1, width: 400 }));
  await wholePage(page);
  await pick(page, "Text");
  await on(page, [[0.2, 0.1], [0.7, 0.16]]); // dragged, so it has this very size
  await rename(page, "পূর্ণ নাম");
  await act(page, "Required");
  await pick(page, "Text");
  await on(page, [[0.2, 0.25]]);
  await rename(page, "Post. code"); // full stops would split it in two
  await act(page, "Settings");
  await settings(page).getByRole("spinbutton", { name: "Most letters" }).fill("4");
  await settings(page).getByRole("checkbox", { name: /^One box for each letter/ }).check();
  await settings(page).getByRole("checkbox", { name: /^Draw a border/ }).check();
  await act(page, "Save settings");
  await pick(page, "Checkbox");
  await on(page, [[0.2, 0.35]]);
  await rename(page, "Agree");
  await pick(page, "Choice");
  await on(page, [[0.2, 0.42]]);
  await rename(page, "Size", "Question");
  await rename(page, "ছোট", "Choice");
  await act(page, "Add choice");
  await rename(page, "বড়", "Choice");
  await pick(page, "Dropdown");
  await on(page, [[0.2, 0.55]]);
  await rename(page, "Agree"); // taken
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Agree 2");
  await act(page, "Settings");
  await settings(page).getByRole("textbox", { name: "Choices" }).fill("Dhaka\n\nখুলনা\nDhaka");
  await settings(page).getByRole("textbox", { name: "Help text" }).fill("Where you live");
  await act(page, "Save settings");
  await pick(page, "Date");
  await on(page, [[0.2, 0.65]]);
  await rename(page, "Day");
  await act(page, "Settings");
  await settings(page).getByRole("combobox", { name: "How the date is written" }).selectOption("yyyy-mm-dd");
  await act(page, "Save settings");
  await pick(page, "Signature");
  await on(page, [[0.2, 0.75]]);
  expect(await listed(page)).toEqual(["Text: পূর্ণ নাম", "Text: Post code", "Checkbox: Agree", "Choice: Size, ছোট", "Choice: Size, বড়", "Dropdown: Agree 2", "Date: Day", "Signature: Signature 1"]);

  const { name, form, file } = await save(page);
  expect(name).toBe("plain-form.pdf");
  const full = form.getTextField("পূর্ণ নাম");
  expect(full.isRequired()).toBe(true);
  const [a, b, c, d] = full.acroField.getWidgets()[0].dict.lookup(key("Rect"), PDFArray).asArray().map(Number);
  expect(Math.abs(a - 80)).toBeLessThan(3);
  expect(Math.abs(c - a - 200)).toBeLessThan(3);
  expect(d - b).toBeGreaterThan(10);
  expect([form.getTextField("Post code").getMaxLength(), form.getTextField("Post code").isCombed()]).toEqual([4, true]);
  expect(form.getCheckBox("Agree").isChecked()).toBe(false);
  expect(form.getRadioGroup("Size").getOptions()).toEqual(["ছোট", "বড়"]);
  expect(form.getDropdown("Agree 2").getOptions()).toEqual(["Dhaka", "খুলনা"]);
  expect(form.getField("Agree 2").acroField.dict.lookup(key("TU"), PDFHexString).decodeText()).toBe("Where you live");
  const script = form.getField("Day").acroField.dict.lookup(key("AA"), PDFDict).lookup(key("F"), PDFDict).lookup(key("JS"), PDFString).decodeText();
  expect(script).toBe('AFDate_FormatEx("yyyy-mm-dd");');
  expect(form.getField("Signature 1").acroField.dict.lookup(key("FT"))).toBe(key("Sig"));

  // And it can be filled in.
  await open(page, file, "fill-pdf-form");
  await sheet(page).getByRole("radio", { name: "Size: বড়" }).check();
  await sheet(page).getByRole("combobox", { name: "Where you live" }).selectOption("খুলনা");
  await expect(sheet(page).getByRole("textbox", { name: "Day" })).toHaveAttribute("placeholder", "yyyy-mm-dd");
  await act(page, "Save PDF");
  await page.getByRole("dialog").getByRole("button", { name: "Save PDF" }).click();
  await expect(page.getByText("Your filled form is ready")).toBeVisible();
  const filled = (await PDFDocument.load((await download(page, "Download PDF")).bytes)).getForm();
  expect(filled.getRadioGroup("Size").getSelected()).toBe("বড়");
  expect(filled.getDropdown("Agree 2").getSelected()).toEqual(["খুলনা"]);
});

test("changes a form that's already there, and leaves the rest alone", async ({ page }) => {
  const file = await application();
  const before = (await PDFDocument.load(file.buffer)).getForm();
  await open(page, file);
  await select(page, "Text: address");
  await page.keyboard.press("Delete");
  await select(page, "Text: id");
  await page.keyboard.press("Shift+ArrowRight"); // ten points
  await rename(page, "Card number");
  await select(page, "Choice: gender, Male");
  await act(page, "Add choice");
  await rename(page, "Other", "Choice");
  await select(page, "Dropdown: district");
  await act(page, "Settings");
  await settings(page).getByRole("textbox", { name: "Choices" }).fill("Khulna\nBarishal");
  await act(page, "Save settings");

  const { form, file: saved } = await save(page);
  expect(form.getFields().map((field) => field.getName()).sort()).toEqual(["Card number", "agree", "birthday", "district", "full_name", "gender", "languages", "office", "sign"]);
  const rect = (one: typeof form, name: string, place = 0) => one.getField(name).acroField.getWidgets()[place].getRectangle();
  expect(rect(form, "Card number").x - rect(before, "id").x).toBeCloseTo(10, 1);
  expect(rect(form, "office")).toEqual(rect(before, "office"));
  expect(form.getTextField("office").getText()).toBe("For office use");
  expect(form.getTextField("full_name").acroField.getWidgets()).toHaveLength(2);
  expect(form.getRadioGroup("gender").getOptions()).toEqual(["Female", "Male", "Other"]);
  expect(form.getDropdown("district").acroField.dict.lookup(key("Opt"), PDFArray).lookup(0, PDFArray).asArray().map((one) => (one as PDFHexString).decodeText())).toEqual(["D2", "Khulna"]); // keeps the value behind the words
  await open(page, saved, "fill-pdf-form");
  await sheet(page).getByRole("radio", { name: /: Other$/ }).check();
  await expect(sheet(page).getByRole("radio", { name: /: Male$/ })).not.toBeChecked();
});

test("old answers and deleted fields leave no trace", async ({ page }) => {
  const doc = await PDFDocument.create();
  const paper = doc.addPage([400, 300]);
  for (const [i, words] of ["First secret", "Second secret"].entries()) {
    const field = doc.getForm().createTextField(`field ${i + 1}`);
    field.addToPage(paper, { x: 40, y: 200 - i * 50, width: 200, height: 24 });
    field.setText(words);
  }
  const file = { name: "old.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
  const before = await PDFDocument.load(file.buffer);
  expect([contains(before, "First secret"), contains(before, "Second secret")]).toEqual([true, true]);
  await open(page, file, "fill-pdf-form");
  await sheet(page).getByRole("textbox", { name: "field 1" }).fill("New words");
  await act(page, "Save PDF");
  await page.getByRole("dialog").getByRole("button", { name: "Save PDF" }).click();
  await expect(page.getByText("Your filled form is ready")).toBeVisible();
  const { bytes } = await download(page, "Download PDF");
  const filled = await PDFDocument.load(bytes);
  expect([contains(filled, "New words"), contains(filled, "First secret"), contains(filled, "Second secret")]).toEqual([true, false, true]);

  await open(page, { ...file, buffer: bytes });
  await select(page, "Text: field 2");
  await page.keyboard.press("Delete");
  const { doc: made } = await save(page);
  expect([contains(made, "New words"), contains(made, "Second secret")]).toEqual([true, false]);
});

const BLANKS = ["Text: Name", "Date: Date of birth", "Text: Member number", "Choice: Plan, Monthly", "Choice: Plan, Yearly", "Checkbox: Send me the newsletter", "Text: Phone", "Text: Address", "Signature: Signature of member"];
for (const turned of [false, true]) {
  test(`finds the blanks of a flat form${turned ? " on a turned page" : ""}`, async ({ page }) => {
    await open(page, await flatForm({ turned }), "detect-form-fields");
    await expect(page.getByText("Found 9 blanks")).toBeVisible();
    expect(await listed(page)).toEqual(BLANKS);
    await act(page, "Undo"); // all of them at once
    expect(await listed(page)).toEqual([]);
    await act(page, "Redo");
    await select(page, "Choice: Plan, Monthly");
    await act(page, "Add choice"); // goes after the last one, with a circle of its own
    await rename(page, "Never", "Choice");
    const { form, file } = await save(page);
    expect(form.getTextField("Member number").getMaxLength()).toBe(6);
    expect(form.getRadioGroup("Plan").getOptions()).toEqual(["Monthly", "Yearly", "Never"]);
    const circles = form.getRadioGroup("Plan").acroField.getWidgets();
    expect(circles.map(({ dict }) => dict.lookup(key("MK"), PDFDict).has(key("BC")))).toEqual([false, false, true]);
    const along = circles.map((one) => one.getRectangle()[turned ? "y" : "x"]);
    expect(along[2] - along[1]).toBeCloseTo(along[1] - along[0], 0);

    await open(page, file, "fill-pdf-form");
    await sheet(page).getByRole("textbox", { name: "Name" }).fill("Karim Uddin");
    await act(page, "Save PDF");
    await page.getByRole("dialog").getByRole("radio", { name: /^Lock/ }).check();
    await page.getByRole("dialog").getByRole("button", { name: "Save PDF" }).click();
    await expect(page.getByText("Your filled form is ready")).toBeVisible();
    expect((await pageTexts((await download(page, "Download PDF")).bytes))[0]).toContain("Karim Uddin");
  });
}

test("finds blanks without words, and none in an ordinary page", async ({ page }) => {
  await open(page, await flatForm({ words: false }), "detect-form-fields");
  await expect(page.getByText(/^Found \d+ blanks/)).toBeVisible();
  const found = await listed(page);
  expect(found.filter((one) => one!.startsWith("Choice"))).toHaveLength(2);
  expect(found.filter((one) => one!.startsWith("Checkbox"))).toHaveLength(1);
  await act(page, "Find blanks"); // again: nothing is added twice
  await expect(page.getByText("Every blank we found already has a field.")).toBeVisible();
  await open(page, await makePdf("plain.pdf", { pages: 2, width: 300 }), "detect-form-fields");
  await expect(page.getByText(/^No blanks were found\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save PDF" })).toBeDisabled();
});

test("puts a field upright on a turned page", async ({ page }) => {
  await open(page, await flatForm({ turned: true }));
  await wholePage(page);
  await pick(page, "Text");
  await on(page, [[0.5, 0.5], [0.9, 0.56]]);
  await rename(page, "Side");
  const { form, file } = await save(page);
  const { width, height } = form.getTextField("Side").acroField.getWidgets()[0].getRectangle();
  expect(height).toBeGreaterThan(width); // the page is on its side
  expect(form.getTextField("Side").acroField.getWidgets()[0].dict.lookup(key("MK"), PDFDict).lookup(key("R"))!.toString()).toBe("90");
  await open(page, file, "fill-pdf-form");
  const { width: wide, height: high } = (await sheet(page).getByRole("textbox", { name: "Side" }).boundingBox())!;
  expect(wide).toBeGreaterThan(high);
});

test("keeps templates in the browser, and stretches them to fit", async ({ page }) => {
  await open(page, await flatForm(), "detect-form-fields");
  await expect(page.getByText("Found 9 blanks")).toBeVisible();
  await pick(page, "Templates");
  await page.getByRole("textbox", { name: "Save these fields as a template" }).fill("Membership");
  await act(page, "Save template");
  await expect(page.getByText("Template “Membership” is saved in this browser.")).toBeVisible();

  await open(page, await makePdf("plain.pdf", { pages: 1, width: 800 }));
  await pick(page, "Templates");
  await expect(page.getByText("9 fields, 1 page")).toBeVisible();
  await act(page, "Use Membership");
  await expect(page.getByText("Added 9 fields.")).toBeVisible();
  expect(await listed(page)).toEqual(BLANKS);
  const { doc, form } = await save(page);
  const { width } = doc.getPage(0).getSize();
  expect(form.getTextField("Phone").acroField.getWidgets()[0].getRectangle().width / width).toBeCloseTo(248 / 400, 1);

  await open(page, await makePdf("plain.pdf", { pages: 1, width: 300 }));
  await pick(page, "Templates");
  await act(page, "Delete Membership");
  await expect(page.getByText(/^None yet\./)).toBeVisible();
});
