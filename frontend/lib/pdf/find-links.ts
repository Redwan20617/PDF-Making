import type { LinkItem } from "@/lib/editor";
import { openPdf, type WorkOptions } from "./document";
import { readNavigation } from "./navigation";
import { openForDrawing } from "./preview";
import { readPage, type Cell, type Fonts } from "./read-page";

/** `page` counts from 1. `written` addresses are only words on the page, so nothing happens when they're clicked. */
export type FoundLink = { page: number; text: string; to: string; written: boolean };

const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>"“”（）【】《》，。、；।]+|\w[\w.+-]*@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?!\w)/gi;
/** The same for "https://www.site.com/" and "site.com". */
const bare = (address: string) => address.toLowerCase().replace(/^(https?:\/\/|mailto:)/, "").replace(/^www\./, "").replace(/\/$/, "");

function wordsUnder(cells: Cell[], { x, y, w, h }: Pick<LinkItem, "x" | "y" | "w" | "h">) {
  let [text, gap] = ["", false];
  for (const { text: letter, box, piece } of cells) {
    const [across, down] = [box.x + box.w / 2, box.y + box.h / 2];
    const inside = piece !== undefined && across > x && across < x + w && down > y && down < y + h;
    if (inside) text += `${gap && text ? " " : ""}${letter}`;
    gap = !inside && (gap || !letter.trim());
  }
  return text.replace(/\s+/g, " ").trim();
}

/** Every link in a PDF, with the words it stands on. */
export async function findLinks(file: File, { signal, onProgress }: WorkOptions = {}): Promise<FoundLink[]> {
  const doc = await openPdf(file);
  const { links } = readNavigation(doc);
  const { doc: shown, close } = await openForDrawing(file, undefined, { maxImageSize: 1 }); // pictures are skipped
  const steps = doc.getPageCount();
  try {
    const found: FoundLink[] = [];
    const fonts: Fonts = new Map();
    for (let step = 0; step < steps; step++) {
      signal?.throwIfAborted();
      onProgress?.({ step, steps, label: `Looking at page ${step + 1} of ${steps}` });
      const page = step + 1;
      const { cells } = await readPage(await shown.getPage(page), doc, step, fonts);
      const here: FoundLink[] = [];
      for (const link of links.filter(({ sheet }) => sheet === page)) {
        const to = !link.goal ? "Does something else, such as opening a file" : "url" in link.goal ? link.goal.url : `Page ${link.goal.page + 1}`;
        const text = wordsUnder(cells, link);
        const last = here.at(-1);
        if (last?.to === to && last.text !== text) last.text = `${last.text} ${text}`.trim(); // one link over two lines
        else if (!last || last.to !== to) here.push({ page, text, to, written: false });
      }
      const known = new Set(here.map(({ to }) => bare(to)));
      for (const [match] of cells.map(({ text }) => text).join("").matchAll(ADDRESS)) {
        const address = match.replace(/[.,;:!?)\]}'’।]+$/, "");
        if (known.has(bare(address))) continue;
        known.add(bare(address));
        here.push({ page, text: address, to: address, written: true });
      }
      found.push(...here);
    }
    return found;
  } finally {
    close();
  }
}
