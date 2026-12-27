import { PDFDict, PDFName, PDFStream, type PDFObject, type PDFPage } from "@cantoo/pdf-lib";

const name = PDFName.of;

/** The values of one list in some resources, such as its fonts. */
export function listed(resources: PDFDict, key: string) {
  const list = resources.lookup(name(key));
  return list instanceof PDFDict ? list.keys().map((one) => list.lookup(one)) : [];
}

/** All resources that a page can draw with: its own, and those of the drawings, patterns and drawn letters in them. */
export function resourcesOf(page: PDFPage) {
  const found = new Set<PDFDict>();
  const queue: (PDFObject | undefined)[] = [page.node.Resources()];
  for (const one of queue) {
    if (!(one instanceof PDFDict) || found.has(one)) continue;
    found.add(one); // before the parts, because a damaged file can go round in a circle
    for (const part of ["XObject", "Pattern", "Font"].flatMap((key) => listed(one, key))) {
      const dict = part instanceof PDFStream ? part.dict : part;
      if (dict instanceof PDFDict) queue.push(dict.lookup(name("Resources")));
    }
  }
  return [...found];
}
