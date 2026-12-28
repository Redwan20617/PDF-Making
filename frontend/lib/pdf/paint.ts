import { PDFName, type PDFDocument, type PDFImage, type PDFPage } from "@cantoo/pdf-lib";
import type { Mark } from "@/lib/page-reader";
import { n, rgb } from "./edit";
import { frame } from "./page-text";
import { nameFor } from "./stamp";
import { openTypesetter } from "./typeset";

/** Which part of a reading goes where. Heights are those of the reading, the rest are points. */
type Part = { from: number; to: number; /** Where its left edge and `from` go, from the top left of the page. */ left: number; top: number; scale: number };

/** The commands for a path. */
export const path = (d: string) => d.replace(/([MLCZ])([^MLCZ]*)/g, (_, kind, at) => `${at} ${{ M: "m", L: "l", C: "c", Z: "h" }[kind as "M"]}\n`);

/** Draws what was read from a web page on pages of a PDF. */
export async function openPainter(doc: PDFDocument) {
  const type = await openTypesetter(doc);
  const images = new Map<string, Promise<PDFImage>>();
  const faded = new Map<string, ReturnType<typeof doc.context.register>>();
  let pictured = false;
  /** Makes what follows see-through. */
  const see = (page: PDFPage, alpha: number) => {
    if (alpha >= 0.99) return "";
    const key = alpha.toFixed(2);
    if (!faded.has(key)) faded.set(key, doc.context.register(doc.context.obj({ Type: "ExtGState", ca: Number(key), CA: Number(key) })));
    return `${nameFor(page, "ExtGState", faded.get(key)!)} gs `;
  };

  /** The commands that draw the marks between two heights. What goes on in the next part is cut off. */
  async function part(page: PDFPage, marks: Mark[], { from, to, left, top, scale }: Part) {
    const { width, height } = page.getSize();
    const x = (at: number) => left + at * scale;
    const y = (at: number) => height - top - (at - from) * scale;
    const box = ({ x: across, y: down, w, h }: { x: number; y: number; w: number; h: number }) => [x(across), y(down + h), w * scale, h * scale] as const;
    const middle = ({ y, h }: Mark) => y + h / 2;
    let commands = "";
    for (const mark of marks) {
      if (mark.kind === "text" ? middle(mark) < from || middle(mark) >= to : mark.y >= to - 0.2 || mark.y + mark.h <= from + 0.2) continue;
      const over = mark.kind !== "text" && (mark.y < from - 0.2 || mark.y + mark.h > to + 0.2); // goes on on another page
      const edges = [...(mark.clip ? [box(mark.clip)] : []), ...(over ? [[0, y(to), width, (to - from) * scale] as const] : [])];
      const drawn = await draw(page, mark, box, x, y, scale);
      commands += edges.length ? `q ${edges.map((edge) => `${edge.map(n).join(" ")} re W n`).join(" ")}\n${drawn}Q\n` : drawn;
    }
    return commands;
  }

  async function draw(page: PDFPage, mark: Mark, box: (mark: Mark) => readonly [number, number, number, number], x: (at: number) => number, y: (at: number) => number, scale: number) {
    const alpha = see(page, mark.alpha);
    const through = (drawn: string) => (alpha ? `q ${alpha}${drawn}Q\n` : drawn);
    const [left, low, w, h] = box(mark);
    if (mark.kind === "picture") {
      if (!images.has(mark.key)) images.set(mark.key, embed(doc, mark.src, mark.source, Math.max(w, h)));
      return through(`q ${[w, 0, 0, h, left, low].map(n).join(" ")} cm ${nameFor(page, "XObject", (await images.get(mark.key)!).ref)} Do Q\n`);
    }
    if (mark.kind === "lines") {
      const drawn = mark.parts.map(({ d, fill, line }) => {
        const filled = fill && `${see(page, fill.alpha)}${rgb(fill.color).join(" ")} rg\n${path(d)}f`;
        const lined = line && `${see(page, line.alpha)}${rgb(line.color).join(" ")} RG ${n(line.thick)} w ${Math.max(0, line.cap)} J ${line.dash.length ? `[${line.dash.map(n).join(" ")}] 0 d ` : ""}\n${path(d)}S`;
        return [filled, lined].map((one) => (one ? `q ${one} Q\n` : "")).join("");
      });
      const by = (scale / mark.per).toFixed(5);
      return `q ${by} 0 0 -${by} ${n(left)} ${n(low + h)} cm 1 j\n${drawn.join("")}Q\n`;
    }
    const color = rgb(mark.color).join(" ");
    const round = mark.kind !== "text" ? mark.round * scale : 0;
    const shape = round > 0.3 ? frame(left, low, w, h, round) : `${[left, low, w, h].map(n).join(" ")} re`;
    if (mark.kind === "box") return through(`${color} rg ${shape} f\n`);
    if (mark.kind === "stroke") return through(`${color} RG ${n(mark.thick * scale)} w ${mark.dash ? `[${n(mark.dash * scale)}] 0 d ` : ""}${shape} S${mark.dash ? " [] 0 d" : ""}\n`);
    const [cos, sin] = [Math.cos, Math.sin].map((of) => of(((mark.turn ?? 0) * Math.PI) / 180).toFixed(5));
    const [from, base] = mark.turn ? [0, 0] : [x(mark.x), y(mark.base)];
    const drawn = await type.write(mark.text, { ...mark.style, color: mark.color }, mark.size * scale, from, base, (kind, ref) => nameFor(page, kind, ref), mark.spacing * scale, mark.plain);
    pictured ||= / Do Q$/m.test(drawn);
    return through(mark.turn ? `q ${cos} ${sin} ${-Number(sin)} ${cos} ${n(x(mark.x))} ${n(y(mark.base))} cm ${color} rg\n${drawn}Q\n` : `${color} rg\n${drawn}`);
  }

  /** The name of a picture on a page, and its size in dots. Missing when the browser can't open it. */
  async function image(page: PDFPage, src: string, most: number) {
    const picture = Object.assign(new Image(), { src });
    if (!(await picture.decode().then(() => picture.naturalWidth, () => 0))) return undefined;
    if (!images.has(src)) images.set(src, embed(doc, src, picture, most));
    return { name: nameFor(page, "XObject", (await images.get(src)!).ref), width: picture.naturalWidth, height: picture.naturalHeight };
  }

  return {
    part,
    see,
    image,
    /** Gives a page what was drawn for it. */
    put: (page: PDFPage, commands: string) => page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(commands))),
    finish: () => type.finish(),
    /** Some letters aren't in our fonts, so they were drawn as pictures. */
    get pictured() {
      return pictured;
    },
  };
}

/** Puts a picture in the PDF. A photo goes in as it is, anything else as the browser shows it. */
async function embed(doc: PDFDocument, src: string, source: Mark & { kind: "picture" } extends { source: infer S } ? S : never, most: number) {
  const [, kind, data] = /^data:image\/(png|jpe?g)[^,]*;base64,(.*)$/i.exec(src) ?? [];
  if (kind) {
    try {
      const bytes = Uint8Array.from(atob(decodeURIComponent(data)), (letter) => letter.charCodeAt(0));
      if (/png/i.test(kind)) return await doc.embedPng(bytes);
      if (!new TextDecoder("latin1").decode(bytes.subarray(0, 200)).includes("Exif")) return await doc.embedJpg(bytes); // that note can say how to turn it
    } catch {
      // It isn't what it says. The browser could open it, so its drawing is used.
    }
  }
  const image = source as HTMLImageElement;
  const grow = Math.min(3 * (most / 0.75) / Math.max(image.naturalWidth, image.naturalHeight), src.startsWith("data:image/svg") ? Infinity : 1, 4000 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(image.naturalWidth * grow)), height: Math.max(1, Math.round(image.naturalHeight * grow)) });
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data: dots } = context.getImageData(0, 0, canvas.width, canvas.height);
  let clear = /svg|gif/.test(src.slice(0, 20));
  for (let i = 3; i < dots.length && !clear; i += 4) clear = dots[i] < 255;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, clear ? "image/png" : "image/jpeg", 0.9));
  if (!blob) throw new Error("The picture couldn't be made.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return clear ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}
