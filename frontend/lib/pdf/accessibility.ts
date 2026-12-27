import { PDFArray, PDFBool, PDFDict, PDFName, PDFRef, PDFStream, type PDFDocument, type PDFObject, type PDFPage } from "@cantoo/pdf-lib";
import { plural } from "@/lib/format";
import { namePages } from "@/lib/pages";
import { openPdf, type WorkOptions } from "./document";
import { as, get, textOf, widgetsOf } from "./form";
import { listed, resourcesOf } from "./resources";
import { openForDrawing } from "./preview";
import { readPage, type Fonts } from "./read-page";

const key = PDFName.of;
export type Finding = { name: string; state: "good" | "bad" | "look"; about: string; /** A tool of ours that helps. */ tool?: string };

/** Counts the parts of the hidden outline that screen readers follow: headings, pictures, tables. */
function readTags(doc: PDFDocument) {
  const root = get(doc.catalog, "StructTreeRoot", PDFDict);
  const roles = get(root, "RoleMap", PDFDict);
  const count = { parts: 0, headings: 0, figures: 0, undescribed: 0, tables: 0, headless: 0 };
  const seen = new Set<PDFObject>();
  const queue: { part?: PDFObject; table?: { heads: number } }[] = [{ part: root?.get(key("K")) }];
  const tables: { heads: number }[] = [];
  while (queue.length && seen.size < 200_000) {
    const { part, table } = queue.pop()!;
    const value = part instanceof PDFRef ? doc.context.lookup(part) : part;
    if (!value || seen.has(value)) continue;
    if (value instanceof PDFArray) queue.push(...value.asArray().map((one) => ({ part: one, table })));
    if (!(value instanceof PDFDict)) continue;
    seen.add(value);
    let kind = textOf(value.lookup(key("S")));
    if (!kind) continue; // points at something on a page
    for (let i = 0; i < 5 && roles?.has(key(kind)); i++) kind = textOf(roles.lookup(key(kind))) || kind; // a name of the app's own
    count.parts++;
    if (/^(H|H\d+|Title)$/.test(kind)) count.headings++;
    if (kind === "Figure" || kind === "Formula") {
      count.figures++;
      if (!["Alt", "ActualText"].some((name) => textOf(value.lookup(key(name))).trim())) count.undescribed++;
    }
    let inside = table;
    if (kind === "Table") tables.push((inside = { heads: 0 }));
    if (kind === "TH" && inside) inside.heads++;
    queue.push({ part: value.get(key("K")), table: inside });
  }
  return { ...count, tables: tables.length, headless: tables.filter(({ heads }) => !heads).length };
}

const hasPicture = (page: PDFPage) => resourcesOf(page).some((resources) => listed(resources, "XObject").some((one) => one instanceof PDFStream && one.dict.lookup(key("Subtype")) === key("Image")));

const MADE = "The app that made the PDF has to add this. In Word, save it as a PDF with “Document structure tags for accessibility” switched on.";

/** Looks for what makes a PDF hard to use with a screen reader. It can't judge everything: see `BY_HAND`. */
export async function checkAccess(file: File, { signal, onProgress }: WorkOptions = {}): Promise<Finding[]> {
  const doc = await openPdf(file);
  const { doc: shown, close } = await openForDrawing(file, undefined, { maxImageSize: 1 });
  const steps = doc.getPageCount();
  const [scans, wrong]: number[][] = [[], []];
  try {
    const fonts: Fonts = new Map();
    for (let step = 0; step < steps; step++) {
      signal?.throwIfAborted();
      onProgress?.({ step, steps, label: `Looking at page ${step + 1} of ${steps}` });
      const { cells, unclear } = await readPage(await shown.getPage(step + 1), doc, step, fonts);
      if (unclear === "wrong") wrong.push(step);
      if (hasPicture(doc.getPage(step)) && !cells.some(({ text }) => text.trim())) scans.push(step);
    }
  } finally {
    close();
  }

  const { catalog } = doc;
  const tags = readTags(doc);
  const tagged = tags.parts > 0 && as(get(catalog, "MarkInfo", PDFDict)?.lookup(key("Marked")), PDFBool)?.asBoolean() !== false;
  const language = textOf(catalog.lookup(key("Lang"))).trim();
  const title = doc.getTitle()?.trim();
  const shownTitle = as(get(catalog, "ViewerPreferences", PDFDict)?.lookup(key("DisplayDocTitle")), PDFBool)?.asBoolean() === true;
  const pictures = doc.getPages().some(hasPicture);
  const fields = widgetsOf(doc);
  const nameless = new Set(fields.filter(({ all }) => !all.some((dict) => textOf(dict.lookup(key("TU"))).trim())).map(({ name }) => name));
  const unordered = doc.getPages().flatMap(({ node }, page) => (node.Annots()?.size() && node.lookup(key("Tabs")) !== key("S") ? [page] : []));

  const findings: Finding[] = [];
  const say = (name: string, state: Finding["state"], about: string, tool?: string) => findings.push({ name, state, about, tool });

  if (scans.length) say("Real text", "bad", `${capital(namePages(scans))} ${scans.length === 1 ? "is a picture" : "are pictures"} without text. A screen reader says nothing there.`, "ocr-pdf");
  else say("Real text", "good", "Every page with pictures also has text, so it can be read aloud.");
  if (wrong.length) say("Right letters", "bad", `${capital(namePages(wrong))} ${wrong.length === 1 ? "stores" : "store"} other letters than ${wrong.length === 1 ? "it shows" : "they show"}, as old Bangla fonts do. It's read aloud as nonsense.`, "bangla-ocr");
  if (tagged) say("Hidden outline (tags)", "good", `The file says what's a heading, a paragraph or a table. It has ${plural(tags.parts, "tag")}.`);
  else say("Hidden outline (tags)", "bad", `The file doesn't say what's a heading, a paragraph or a table, so a screen reader has to guess the order. ${MADE}`);
  if (language) say("Language", "good", `The file says that its language is “${language}”, so a screen reader picks the right voice.`);
  else say("Language", "bad", "The file doesn't say which language it's in. A screen reader may read Bangla with an English voice. Set the language in the app that made it, then save the PDF again.");
  if (title && shownTitle) say("Title", "good", `Readers show the title “${title}”.`);
  else say("Title", title ? "look" : "bad", title ? `It has the title “${title}”, but asks readers to show the file name instead.` : "It has no title, so a screen reader says the file name instead. Add a title in the app that made it, then save the PDF again.");
  if (tagged && tags.figures) {
    if (tags.undescribed) say("Pictures", "bad", `${plural(tags.undescribed, "picture")} of ${tags.figures} ${tags.undescribed === 1 ? "has" : "have"} no description. In Word, right-click a picture and choose Alt Text.`);
    else say("Pictures", "good", `${tags.figures === 1 ? "The picture has a description" : `All ${tags.figures} pictures have a description`}. Check that ${tags.figures === 1 ? "it says" : "they say"} what matters.`);
  } else if (pictures && !scans.length) say("Pictures", tagged ? "look" : "bad", tagged ? "The file has pictures, but none of them is marked as one. That's right only if they're decoration." : "The file has pictures, and without tags they can't have a description.");
  if (tagged && steps > 2) say("Headings", tags.headings ? "good" : "bad", tags.headings ? `It has ${plural(tags.headings, "heading")} to jump to.` : `It has ${steps} pages but no headings, so a listener can't jump to a part. Use heading styles in the app that made it.`);
  if (tags.tables) say("Tables", tags.headless ? "bad" : "good", tags.headless ? `${plural(tags.headless, "table")} of ${tags.tables} ${tags.headless === 1 ? "has" : "have"} no header cells, so numbers are read without the name of their column.` : `${tags.tables === 1 ? "The table has" : `All ${tags.tables} tables have`} header cells.`);
  if (fields.length) say("Form fields", nameless.size ? "bad" : "good", nameless.size ? `${plural(nameless.size, "field")} ${nameless.size === 1 ? "has" : "have"} no description, so a screen reader can't say what to fill in.` : "Every field says what to fill in.", nameless.size ? "create-pdf-form" : undefined);
  if (unordered.length && tagged) say("Tab key", "look", `On ${namePages(unordered)}, the Tab key may jump between links and fields in another order than you'd read them.`);
  if (steps > 20) say("Bookmarks", catalog.has(key("Outlines")) ? "good" : "look", catalog.has(key("Outlines")) ? "It has bookmarks for finding a part." : `It has ${steps} pages but no bookmarks.`, catalog.has(key("Outlines")) ? undefined : "pdf-links-and-bookmarks");
  return findings;
}
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** What only a person can tell. */
export const BY_HAND = ["Is it read in the right order, also with columns?", "Do colors stand out enough from what's behind them?", "Does anything rely on color alone, such as “the red rows”?", "Do links say where they lead, instead of “click here”?"];
