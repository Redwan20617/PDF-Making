import { PDFDocument } from "@cantoo/pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { bandsOf, bodyOf, type Bands, type Body } from "@/lib/body";
import type { Line, Sheet } from "@/lib/editor";
import { under, type Flow } from "@/lib/flow";
import { plain, type Changes, type Layer } from "@/lib/spread";
import { copyPages } from "./copy-pages";
import { openPdf } from "./document";
import { hideFields, readForm } from "./form";
import { readNavigation } from "./navigation";
import { drawPage, MOST_PIXELS, openForDrawing } from "./preview";
import { addPageLike, changeContents, partsOf, picturesOf, type PagePicture } from "./page-pictures";
import { paragraphsOf } from "./paragraphs";
import { readPage, type Fonts, type PageText } from "./read-page";
import { viewOf } from "./stamp";

type Open = Awaited<ReturnType<typeof openForDrawing>>;
/** What a page says and shows, which of its pictures can be changed, and what moves down when one of its lines gets longer. */
export type PageParts = PageText & { own: PagePicture[]; below: (line: Line) => Flow | undefined };
const keyFor = ({ removed = [], pictures = [], pushes = [], share }: Changes) => JSON.stringify([removed.map(([show]) => show), pushes.map(({ by, flow }) => [by, flow.cut, flow.left]), pictures.map(({ n, items }) => [n, items.map(({ x, y, w, h, turn, file, url }) => [x, y, w, h, turn, file && url])]), share && [share.k, share.dressed]]);
const NOTHING = keyFor({});
/** Two pages with the same key look the same. */
export const keyOf = (layers: Layer[]) => layers.map(({ page, changes }) => (keyFor(changes) === NOTHING ? page : `${page} ${keyFor(changes)}`)).join("\n");
export type Editing = Awaited<ReturnType<typeof openForEditing>>;

const shut = (open?: Promise<Pick<Open, "close">>) => void open?.then(({ close }) => close(), () => undefined);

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
  const bands = new Map<number, Promise<Bands | undefined>>();
  /** The latest look of each page that was changed. `drawn` is when nothing draws from it anymore. */
  const changed = new Map<number, { key: string; open: ReturnType<typeof remade>; drawn: Promise<unknown> }>();
  let reading: Promise<Open> | undefined;

  /** The page as it will be saved: made by the same code, then drawn like any other. */
  async function remade(layers: Layer[]) {
    const one = await PDFDocument.create({ updateMetadata: false });
    copyPages(one, doc, layers.map(({ page }) => ({ page })));
    const pages = one.getPages();
    const added = layers[0].changes.share?.k ? addPageLike(one, pages[0]) : undefined; // it has nothing of its own
    for (const [i, { changes }] of layers.entries()) await changeContents(pages[i], changes, added ?? pages[0]);
    const { doc: shown, close } = await openForDrawing(new Blob([(await one.save()) as Uint8Array<ArrayBuffer>]));
    return { doc: shown, close, index: added ? pages.length : 0 };
  }
  const sizeOf = (page: number): [number, number] => {
    const { width, height } = viewOf(doc.getPage(page));
    return [width, height];
  };

  return {
    sizes: doc.getPages().map((_, page) => sizeOf(page)),
    form,
    /** Its links and bookmarks. */
    navigation: () => readNavigation(doc),

    /** Draws a page `pixels` wide, without the text that was taken out of it, and with its pictures where they are now. */
    async draw({ id, page, turn }: Pick<Sheet, "id" | "page" | "turn">, pixels: number, layers = plain({ id, page })) {
      const from = (source: PDFDocumentProxy, index: number) => drawPage(source, index, (width, height) => Math.min(pixels / width, Math.sqrt(MOST_PIXELS / (width * height))), turn);
      const key = keyOf(layers);
      if (page !== null && key === String(page)) return from(shown, page);
      const before = changed.get(id);
      const now = before?.key === key ? before : { key, open: remade(layers), drawn: Promise.resolve() };
      const drawing = now.open.then(({ doc, index }) => from(doc, index));
      now.drawn = Promise.allSettled([now.drawn, drawing]).then(() => undefined);
      changed.set(id, now);
      if (before && before !== now) void before.drawn.then(() => shut(before.open));
      return drawing;
    },

    /** The words on a page. The pixels of pictures are skipped, so that looking through a long file is quick. */
    read(page: number) {
      reading ??= openForDrawing(file, undefined, { maxImageSize: 1 });
      const known = texts.get(page) ?? reading.then(async (open) => readPage(await open.doc.getPage(page + 1), doc, page, fonts, everything ? "everything" : undefined)).then((text): PageParts => {
        const [one, lines] = [doc.getPage(page), paragraphsOf(text)];
        let parts: ReturnType<typeof partsOf> | undefined;
        return { ...text, lines, own: picturesOf(one), below: (line) => under(line, { ...text, lines }, (parts ??= partsOf(one)), sizeOf(page)) };
      });
      texts.set(page, known);
      return known;
    },
    /** What's between the header and the footer of a page. The pages around it tell what those are. */
    async body(page: number): Promise<Body | undefined> {
      const near = await Promise.all([-2, -1, 0, 1, 2].map((step) => {
        const at = page + step;
        if (at < 0 || at >= doc.getPageCount()) return;
        const known = bands.get(at) ?? this.read(at).then((text) => bandsOf(text, partsOf(doc.getPage(at)).parts, sizeOf(at))).catch(() => undefined);
        bands.set(at, known);
        return known;
      }));
      return near[2] && bodyOf(near);
    },

    close() {
      for (const open of [reading, bare, ...[...changed.values()].map((one) => one.open)]) shut(open);
    },
  };
}
