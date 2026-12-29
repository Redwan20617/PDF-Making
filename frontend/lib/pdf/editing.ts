import { PDFDocument } from "@cantoo/pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Line } from "@/lib/editor";
import { under, type Flow } from "@/lib/flow";
import { copyPages } from "./copy-pages";
import { openPdf } from "./document";
import { hideFields, readForm } from "./form";
import { readNavigation } from "./navigation";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { changeContents, partsOf, picturesOf, type Changes, type PagePicture } from "./page-pictures";
import { paragraphsOf } from "./paragraphs";
import { readPage, type Fonts, type PageText } from "./read-page";
import { viewOf } from "./stamp";

type Open = Awaited<ReturnType<typeof openForDrawing>>;
/** What a page says and shows, which of its pictures can be changed, and what moves down when one of its lines gets longer. */
export type PageParts = PageText & { own: PagePicture[]; below: (line: Line) => Flow | undefined };
/** Two pages with the same key look the same. */
export const keyOf = ({ removed, pictures, pushes }: Changes) => JSON.stringify([removed?.map(([show]) => show) ?? [], pushes?.map(({ by, flow }) => [by, flow.cut, flow.left]) ?? [], pictures?.map(({ n, items }) => [n, items.map(({ x, y, w, h, turn, file, url }) => [x, y, w, h, turn, file && url])]) ?? []]);
const NOTHING = keyOf({});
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
  const texts = new Map<number, Promise<PageParts>>();
  const fonts: Fonts = new Map();
  /** The latest look of each page that was changed. `drawn` is when nothing draws from it anymore. */
  const changed = new Map<number, { key: string; open: Promise<Open>; drawn: Promise<unknown> }>();
  let reading: Promise<Open> | undefined;

  /** The page as it will be saved: made by the same code, then drawn like any other. */
  async function remade(page: number, changes: Changes) {
    const one = await PDFDocument.create({ updateMetadata: false });
    copyPages(one, doc, [{ page }]);
    await changeContents(one.getPage(0), changes);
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

    /** Draws a page `pixels` wide, without the text that was taken out of it, and with its pictures where they are now. */
    async draw(page: number, changes: Changes, turn: number, pixels: number) {
      const from = (source: PDFDocumentProxy, index: number) => drawPage(source, index, (width, height) => Math.min(pixels / width, Math.sqrt(MOST_PIXELS / (width * height))), turn);
      const key = keyOf(changes);
      if (key === NOTHING) return from(shown, page);
      const before = changed.get(page);
      const now = before?.key === key ? before : { key, open: remade(page, changes), drawn: Promise.resolve() };
      const drawing = now.open.then(({ doc }) => from(doc, 0));
      now.drawn = Promise.allSettled([now.drawn, drawing]).then(() => undefined);
      changed.set(page, now);
      if (before && before !== now) void before.drawn.then(() => shut(before.open));
      return drawing;
    },

    /** The words on a page. The pixels of pictures are skipped, so that looking through a long file is quick. */
    read(page: number) {
      reading ??= openForDrawing(file, undefined, { maxImageSize: 1 });
      const known = texts.get(page) ?? reading.then(async (open) => readPage(await open.doc.getPage(page + 1), doc, page, fonts, everything ? "everything" : undefined)).then((text): PageParts => {
        const [one, lines] = [doc.getPage(page), paragraphsOf(text)];
        const { width, height } = viewOf(one);
        let parts: ReturnType<typeof partsOf> | undefined;
        return { ...text, lines, own: picturesOf(one), below: (line) => under(line, { ...text, lines }, (parts ??= partsOf(one)), [width, height]) };
      });
      texts.set(page, known);
      return known;
    },

    close() {
      for (const open of [reading, bare, ...[...changed.values()].map((one) => one.open)]) shut(open);
    },
  };
}
