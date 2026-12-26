import { concatTransformationMatrix, degrees, PDFDocument, PDFName, PDFString, rgb, StandardFonts } from "@cantoo/pdf-lib";

const key = PDFName.of;

/** A form with every kind of field, made by another program than ours. */
export async function application({ turn = 0 } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 500]);
  const form = doc.getForm();
  const say = (text: string, y: number, x = 30) => page.drawText(text, { x, y, size: 11, font });
  const at = (y: number, x = 130, width = 200, height = 20) => ({ x, y, width, height, borderWidth: 1, borderColor: rgb(0.4, 0.4, 0.4) });

  say("Full name:", 456);
  const name = form.createTextField("full_name");
  name.enableRequired();
  name.addToPage(page, at(450));
  say("Address:", 420);
  const address = form.createTextField("address");
  address.enableMultiline();
  address.addToPage(page, at(385, 130, 200, 45));
  address.setFontSize(11);
  say("ID number:", 356);
  const id = form.createTextField("id");
  id.setMaxLength(6);
  id.enableCombing();
  id.addToPage(page, at(350, 130, 120));
  say("Birthday:", 326);
  const birthday = form.createTextField("birthday");
  birthday.addToPage(page, at(320, 130, 100));
  birthday.acroField.dict.set(key("AA"), doc.context.obj({ F: { S: "JavaScript", JS: PDFString.of('AFDate_FormatEx("dd/mm/yyyy");') } }));
  say("Gender:", 296);
  const gender = form.createRadioGroup("gender");
  gender.addOptionToPage("Female", page, at(292, 130, 14, 14));
  say("Female", 296, 150);
  gender.addOptionToPage("Male", page, at(292, 210, 14, 14));
  say("Male", 296, 230);
  say("District:", 266);
  const district = form.createDropdown("district");
  district.addOptions(["Dhaka", "Khulna", "Sylhet"]);
  district.addToPage(page, at(260));
  district.acroField.dict.set(key("Opt"), doc.context.obj([["D1", "Dhaka"], ["D2", "Khulna"], ["D3", "Sylhet"]].map((pair) => pair.map((part) => PDFString.of(part)))));
  say("Languages:", 236);
  const languages = form.createOptionList("languages");
  languages.addOptions(["Bangla", "English", "Hindi"]);
  languages.enableMultiselect();
  languages.addToPage(page, at(200, 130, 200, 50));
  say("I agree", 176, 150);
  form.createCheckBox("agree").addToPage(page, at(172, 130, 14, 14));
  say("Office:", 146);
  const office = form.createTextField("office");
  office.setText("For office use");
  office.enableReadOnly();
  office.addToPage(page, at(140));
  say("Full name again:", 116);
  name.addToPage(page, at(110));
  const sign = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", T: PDFString.of("sign"), Rect: [130, 40, 330, 90], F: 4, P: page.ref }));
  page.node.Annots()!.push(sign);
  form.acroForm.Fields()!.push(sign);
  if (turn) page.setRotation(degrees(turn));
  return { name: "application.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

/** A page with blanks printed on it, but no fields. `words` can be left out, as in a scan. Turned, it's stored on its side but still shown upright. */
export async function flatForm({ words = true, turned = false } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage(turned ? [500, 400] : [400, 500]);
  if (turned) {
    page.setRotation(degrees(90));
    page.pushOperators(concatTransformationMatrix(0, 1, -1, 0, 500, 0));
  }
  const say = (text: string, x: number, y: number, letters = 11) => words && page.drawText(text, { x, y, size: letters, font });
  const line = (x: number, y: number, end: number) => page.drawLine({ start: { x, y }, end: { x: end, y }, thickness: 0.8 });
  const box = (x: number, y: number, width: number, height: number) => page.drawRectangle({ x, y, width, height, borderWidth: 0.8, borderColor: rgb(0, 0, 0) });
  say("Club membership", 30, 460, 18);
  line(30, 452, 370); // under the title, so not for writing on
  say("Please fill in every part of this page, and bring it with you to the first meeting.", 30, 432, 8);
  say("Name:", 30, 400);
  line(70, 398, 230);
  say("Date of birth:", 30, 370);
  for (let x = 110; x < 220; x += 3.5) page.drawCircle({ x, y: 369, size: 0.6 }); // dots
  say("Member number:", 30, 340);
  for (let i = 0; i < 6; i++) box(130 + i * 16, 334, 16, 18);
  say("Plan:", 30, 305);
  for (const [i, plan] of ["Monthly", "Yearly"].entries()) {
    page.drawCircle({ x: 90 + i * 90, y: 309, size: 5.5, borderWidth: 0.8, borderColor: rgb(0, 0, 0) });
    say(plan, 102 + i * 90, 305);
  }
  box(30, 270, 10, 10);
  say("Send me the newsletter", 46, 271);
  for (const [row, name] of ["Phone", "Address"].entries()) {
    box(30, 230 - row * 26, 90, 26);
    box(120, 230 - row * 26, 250, 26);
    say(name, 36, 238 - row * 26);
  }
  line(30, 120, 180);
  say("Signature of member", 40, 107, 9);
  return { name: "flat.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}
