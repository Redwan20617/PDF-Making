import type { Family } from "./editor";
import { addressOf } from "./links";
import { BASE_PATH } from "./site";
import { addFonts, ascentOf, cssFamily, cssFont, loadStyle, type Style } from "./type";

// The browser lays a web page out, and this reads where everything went. Measures are CSS pixels from the top left of the page.
type Rect = { x: number; y: number; w: number; h: number };
type Paint = { /** Letters behind "#". */ color: string; /** How see-through it is, from 0 to 1. */ alpha: number };
/** A path of M, L, C and Z, from the top left of its drawing. */
type Lines = { d: string; fill?: Paint; line?: Paint & { thick: number; dash: number[]; cap: number } };
export type Mark = Rect & { /** What cuts it off, such as a box that hides what doesn't fit. */ clip?: Rect } & (
    | (Paint & { kind: "box"; round: number })
    | (Paint & { kind: "stroke"; thick: number; dash: number; round: number })
    | { kind: "lines"; alpha: number; /** Points of its paths in one CSS pixel. */ per: number; parts: Lines[] }
    | { kind: "picture"; alpha: number; source: CanvasImageSource & { width: number; height: number }; src: string; key: string }
    | (Paint & { kind: "text"; base: number; size: number; style: Style; text: string; spacing: number; /** Letters stand as wide as they are, never closer together or joined. */ plain?: boolean | "unjoined"; /** Degrees to the left, around the start of the text. */ turn?: number })
  );
export type Reading = {
  title: string;
  width: number;
  height: number;
  background?: string;
  marks: Mark[];
  links: (Rect & { to: string })[];
  headings: { y: number; level: number; title: string }[];
  /** Where the names that links point to are. */
  places: Map<string, number>;
  /** Parts from top to bottom that shouldn't be cut in two. `soft` ones may be, when nothing else is possible. */
  whole: { top: number; bottom: number; soft: boolean }[];
  /** Where a new page has to start. */
  breaks: number[];
  /** The rows that every page of a long table starts with. */
  heads: { top: number; bottom: number; end: number }[];
  /** Pictures and styles that are on other websites or in other files. */
  missing: { pictures: number; styles: boolean };
};

const FAMILY: [RegExp, Family][] = [
  [/calibri|carlito|candara|segoe|aptos/, "calibri"],
  [/mono|courier|consol|menlo|code|cousine|fixed/, "mono"],
  [/arial|helvet|sans|verdana|tahoma|trebuchet|roboto|inter|system|ui|arimo|gothic|open|lato|poppins|montserrat|siyam|solaiman|kalpurush|nikosh|siliguri|vrinda/, "sans"],
  [/times|serif|georgia|cambria|garamond|palatino|book|roman|tinos|sutonny/, "serif"],
];
export function familyOf(names: string): Family {
  for (const name of names.toLowerCase().split(",")) for (const [known, family] of FAMILY) if (known.test(name)) return family;
  return "serif"; // what browsers use when a page doesn't say
}

let pen: CanvasRenderingContext2D | undefined;
const paints = new Map<string, Paint>();
function paint(css: string): Paint {
  let known = paints.get(css);
  if (!known) {
    pen ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = "#000";
    pen.fillStyle = css;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    paints.set(css, (known = { color: `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`, alpha: a / 255 }));
  }
  return known;
}
/** One color for a gradient: the middle of its colors. */
function middleColor(css: string) {
  const all = [...css.matchAll(/(rgba?|hsla?|color|oklab|oklch|lab|lch)\([^)]*\)/g)].map(([one]) => paint(one));
  const colors = all.filter(({ alpha }) => alpha > 0);
  if (!/gradient\(/.test(css) || !colors.length) return undefined;
  return { color: mix(...colors.map(({ color }) => color)), alpha: colors.reduce((sum, { alpha }) => sum + alpha, 0) / all.length };
}

const mix = (...colors: string[]) => `#${[1, 3, 5].map((at) => Math.round(colors.reduce((sum, color) => sum + parseInt(color.slice(at, at + 2), 16), 0) / colors.length).toString(16).padStart(2, "0")).join("")}`;

const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
export const asRoman = (count: number) => ROMAN.reduce(([left, done], [value, letters]) => [left % value, done + letters.repeat(Math.floor(left / value))] as [number, string], [Math.max(0, count), ""] as [number, string])[1] || String(count);
function markerOf(type: string, count: number) {
  const signs: Record<string, string> = { disc: "•", circle: "◦", square: "▪", none: "", "disclosure-closed": "", "disclosure-open": "" };
  if (type in signs) return signs[type];
  if (/^"/.test(type)) return type.slice(1, -1).trim();
  let text = String(count);
  if (/roman/.test(type)) text = asRoman(count);
  else if (/alpha|latin/.test(type) && count > 0) for (text = ""; count > 0; count = Math.floor((count - 1) / 26)) text = String.fromCharCode(97 + ((count - 1) % 26)) + text;
  else if (type === "bengali") text = count.toLocaleString("bn-BD", { useGrouping: false });
  else if (type === "decimal-leading-zero") text = text.padStart(2, "0");
  return `${/^upper/.test(type) ? text.toUpperCase() : text}.`;
}

const IMPORTED = /@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;?/i;
const ELSEWHERE = /url\(\s*(?:"(?!data:|#)[^"]*"|'(?!data:|#)[^']*'|(?!["']|data:|#)[^)]*)\s*\)/gi;
/** The page without anything that runs or loads something from elsewhere. */
function clean(html: string) {
  const page = new DOMParser().parseFromString(html, "text/html");
  const all = <T extends Element>(query: string) => [...page.querySelectorAll<T & Element>(query)];
  const elsewhere = (address: string | null) => !!address && !/^(data:|#)/i.test(address.trim());
  const missing = {
    pictures: all("img").filter((one) => elsewhere(one.getAttribute("src"))).length,
    styles: all("link[rel~=stylesheet]").some((one) => elsewhere(one.getAttribute("href"))) || all("style").some((one) => IMPORTED.test(one.textContent!)),
  };
  for (const one of all("script, noscript, iframe, frame, object, embed, base, link, meta[http-equiv], template, source, video, audio")) one.remove();
  for (const one of all("img")) for (const name of ["srcset", "loading", "sizes"]) one.removeAttribute(name);
  for (const name of ["src", "background"]) for (const one of all(`[${name}]`)) if (elsewhere(one.getAttribute(name))) one.removeAttribute(name);
  for (const one of all("style")) one.textContent = one.textContent!.replace(new RegExp(IMPORTED, "gi"), "").replace(ELSEWHERE, 'url("data:,")');
  for (const one of all("[style*='url(' i]")) one.setAttribute("style", one.getAttribute("style")!.replace(ELSEWHERE, 'url("data:,")'));
  for (const one of all("image, use, feImage")) if (elsewhere(one.getAttribute("href") ?? one.getAttribute("xlink:href"))) one.remove(); // parts of drawings
  const rules = page.createElement("meta"); // a second lock, for whatever the lines above miss
  rules.httpEquiv = "Content-Security-Policy";
  rules.content = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src ${location.origin}${BASE_PATH}/fonts/`;
  const base = page.createElement("style");
  base.textContent = "body{margin:0}"; // the page's own styles come later, so they win
  page.head.prepend(rules, base);
  const last = page.createElement("style");
  last.textContent = `*,*::before,*::after{animation:none!important;transition:none!important;text-rendering:geometricPrecision!important;hyphens:manual!important}
    pre{white-space:pre-wrap!important;overflow-wrap:anywhere!important}
    img,svg,canvas{max-width:100%!important}
    [data-added~=before]::before,[data-added~=after]::after{content:none!important}`;
  page.body.append(last);
  return { source: `${page.compatMode === "CSS1Compat" ? "<!doctype html>" : ""}${page.documentElement.outerHTML}`, missing, title: page.title.replace(/\s+/g, " ").trim() };
}

/** Lays out a page `width` wide, and reads it. Nothing in it can run or load anything. `prepare` can change it when its fonts are there. */
export async function readPage(html: string, width: number, height: number, signal?: AbortSignal, prepare?: (page: Document) => void): Promise<Reading> {
  const { source, missing, title } = clean(html);
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin"); // without allow-scripts
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-30000px;top:0;border:0;width:${width}px;height:${height}px;pointer-events:none`;
  frame.srcdoc = source;
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  document.body.append(frame);
  try {
    await loaded;
    const view = frame.contentWindow as Window & typeof globalThis;
    const page = view.document;
    const cut = await settle(view, page, height);
    // Like a browser that prints: what's wider than the paper makes everything smaller, down to half.
    const wide = cut ? 0 : Math.min(width * 2, page.documentElement.scrollWidth);
    if (wide > width + 1) frame.style.width = `${wide}px`;
    prepare?.(page);
    signal?.throwIfAborted();
    return { ...(await read(view, page, Math.max(width, wide), signal)), title, width: Math.max(width, wide), missing };
  } finally {
    frame.remove();
  }
}

/** Gets the page ready for paper: styles for printing, our fonts, and nothing that scrolls. Tells whether the page hides what's too wide for it. */
async function settle(view: Window & typeof globalThis, page: Document, height: number) {
  const printing = (media: MediaList) => void (media.mediaText = media.mediaText.replace(/\bprint\b/g, "all").replace(/\bscreen\b/g, "print"));
  const rulesIn = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof view.CSSMediaRule) printing(rule.media);
      if (rule instanceof view.CSSGroupingRule) rulesIn(rule.cssRules);
    }
  };
  for (const sheet of page.styleSheets) {
    printing(sheet.media);
    rulesIn(sheet.cssRules);
  }

  const roots = [page.documentElement, page.body];
  const cut = roots.some((one) => /hidden|clip/.test(view.getComputedStyle(one).overflowX));
  for (const one of roots) for (const [name, value] of [["overflow", "visible"], ["height", "auto"]]) one.style.setProperty(name, value, "important");
  const elements = [...page.body.querySelectorAll<HTMLElement>("*")];
  const looks = [page.body, ...elements].map((one) => {
    const { fontFamily, fontWeight, fontStyle, lineHeight, position, overflowX, overflowY } = view.getComputedStyle(one);
    return { one, position, lineHeight, scrolls: /auto|scroll/.test(overflowX + overflowY), style: { family: familyOf(fontFamily), bold: Number(fontWeight) >= 600, italic: fontStyle !== "normal" } };
  });
  // Text that styles add becomes text of the page.
  for (const { one } of looks) {
    for (const side of ["before", "after"] as const) {
      const look = view.getComputedStyle(one, `::${side}`);
      const text = look.content.replace(/(url|counters?)\((?:"[^"]*"|[^)"])*\)/g, "").replace(/open-quote/g, '"“"').replace(/close-quote/g, '"”"');
      const adorns = look.content === '""' && look.clipPath === "none" && look.transform === "none" && (paint(look.backgroundColor).alpha > 0 || /^url/.test(look.backgroundImage) || /[1-9]/.test(look.borderWidth));
      const words = [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, part]) => part.replace(/\\(.)/g, "$1")).join("");
      if (!(words.trim() || adorns) || /[\ue000-\uf8ff]/.test(words)) continue; // icons are letters of fonts that we don't have
      const span = page.createElement("span");
      for (const name of look) if (name !== "content") span.style.setProperty(name, look.getPropertyValue(name));
      span.textContent = words;
      span.style.setProperty("font-family", cssFamily(familyOf(look.fontFamily)), "important");
      one.dataset.added = `${one.dataset.added ?? ""} ${side}`;
      if (side === "before") one.prepend(span);
      else one.append(span);
    }
  }
  addFonts(page.fonts, view.FontFace);
  const styles = new Map(looks.map(({ style }) => [JSON.stringify(style), style]));
  const bangla = /[\u0985-\u09e3]/.test(page.body.textContent ?? "");
  for (const { one, position, lineHeight, scrolls, style } of looks) {
    const set = (name: string, value: string) => one.style.setProperty(name, value, "important");
    set("font-family", cssFamily(style.family));
    if (lineHeight === "normal") set("line-height", bangla ? "1.4" : "1.15"); // or a ৳ would make its row higher than the others
    if (position === "fixed") {
      set("position", "absolute");
      if (one.getBoundingClientRect().top > height / 2) set("display", "none"); // a banner at the bottom of the window would cover the text there
    }
    if (position === "sticky") set("position", "static");
    if (scrolls) for (const [name, value] of [["overflow", "visible"], ["height", "auto"], ["max-height", "none"], ["flex-wrap", "wrap"]]) set(name, value);
  }
  const text = /[\u0980-\u09ff]/.test(page.body.textContent ?? "") ? "aক" : "a";
  await Promise.all([...styles.values()].flatMap((style) => [page.fonts.load(cssFont(style, 16), text), loadStyle(style)]));
  await Promise.all([...page.images].map((image) => image.decode().catch(() => undefined)));
  for (const image of page.images) {
    if (image.getBoundingClientRect().height <= height) continue;
    image.style.setProperty("height", `${height}px`, "important");
    image.style.setProperty("width", "auto", "important");
  }
  return cut;
}

type Around = { alpha: number; clip: Rect; lines: (Paint & { kind: "under" | "through" | "over" })[]; /** The shared lines of a table, which go over all its cells. */ grid?: Mark[] };

/** What's drawn first and last, by the rules of CSS: boxes, then what floats, then text, then what was given a place of its own. */
type Layer = { back: Mark[]; /** How many of those are the element's own. */ own: number; floats: Mark[]; front: Mark[]; placed: { z: number; marks: Mark[] }[] };
const newLayer = (): Layer => ({ back: [], own: 0, floats: [], front: [], placed: [] });
function inOrder({ back, own, floats, front, placed }: Layer) {
  const some = (which: (z: number) => boolean) => placed.filter(({ z }) => which(z)).sort((a, b) => a.z - b.z).flatMap(({ marks }) => marks);
  return [...back.slice(0, own), ...some((z) => z < 0), ...back.slice(own), ...floats, ...front, ...some((z) => z >= 0)];
}

/** The same picture, with the words in reading order: what floats or has a place of its own is drawn later, but should be read where it's written. */
function toRead(marks: Mark[], written: Mark[]) {
  const covered = new Set<Mark>();
  const later = new Map<number, Rect[]>(); // what's drawn after, in strips of the page
  for (const mark of marks.toReversed()) {
    const { y, h } = mark;
    const strips = Array.from({ length: Math.floor((y + h) / 200) - Math.floor(y / 200) + 1 }, (_, i) => Math.floor(y / 200) + i);
    if (mark.kind === "text") {
      const middle = { x: mark.x + mark.w / 4, y: y + h / 4, w: mark.w / 2, h: h / 2 };
      const over = (one: Rect) => ((both) => both.w > 0 && both.h > 0)(shared(one, middle));
      if (strips.some((strip) => later.get(strip)?.some(over))) covered.add(mark);
    } else if (mark.kind !== "stroke") {
      for (const strip of strips) {
        if (!later.has(strip)) later.set(strip, []);
        later.get(strip)!.push(mark.clip ? shared(mark, mark.clip) : mark);
      }
    }
  }
  return [...marks.filter((mark) => mark.kind !== "text" || covered.has(mark)), ...written.filter((mark) => !covered.has(mark))];
}

async function read(view: Window & typeof globalThis, page: Document, width: number, signal?: AbortSignal) {
  const top = page.documentElement.getBoundingClientRect().top;
  const links: Reading["links"] = [];
  const headings: Reading["headings"] = [];
  const whole: Reading["whole"] = [];
  const breaks: number[] = [];
  const heads: Reading["heads"] = [];
  const places = new Map<string, number>();
  const written: Mark[] = [];
  const word = page.documentElement.dataset.from === "word"; // where space between rows is under them, and rows of a table can go on on the next page
  const next: Reading["whole"] = []; // what stays with the row that follows it
  const rectOf = ({ left, top: up, width, height }: DOMRect): Rect => ({ x: left, y: up - top, w: width, h: height });
  const range = page.createRange();
  let seen = 0;

  async function visit(one: Element, around: Around, into: Layer) {
    if (++seen % 2000 === 0) {
      await new Promise((resolve) => setTimeout(resolve)); // lets someone cancel
      signal?.throwIfAborted();
    }
    const look = view.getComputedStyle(one);
    // Text that's only for screen readers is cut away completely.
    if (look.display === "none" || /^inset\(50%/.test(look.clipPath) || /^rect\((0|1)px, \1px, \1px, \1px\)/.test(look.clip)) return;
    const placed = look.position !== "static" || look.transform !== "none" || Number(look.opacity) < 1;
    const layer = placed || look.float !== "none" ? newLayer() : into;
    const before = whole.length;
    const box = await draw(one, look, around, layer, layer !== into);
    const turn = Number((one as HTMLElement).dataset?.officeTurn);
    if (turn && placed) for (const mark of layer.front) if (mark.kind === "text") turned(mark, box, turn);
    if (placed) into.placed.push({ z: parseInt(look.zIndex) || 0, marks: inOrder(layer) });
    else if (layer !== into) into.floats = into.floats.concat(inOrder(layer));
    if (look.display === "block" && Number(look.orphans) > 1 && /^(p|li|h\d)$/.test(one.localName)) {
      // A row doesn't stand alone at the start or the end of a page.
      const rows = [...new Map(whole.slice(before).filter(({ soft }) => !soft).map((row) => [Math.round(row.top), row])).values()].sort((a, b) => a.top - b.top);
      if (rows.length > 1) whole.push({ top: rows[0].top, bottom: rows[1].bottom, soft: true }, { top: rows.at(-2)!.top, bottom: rows.at(-1)!.bottom, soft: true });
    }
    if (look.display === "inline" || (word && /^table/.test(look.display)) || !(/[1-9]/.test(look.borderWidth) || paint(look.backgroundColor).alpha > 0 || look.boxShadow !== "none")) return;
    if (box.h < 350) return void whole.push({ top: box.y, bottom: box.y + box.h, soft: true });
    // The edge of a large box stays with the first and last row in it.
    let [first, last] = [Infinity, -Infinity];
    for (let i = before; i < whole.length; i++) if (!whole[i].soft) [first, last] = [Math.min(first, whole[i].bottom), Math.max(last, whole[i].top)];
    if (first < Infinity) whole.push({ top: box.y, bottom: first, soft: true }, { top: last, bottom: box.y + box.h, soft: true });
  }

  async function draw(one: Element, look: CSSStyleDeclaration, around: Around, layer: Layer, starts: boolean): Promise<Rect> {
    const tag = one.localName;
    const box = rectOf(one.getBoundingClientRect());
    const alpha = around.alpha * Number(look.opacity);
    const shown = look.visibility === "visible" && alpha > 0.01;
    const clip = around.clip;
    const flat = look.display === "inline"; // drawn with the text
    const cutOff = (mark: Mark): Mark[] => {
      const { w, h } = shared(mark, clip);
      return w <= 0 || h <= 0 ? [] : [inside(mark, clip) ? mark : { ...mark, clip: mark.clip ? shared(mark.clip, clip) : clip }];
    };
    const add = (mark: Mark, list = flat ? layer.front : layer.back) => void (shown && list.push(...cutOff(mark)));

    if (one.id) places.set(one.id, box.y);
    if (tag === "a" && one.getAttribute("name")) places.set(one.getAttribute("name")!, box.y);
    if (/^(page|always|left|right|recto|verso)$/.test(look.breakBefore)) breaks.push(box.y);
    if (/^(page|always|left|right|recto|verso)$/.test(look.breakAfter)) breaks.push(box.y + box.h);
    if (/^avoid/.test(look.breakInside) || (look.display === "table-row" && !word)) whole.push({ top: box.y, bottom: box.y + box.h, soft: true });
    const level = /^h([1-6])$/.exec(tag)?.[1];
    if (level && shown) {
      const words = (one.textContent ?? "").replace(/\s+/g, " ").trim();
      if (words) headings.push({ y: box.y, level: Number(level) - 1, title: words });
    }
    if ((level && !word) || /^avoid/.test(look.breakAfter)) next.push({ top: box.y, bottom: box.y + box.h, soft: true });
    if (tag === "thead") {
      const table = one.closest("table")!.getBoundingClientRect();
      heads.push({ top: box.y, bottom: box.y + box.h, end: table.bottom - top });
    }
    if (tag === "a" && one.hasAttribute("href") && shown) {
      const href = one.getAttribute("href")!.trim();
      const to = href.startsWith("#") ? href : /^(https?:|mailto:|tel:)/i.test(href) ? addressOf(href) : undefined;
      if (to && to !== "#") for (const rect of one.getClientRects()) if (rect.width > 1 && rect.height > 1) links.push({ ...rectOf(rect), to });
    }

    // What's behind the contents. A line of text that goes on in the next row has a box in each.
    const boxes = look.display === "inline" ? [...one.getClientRects()].map(rectOf) : [box];
    const joined = look.borderCollapse === "collapse" && /^table-cell$/.test(look.display);
    const grid = tag === "table" ? [] : around.grid;
    for (const part of boxes) {
      const round = Math.min(parseFloat(look.borderTopLeftRadius) * (/%/.test(look.borderTopLeftRadius) ? part.w / 100 : 1) || 0, part.w / 2, part.h / 2);
      const pattern = !/^(auto|cover|contain|100%)/.test(look.backgroundSize);
      for (const [, color, thick, inwards] of look.boxShadow.matchAll(/([a-z]+\([^)]*\)) 0px 0px 0px ([\d.]+)px( inset)?/g)) {
        const ring = paint(color); // styles often use such a shadow as a border
        const out = (inwards ? -0.5 : 0.5) * Number(thick);
        if (Number(thick) && ring.alpha) add({ kind: "stroke", x: part.x - out, y: part.y - out, w: part.w + out * 2, h: part.h + out * 2, thick: Number(thick), dash: 0, round: round && round + out, color: ring.color, alpha: ring.alpha * alpha });
      }
      for (const fill of [paint(look.backgroundColor), pattern ? undefined : middleColor(look.backgroundImage)]) if (fill && fill.alpha > 0 && one !== page.body) add({ ...part, kind: "box", color: fill.color, alpha: fill.alpha * alpha, round });
      const behind = /^url\("(data:[^"]+)"\)$/.exec(look.backgroundImage)?.[1];
      if (behind && shown) await background(behind, part, look, alpha, (mark) => add(mark));
      const sides = (["Top", "Right", "Bottom", "Left"] as const).map((side) => ({ thick: parseFloat(look[`border${side}Width`]), kind: look[`border${side}Style`], ...paint(look[`border${side}Color`]) }));
      sides.forEach((side, i) => {
        if (!/inset|outset|ridge|groove/.test(side.kind)) return;
        const lit = (i === 1 || i === 2) === /inset|groove/.test(side.kind); // as if light fell on it from the top left
        const color = side.color === "#000000" ? "#808080" : side.color;
        side.color = lit ? mix(color, "#ffffff") : color;
      });
      const [first] = sides;
      if (first.thick && round && sides.every((side) => side.thick === first.thick && side.color === first.color && side.kind === first.kind) && !/none|hidden/.test(first.kind)) {
        const half = first.thick / 2;
        add({ kind: "stroke", x: part.x + half, y: part.y + half, w: part.w - first.thick, h: part.h - first.thick, thick: first.thick, dash: /dashed|dotted/.test(first.kind) ? first.thick * (first.kind === "dotted" ? 1 : 3) : 0, round: round - half, color: first.color, alpha: first.alpha * alpha });
        continue;
      }
      sides.forEach(({ thick, kind, color, alpha: strength }, i) => {
        if (!thick || /none|hidden/.test(kind) || !strength) return;
        const across = i % 2 === 0;
        const shift = joined ? thick / 2 : 0; // neighbors share these lines
        const at = [part.y - shift, part.x + part.w - thick + shift, part.y + part.h - thick + shift, part.x - shift][i];
        const [from, length] = across ? [part.x - shift, part.w + shift * 2] : [part.y - shift, part.h + shift * 2];
        const line = (at: number, thick: number, from: number, length: number): Mark => ({ kind: "box", round: 0, color, alpha: strength * alpha, ...(across ? { x: from, y: at, w: length, h: thick } : { x: at, y: from, w: thick, h: length }) });
        const put = (mark: Mark) => add(mark, joined ? grid : undefined);
        if (kind === "double" && thick >= 3) for (const place of [at, at + thick * (2 / 3)]) put(line(place, thick / 3, from, length));
        else if (/dashed|dotted/.test(kind)) {
          const part = thick * (kind === "dotted" ? 1 : 3);
          for (let done = 0; done < length; done += part * 2) put(line(at, thick, from + done, Math.min(part, length - done)));
        } else put(line(at, thick, from, length));
      });
    }

    if (starts) layer.own = layer.back.length;

    if (tag === "svg" && one.hasAttribute("data-office-chart")) {
      add({ kind: "lines", ...box, alpha, per: (one as SVGSVGElement).viewBox.baseVal.width / box.w || 1, parts: [...one.children].map(linesIn) }, layer.front);
      whole.push({ top: box.y, bottom: box.y + box.h, soft: false });
      return box;
    }
    if (tag === "img" || tag === "svg" || tag === "canvas") {
      const image = tag === "svg" ? await drawing(one as SVGSVGElement) : (one as HTMLImageElement);
      if (image?.naturalWidth && shown) {
        const [left, up, right, down] = [look.paddingLeft, look.paddingTop, look.paddingRight, look.paddingBottom].map(parseFloat).map((pad, i) => pad + parseFloat([look.borderLeftWidth, look.borderTopWidth, look.borderRightWidth, look.borderBottomWidth][i]));
        const room = { x: box.x + left, y: box.y + up, w: box.w - left - right, h: box.h - up - down };
        const scale = tag === "svg" || look.objectFit === "fill" ? 0 : { contain: Math.min, cover: Math.max, "scale-down": (a: number, b: number) => Math.min(1, a, b), none: () => 1 }[look.objectFit as "contain"]?.(room.w / image.naturalWidth, room.h / image.naturalHeight);
        const [w, h] = scale ? [image.naturalWidth * scale, image.naturalHeight * scale] : [room.w, room.h];
        const mark: Mark = { kind: "picture", x: room.x + (room.w - w) / 2, y: room.y + (room.h - h) / 2, w, h, alpha, source: image, src: image.src, key: image.src };
        if (scale && (w > room.w + 1 || h > room.h + 1)) layer.front.push({ ...mark, clip: shared(clip, room) });
        else add(mark, layer.front);
        whole.push({ top: box.y, bottom: box.y + box.h, soft: false });
      }
      return box;
    }

    const lines = /^(inline-block|inline-flex|inline-grid|table)$/.test(look.display) || look.float !== "none" || look.position === "absolute" ? [] : [...around.lines];
    for (const [word, kind] of [["underline", "under"], ["line-through", "through"], ["overline", "over"]] as const) if (look.textDecorationLine.includes(word)) lines.push({ kind, ...paint(look.textDecorationColor) });
    const hides = look.overflowX !== "visible" || look.overflowY !== "visible";
    const inner: Around = { alpha, lines, clip: hides ? shared(clip, box) : clip, grid };
    const style: Style = { family: familyOf(look.fontFamily), bold: Number(look.fontWeight) >= 600, italic: look.fontStyle !== "normal" };
    const size = parseFloat(look.fontSize);
    const letters = paint(look.color);
    const hollow = letters.alpha < 0.02 && look.backgroundClip === "text" ? middleColor(look.backgroundImage) : undefined; // letters filled with a gradient
    const ink = hollow ?? letters;
    const spacing = parseFloat(look.letterSpacing) || 0;
    const ascent = Math.round(ascentOf(style, size) * view.devicePixelRatio) / view.devicePixelRatio; // as browsers do, or words of different sizes wouldn't stand on one line

    const write = (text: string, { x, y, w, h }: Rect) => {
      if (!shown || !ink.alpha || !size) return;
      const at = inner.clip;
      const mark: Mark = { kind: "text", x, y, w, h, base: y + ascent, size, style, color: ink.color, alpha: ink.alpha * alpha, text, spacing, plain: look.fontKerning === "none" || (look.fontVariantLigatures === "none" && "unjoined") };
      if (!inside({ x: x + w / 2, y: y + h / 2, w: 0, h: 0 }, at)) return; // hidden
      const spare = Math.max(0, parseFloat(look.lineHeight) - h) || 0; // between the rows
      whole.push({ top: y - (word ? 0 : spare / 2), bottom: y + h + spare / (word ? 1 : 2), soft: false });
      for (const line of lines) {
        const thick = Math.max(0.7, size * 0.06);
        const down = { under: size * 0.1, through: -size * 0.3, over: -ascent }[line.kind];
        layer.front.push({ kind: "box", x, y: y + ascent + down, w, h: thick, color: line.color, alpha: line.alpha * alpha, round: 0 });
      }
      layer.front.push(mark);
      written.push(mark);
    };

    if (look.display === "list-item" && shown) marker(one, look, box, ascent, write, size, style);
    if (/^(input|select|textarea)$/.test(tag)) {
      control(one as HTMLInputElement, box, look, size, write, add, ink);
      return box;
    }
    const closed = tag === "details" && !one.hasAttribute("open");
    for (const child of one.childNodes) {
      if (closed && (child as Element).localName !== "summary") continue;
      if (child instanceof view.Element) await visit(child, inner, layer);
      else if (child instanceof view.Text && shown) words(child, look, spacing, size, style, write);
    }
    if (tag === "table") layer.back = layer.back.concat(grid!);
    return box;
  }

  /** Finds the rows of a text, and writes each in one piece where its spaces have their usual width. */
  function words(node: Text, look: CSSStyleDeclaration, spacing: number, size: number, style: Style, write: (text: string, at: Rect) => void) {
    const text = node.data;
    const change = { uppercase: (word: string) => word.toUpperCase(), lowercase: (word: string) => word.toLowerCase(), capitalize: (word: string) => word.replace(/(?<![\p{L}\p{M}'’])\p{L}/gu, (letter) => letter.toUpperCase()) }[look.textTransform as "uppercase"] ?? ((word: string) => word);
    let row: { text: string; at: Rect; /** How far its spaces are from their usual width, all together. */ off: number } | undefined;
    const done = (more = "") => {
      if (row) write(change(row.text) + more, row.at);
      row = undefined;
    };
    const put = (word: string, at: Rect) => {
      const gap = row ? at.x - row.at.x - row.at.w : 0;
      const off = row ? row.off + gap - blank() : 0;
      if (row && Math.abs(at.y - row.at.y) < 1 && gap > 0 && Math.abs(off) < 0.3) row = { text: `${row.text} ${word}`, at: { ...row.at, w: at.x + at.w - row.at.x }, off };
      else {
        done(" ");
        row = { text: word, at, off: 0 };
      }
    };
    let width: number | undefined;
    const blank = () => (width ??= spaceOf(look, style, size) + spacing);
    for (const { 0: word, index } of text.matchAll(/[^\s\u200b\u00ad]+/g)) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
      if (rects.length < 2) {
        if (rects.length) put(word, rectOf(rects[0]));
        continue;
      }
      // The word goes on in the next row.
      let part: { text: string; at: Rect } | undefined;
      for (const { segment, index: from } of new Intl.Segmenter().segment(word)) {
        range.setStart(node, index + from);
        range.setEnd(node, index + from + segment.length);
        const at = rectOf(range.getBoundingClientRect());
        if (part && Math.abs(at.y - part.at.y) < 1) part = { text: part.text + segment, at: { ...part.at, w: at.x + at.w - part.at.x } };
        else {
          if (part) put(part.text, part.at);
          part = { text: segment, at };
        }
      }
      if (part) put(part.text, part.at);
    }
    done(/\s$/.test(text) ? " " : "");
  }
  const spaces = new Map<string, number>();
  const numbers = new Map<Element, Map<Element, number>>(); // of the items in each list
  function spaceOf(look: CSSStyleDeclaration, style: Style, size: number) {
    const key = `${JSON.stringify(style)} ${size} ${look.wordSpacing}`;
    if (!spaces.has(key)) {
      pen!.font = cssFont(style, 100);
      spaces.set(key, (pen!.measureText(" ").width * size) / 100 + (parseFloat(look.wordSpacing) || 0));
    }
    return spaces.get(key)!;
  }

  function marker(one: Element, look: CSSStyleDeclaration, box: Rect, ascent: number, write: (text: string, at: Rect) => void, size: number, style: Style) {
    const list = one.parentElement!;
    if (!numbers.has(list)) {
      const items = [...list.children].filter((item) => item.localName === "li");
      const back = list.localName === "ol" && list.hasAttribute("reversed");
      let count = list.hasAttribute("start") ? parseInt(list.getAttribute("start")!) || 1 : back ? items.length : 1;
      const all = new Map<Element, number>();
      for (const item of items) {
        if (item.hasAttribute("value")) count = parseInt(item.getAttribute("value")!) || count;
        all.set(item, count);
        count += back ? -1 : 1;
      }
      numbers.set(list, all);
    }
    const count = numbers.get(list)!.get(one) ?? 1;
    const text = markerOf(look.listStyleType, count);
    if (!text) return;
    range.selectNodeContents(one);
    const first = [...range.getClientRects()].find((rect) => rect.width > 0 && rect.height > 0);
    const at = first ? rectOf(first) : box;
    pen!.font = cssFont(style, 100);
    const wide = (pen!.measureText(text).width * size) / 100;
    write(text, { x: Math.min(at.x, box.x + parseFloat(look.paddingLeft) + (look.listStylePosition === "inside" ? 1000 : 0)) - wide - size * 0.45, y: at.y, w: wide, h: ascent * 1.25 });
  }

  /** What someone typed or chose isn't text of the page. */
  function control(one: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, box: Rect, look: CSSStyleDeclaration, size: number, write: (text: string, at: Rect) => void, add: (mark: Mark) => void, ink: Paint) {
    const type = one.localName === "input" ? (one as HTMLInputElement).type : one.localName;
    if (/^(hidden|password|file|range|color|image)$/.test(type)) return;
    if (/^(checkbox|radio)$/.test(type)) {
      const side = Math.min(box.w, box.h) - 2;
      const round = type === "radio" ? side / 2 : 2;
      const at = { x: box.x + 1, y: box.y + 1, w: side, h: side };
      add({ ...at, kind: "stroke", thick: 1, dash: 0, round, color: "#6b7280", alpha: 1 });
      if ((one as HTMLInputElement).checked) add({ x: at.x + side * 0.25, y: at.y + side * 0.25, w: side / 2, h: side / 2, kind: "box", round: round / 2, ...ink });
      return;
    }
    const text = one.localName === "select" ? ((one as HTMLSelectElement).selectedOptions[0]?.text ?? "") : one.value || (one as HTMLInputElement).placeholder;
    const left = box.x + parseFloat(look.paddingLeft) + parseFloat(look.borderLeftWidth);
    const rows = text.split("\n");
    rows.forEach((row, i) => {
      if (!row.trim()) return;
      const high = size * 1.2;
      write(row, { x: left, y: type === "textarea" ? box.y + parseFloat(look.paddingTop) + 1 + i * high : box.y + (box.h - high) / 2, w: Math.max(1, box.w - (left - box.x) * 2), h: high });
    });
  }

  /** A drawing in the page as a picture, with the styles it has there. */
  async function drawing(one: SVGSVGElement) {
    const { width, height } = one.getBoundingClientRect();
    if (width < 1 || height < 1) return undefined;
    const copy = one.cloneNode(true) as SVGSVGElement;
    const copies = [copy, ...copy.querySelectorAll<SVGElement>("*")];
    [one, ...one.querySelectorAll<SVGElement>("*")].forEach((from, i) => {
      const look = view.getComputedStyle(from);
      for (const name of ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "fill-opacity", "stroke-opacity", "opacity", "color", "font-size", "font-weight", "font-family", "text-anchor", "display", "visibility", "stop-color", "stop-opacity"]) copies[i].style.setProperty(name, look.getPropertyValue(name));
    });
    for (const [name, value] of [["position", "static"], ["transform", "none"], ["margin", "0"], ["float", "none"]]) copy.style.setProperty(name, value, "important"); // its place on the page isn't part of the picture
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    if (!copy.hasAttribute("viewBox")) copy.setAttribute("viewBox", `0 0 ${width} ${height}`);
    copy.setAttribute("width", String(width));
    copy.setAttribute("height", String(height));
    return load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`);
  }
  const pictures = new Map<string, Promise<HTMLImageElement | undefined>>();
  function load(src: string) {
    if (!pictures.has(src)) {
      const image = new Image();
      image.src = src;
      pictures.set(src, image.decode().then(() => image, () => undefined));
    }
    return pictures.get(src)!;
  }
  async function background(src: string, part: Rect, look: CSSStyleDeclaration, alpha: number, add: (mark: Mark) => void) {
    const image = await load(src);
    if (!image?.naturalWidth) return;
    const natural = [image.naturalWidth, image.naturalHeight];
    const room = [part.w, part.h];
    const fit = { cover: Math.max, contain: Math.min }[look.backgroundSize as "cover"]?.(part.w / natural[0], part.h / natural[1]);
    const asked = look.backgroundSize.split(" ").map((value, i) => (/%$/.test(value) ? (parseFloat(value) / 100) * room[i] : parseFloat(value)));
    const ratio = natural[0] / natural[1];
    const w = fit ? natural[0] * fit : asked[0] || (asked[1] ? asked[1] * ratio : natural[0]);
    const h = fit ? natural[1] * fit : asked[1] || (asked[0] ? asked[0] / ratio : natural[1]);
    const [x, y] = look.backgroundPosition.split(" ").map((value, i) => (/%$/.test(value) ? (parseFloat(value) / 100) * (room[i] - [w, h][i]) : parseFloat(value) || 0));
    const repeats = [/^repeat(-x)?$/.test(look.backgroundRepeat) || /^repeat /.test(look.backgroundRepeat), /^repeat(-y)?$/.test(look.backgroundRepeat) || / repeat$/.test(look.backgroundRepeat)];
    const steps = (from: number, size: number, all: number, repeat: boolean) => (repeat ? Array.from({ length: Math.ceil(all / size) + 1 }, (_, i) => (((from % size) + size) % size) + (i - 1) * size) : [from]);
    const spots = steps(x, w, part.w, repeats[0]).flatMap((across) => steps(y, h, part.h, repeats[1]).map((down) => [across, down]));
    if (spots.length > 500) return; // shortcut: tiny patterns are left out, draw them as a PDF pattern when someone misses one
    for (const [across, down] of spots) add({ kind: "picture", x: part.x + across, y: part.y + down, w, h, alpha, source: image, src, key: src, clip: part });
  }

  const all = newLayer();
  await visit(page.body, { alpha: 1, lines: [], clip: { x: 0, y: 0, w: width, h: 1e7 } }, all);
  const marks = toRead(inOrder(all), written);
  const rows = whole.filter(({ soft }) => !soft).sort((a, b) => a.top - b.top);
  let row = 0;
  for (const one of next.sort((a, b) => a.bottom - b.bottom)) {
    while (rows[row]?.top < one.bottom - 0.5) row++;
    if (rows[row]) whole.push({ ...one, bottom: rows[row].bottom });
  }
  const behind = [page.documentElement, page.body].map((one) => view.getComputedStyle(one)).map((look) => [paint(look.backgroundColor), middleColor(look.backgroundImage)].find((one) => one && one.alpha > 0)).find(Boolean);
  const height = marks.reduce((most, { y, h, clip }) => Math.max(most, clip ? Math.min(y + h, clip.y + clip.h) : y + h), 0);
  return { marks, links, headings, places, whole, breaks, heads, height, background: behind?.color };
}

/** What a path in a chart looks like. */
function linesIn(one: Element): Lines {
  const said = (name: string) => one.getAttribute(name) ?? "";
  const numbers = (name: string) => said(name).split(" ").map(Number).filter(Number.isFinite);
  const inked = (name: string) => (said(name) && said(name) !== "none" ? { color: paint(said(name)).color, alpha: Number(said(`${name}-opacity`) || 1) || 0 } : undefined);
  const line = inked("stroke");
  return { d: said("d").replace(/[^MLCZ\d.\s-]/g, ""), fill: inked("fill"), line: line && { ...line, thick: numbers("stroke-width")[0] ?? 1, dash: numbers("stroke-dasharray").filter((_, i) => said("stroke-dasharray") && i < 12), cap: ["butt", "round", "square"].indexOf(said("stroke-linecap")) } };
}
/** Turns a text around the middle of its box. `turn` is in degrees, clockwise. */
function turned(mark: Mark & { kind: "text" }, box: Rect, turn: number) {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const [dx, dy] = [mark.x - cx, mark.base - cy];
  Object.assign(mark, { x: cx + dx * cos - dy * sin, base: cy + dx * sin + dy * cos, y: cy - 1, h: 2, turn: -turn });
}

const inside = (one: Rect, all: Rect) => one.x >= all.x - 0.5 && one.y >= all.y - 0.5 && one.x + one.w <= all.x + all.w + 0.5 && one.y + one.h <= all.y + all.h + 0.5;
function shared(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
}
