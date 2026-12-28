import { PDFDocument } from "@cantoo/pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Draft } from "@/lib/editor";
import { readContents, withoutShows, writeContents } from "./content";
import { copyPages } from "./copy-pages";
import { openPdf } from "./document";
import { hideFields, readForm } from "./form";
import { readNavigation } from "./navigation";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { paragraphsOf } from "./paragraphs";
import { readPage, type Fonts, type PageText } from "./read-page";
import { viewOf } from "./stamp";

type Open = Awaited<ReturnType<typeof openForDrawing>>;
type Removed = Draft["removed"][number] | undefined;
export type Editing = Awaited<ReturnType<typeof openForEditing>>;

const shut = (open?: Promise<Open>) => void open?.then(({ close }) => close(), () => undefined);

/**
 * What the editor needs to know about a PDF. `shown` is the same file, already open for drawing. `forms` reads its form fields and leaves them out of the pictures.
 * `everything` also finds words in form fields and comments, and never splits words whose letters have no exact place.
 */
export async function openForEditing(file: File, shown: PDFDocumentProxy, { forms, everything }: { forms?: boolean; everything?: boolean } = {}) {
  const doc = await openPdf(file);
  const form = forms ? readForm(doc) : undefined;
  let bare: Promise<Open> | undefined;
  if (form?.fields.length) {
    hideFields(doc);
    bare = doc.save().then((bytes) => openForDrawing(new Blob([bytes as Uint8Array<ArrayBuffer>])));
    shown = (await bare).doc;
  }
  const texts = new Map<number, Promise<PageText>>();
  const fonts: Fonts = new Map();
  /** The latest look of each page that lost words. `drawn` is when nothing draws from it anymore. */
  const changed = new Map<number, { key: string; open: Promise<Open>; drawn: Promise<unknown> }>();
  let reading: Promise<Open> | undefined;

  /** The page as it will be saved: made by the same code, then drawn like any other. */
  async function without(page: number, removed: NonNullable<Removed>) {
    const one = await PDFDocument.create({ updateMetadata: false });
    copyPages(one, doc, [{ page }]);
    const sheet = one.getPage(0);
    writeContents(sheet, withoutShows(readContents(sheet), one.context, new Map(removed)));
    return openForDrawing(new Blob([(await one.save()) as Uint8Array<ArrayBuffer>]));
  }

  return {
    sizes: doc.getPages().map((page): [number, number] => {
      const { width, height } = viewOf(page);
      return [width, height];
    }),
    form,
    /** Its links and bookmarks. */
    navigation: () => readNavigation(doc),

    /** Draws a page `pixels` wide, without the text that was taken out of it. */
    async draw(page: number, removed: Removed, turn: number, pixels: number) {
      const from = (source: PDFDocumentProxy, index: number) => drawPage(source, index, (width, height) => Math.min(pixels / width, Math.sqrt(MOST_PIXELS / (width * height))), turn);
      if (!removed?.length) return from(shown, page);
      const key = String(removed.map(([show]) => show));
      const before = changed.get(page);
      const now = before?.key === key ? before : { key, open: without(page, removed), drawn: Promise.resolve() };
      const drawing = now.open.then(({ doc }) => from(doc, 0));
      now.drawn = Promise.allSettled([now.drawn, drawing]).then(() => undefined);
      changed.set(page, now);
      if (before && before !== now) void before.drawn.then(() => shut(before.open));
      return drawing;
    },

    /** The words on a page. Pictures are skipped, so that looking through a long file is quick. */
    read(page: number) {
      reading ??= openForDrawing(file, undefined, { maxImageSize: 1 });
      const known = texts.get(page) ?? reading.then(async (open) => readPage(await open.doc.getPage(page + 1), doc, page, fonts, everything ? "everything" : undefined)).then((text) => ({ ...text, lines: paragraphsOf(text) }));
      texts.set(page, known);
      return known;
    },

    close() {
      for (const open of [reading, bare, ...[...changed.values()].map((one) => one.open)]) shut(open);
    },
  };
}
