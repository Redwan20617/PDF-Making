import { PDFDocument, PDFName } from "@cantoo/pdf-lib";

type Options = { pages: number; width: number; form?: boolean; bookmarks?: boolean; password?: string };

/** Builds a real PDF. A distinct page width marks which file each page came from. */
export async function makePdf(name: string, { pages, width, form, bookmarks, password }: Options) {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pages; i++) doc.addPage([width, 400]).drawText(`${name} page ${i}`, { x: 20, y: 350, size: 14 });
  if (form) doc.getForm().createTextField("name").addToPage(doc.getPage(0), { x: 20, y: 200, width: 100, height: 20 });
  if (bookmarks) doc.catalog.set(PDFName.of("Outlines"), doc.context.register(doc.context.obj({ Type: "Outlines", Count: 0 })));
  if (password) doc.encrypt({ userPassword: password, ownerPassword: password });
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

export async function pageWidths(bytes: Uint8Array) {
  return (await PDFDocument.load(bytes)).getPages().map((page) => page.getWidth());
}
