import { BY_SCRIPT, isComplex, isSigns, replaced, rowOf, signOf, standIn } from "./office-fonts";
import { chartIn } from "./office-chart";
import { damaged, openOffice, type Links } from "./office-file";
import { outlineOf, type Outline } from "./office-outlines";
import { PdfError } from "./pdf/error";
import { numberIn } from "./word";
import { mathOf } from "./word-math";
import { colorOf, DASHES, emu, patternOf, themeOf, within, type Paint, type Theme } from "./word-shapes";
import { attrs, kid, kids, safe } from "./word-xml";

// Reads what's on the slides of a PowerPoint file. Lengths are points, from the top left of the slide. Angles are degrees, clockwise.
/** A box, before it's mirrored and then turned around its middle. */
export type At = { x: number; y: number; w: number; h: number; turn: number; flip: [boolean, boolean] };
export type Fill =
  | (Paint & { kind: "color" })
  | { kind: "gradient"; stops: (Paint & { at: number })[]; /** Missing when it goes outwards from `middle`. */ angle?: number; scaled: boolean; middle: number[] }
  | { kind: "picture"; src: string; alpha: number; /** Where the whole picture goes, as shares of the box: left, top, width, height. */ room: number[]; /** Repeats the picture at a share of its own size. */ tile?: number[] };
export type Tip = { kind: string; wide: number; long: number };
export type Line = Paint & { thick: number; /** In widths of the line. */ dash: number[]; cap: number; join: number; tips: (Tip | undefined)[] };
export type Words = { html: string; /** `x` and `y` are its middle. */ x: number; y: number; w: number; h: number; turn: number; anchor: string; /** How far rows that don't wrap can go past its sides. */ over: number };
export type Item = At & { shape?: Outline; fills: Fill[]; line?: Line; words?: Words; to?: string };
export type Slide = { title: string; back?: Fill; items: Item[] };

const RIGHT = Math.PI / 180;
const OVER = 1500;
const n = (value: number) => String(Math.round(value * 100) / 100);
const share = (value: string | undefined, usual = 0) => (value === undefined ? usual : (parseFloat(value) || 0) / (value.endsWith("%") ? 100 : 100000));
const isOn = (value: string | undefined) => /^(1|true|on)$/.test(value ?? "");
const FILLS = ["noFill", "solidFill", "gradFill", "blipFill", "pattFill", "grpFill"];

/** What an element says about text: its attributes, and the elements in it. */
type Look = { said: Record<string, string>; parts: Record<string, Element> };
const SAME: Record<string, string> = {
  ...Object.fromEntries(FILLS.map((name) => [name, "fill"])),
  buNone: "bullet", buAutoNum: "bullet", buChar: "bullet", buBlip: "bullet", buClrTx: "buClr", buSzTx: "buSz", buSzPct: "buSz", buSzPts: "buSz", buFontTx: "buFont",
  noAutofit: "fit", normAutofit: "fit", spAutoFit: "fit",
};
function lookOf(one: Element | undefined): Look {
  const look: Look = { said: attrs(one), parts: {} };
  for (const part of one?.children ?? []) {
    if (/^(latin|cs)$/.test(part.localName)) look.said[part.localName] = attrs(part).typeface;
    else look.parts[SAME[part.localName] ?? part.localName] = part;
  }
  return look;
}
/** The first ones win. */
const merge = (looks: Look[]): Look => {
  const all = looks.toReversed();
  return { said: Object.assign({}, ...all.map(({ said }) => said)), parts: Object.assign({}, ...all.map(({ parts }) => parts)) };
};
/** A place where text gets its look from: a list with a style for each level, or one look for all of them. */
type Style = { list?: Element; look?: Look };

/** The table styles that PowerPoint knows without writing them in the file. The first is what new tables get. */
const MEDIUM = ["{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}", "{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}", "{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}", "{00A15C55-8517-42AA-B614-E9B94910E393}", "{7DF18680-E054-41AD-8BC1-D1AEF772440D}", "{93296810-A885-4BE3-A3E7-6D5BEEA58F35}"];
const GRID = "{5940675A-B579-460E-94D1-54222C63F5DA}";
function usualTable(id: string) {
  const accent = id === "{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}" ? "dk1" : `accent${MEDIUM.indexOf(id) + 1}`;
  if (accent === "accent0" && id !== GRID) return undefined;
  const ink = (color: string, tint = 100) => `<fill><solidFill><schemeClr val="${color}"><tint val="${tint * 1000}"/></schemeClr></solidFill></fill>`;
  const line = (side: string, color: string, wide = 12700) => `<${side}><ln w="${wide}"><solidFill><schemeClr val="${color}"/></solidFill></ln></${side}>`;
  const sides = (color: string) => ["left", "right", "top", "bottom", "insideH", "insideV"].map((side) => line(side, color)).join("");
  const strong = (edge: string) => `<tcTxStyle b="on"><schemeClr val="lt1"/></tcTxStyle><tcStyle><tcBdr>${edge}</tcBdr>${ink(accent)}</tcStyle>`;
  const text = id === GRID
    ? `<tblStyle><wholeTbl><tcTxStyle><schemeClr val="tx1"/></tcTxStyle><tcStyle><tcBdr>${sides("tx1")}</tcBdr></tcStyle></wholeTbl></tblStyle>`
    : `<tblStyle><wholeTbl><tcTxStyle><schemeClr val="dk1"/></tcTxStyle><tcStyle><tcBdr>${sides("lt1")}</tcBdr>${ink(accent, 20)}</tcStyle></wholeTbl><band1H><tcStyle>${ink(accent, 40)}</tcStyle></band1H><band1V><tcStyle>${ink(accent, 40)}</tcStyle></band1V><lastCol>${strong("")}</lastCol><firstCol>${strong("")}</firstCol><lastRow>${strong(line("top", "lt1", 38100))}</lastRow><firstRow>${strong(line("bottom", "lt1", 38100))}</firstRow></tblStyle>`;
  return new DOMParser().parseFromString(text, "text/xml").documentElement;
}

/** Which kinds of placeholders take their look from the same one. */
const familyOf = (type = "obj") => ({ title: "title", ctrTitle: "title", dt: "dt", ftr: "ftr", sldNum: "sldNum", hdr: "hdr" })[type as "title"] ?? "body";
const holderIn = (one: Element) => kid(kid([...one.children].find(({ localName }) => /^nv/.test(localName)), "nvPr"), "ph");

/** One slide, with the layout and the master below it. */
type Part = { root: Element; links: Links };
type Sheet = { parts: Part[]; theme: Theme; styles: Part | undefined; /** Its page in the PDF. */ page: number; /** What slide numbers say. */ number: number };
/** Where a shape is: which part it's in, how to get from its group to the slide, and what its group is filled with. */
type Where = Sheet & { links: Links; into: (at: At) => At; group?: Fill | null; holders: boolean };

export async function openPowerPoint(file: File) {
  const office = await openOffice(file, "PowerPoint");
  const { xml, linksOf, partOf, main, links, pictureAt, title } = office;
  const root = xml(main);
  if (root?.localName !== "presentation") throw damaged("PowerPoint");
  const { cx, cy } = attrs(kid(root, "sldSz"));
  const [width, height] = [emu(cx) || 720, emu(cy) || 540];
  const missing = { pictures: 0, charts: 0 };
  const lost = new Set<string>();
  const fonts = new Set<string>();
  const known = new Map<string, Part | undefined>();
  /** A part of the file, read once. */
  const open = (path: string | undefined) => {
    if (path && !known.has(path)) {
      const root = xml(path);
      known.set(path, root && { root, links: linksOf(path) });
    }
    return known.get(path ?? "");
  };

  const ids = kids(kid(root, "sldIdLst"), "sldId");
  if (!ids.length) throw new PdfError("There's nothing to put in a PDF.");
  const all = ids.flatMap((one) => {
    const path = links.get([...one.attributes].find(({ name, localName }) => localName === "id" && name !== "id")?.value ?? "")?.target;
    const part = open(path);
    return part ? [{ path: path!, part }] : [];
  }).map((one, i) => ({ ...one, place: i })); // hidden slides count in the numbers on slides
  if (!all.length) throw damaged("PowerPoint");
  const seen = all.filter(({ part }) => !/^(0|false)$/.test(attrs(part.root).show ?? "1"));
  const shown = seen.length ? seen : all;
  const first = parseInt(attrs(root).firstSlideNum ?? "1") || 0;
  const tableStyles = new Map(kids(xml(partOf(links, "tableStyles")), "tblStyle").map((one) => [attrs(one).styleId, one]));

  // Colors, pictures and lines
  const withColor = (theme: Theme, paint: Paint | undefined): Theme => (paint ? { ...theme, colors: { ...theme.colors, phClr: paint.color.slice(1) } } : theme);
  function pictureIn(fill: Element | undefined, links: Links): Fill | undefined {
    const blip = kid(fill, "blip");
    const { embed, link } = attrs(blip);
    const src = pictureAt(links, embed);
    if (!src) {
      if (embed || link) lost.add(links.get(embed ?? link)?.target ?? "");
      return undefined;
    }
    const sides = (one: Element | undefined) => ["l", "t", "r", "b"].map((side) => share(attrs(one)[side]));
    const [cut, room, tile] = [sides(kid(fill, "srcRect")), sides(kid(kid(fill, "stretch"), "fillRect")), attrs(kid(fill, "tile"))];
    const [w, h] = [0, 1].map((i) => (1 - room[i] - room[i + 2]) / Math.max(0.01, 1 - cut[i] - cut[i + 2]));
    return { kind: "picture", src, alpha: share(attrs(kid(blip, "alphaModFix")).amt, 1), room: [room[0] - cut[0] * w, room[1] - cut[1] * h, w, h], ...(kid(fill, "tile") && { tile: [share(tile.sx, 1), share(tile.sy, 1)] }) };
  }
  type Colored = { theme: Theme; links: Links; group?: Fill | null };
  function fillOf(one: Element, { theme, links, group }: Colored): Fill | null | undefined {
    if (one.localName === "noFill") return null;
    if (one.localName === "grpFill") return group;
    if (one.localName === "blipFill") return pictureIn(one, links) ?? null;
    if (one.localName === "pattFill") {
      const paint = patternOf(one, theme);
      return paint ? { kind: "color", ...paint } : null;
    }
    if (one.localName === "gradFill") {
      const stops = kids(kid(one, "gsLst"), "gs").flatMap((stop) => {
        const paint = colorOf(stop, theme);
        return paint ? [{ ...paint, at: share(attrs(stop).pos) }] : [];
      }).sort((a, b) => a.at - b.at);
      if (stops.length < 2) return stops[0] ? { kind: "color", ...stops[0] } : null;
      const [lin, path] = [attrs(kid(one, "lin")), kid(one, "path")];
      const [l, t, r, b] = ["l", "t", "r", "b"].map((side) => share(attrs(kid(path, "fillToRect"))[side], path ? 0.5 : 0));
      return { kind: "gradient", stops, angle: path ? undefined : (parseFloat(lin.ang ?? "0") || 0) / 60000, scaled: isOn(lin.scaled), middle: [(l + 1 - r) / 2, (t + 1 - b) / 2] };
    }
    const paint = one.localName === "solidFill" ? colorOf(one, theme) : undefined;
    return paint && { kind: "color", ...paint };
  }
  /** What something is filled with. `null` when it says that it's empty, and missing when it says nothing. */
  const fillIn = (one: Element | undefined, where: Colored) => {
    const said = kids(one, ...FILLS)[0];
    return said && fillOf(said, where);
  };
  /** A fill or a line from the theme, by its number there. */
  function themed(ref: Element | undefined, list: string, { theme, styles }: Sheet) {
    const idx = parseInt(attrs(ref).idx ?? "0") || 0;
    const from = idx > 1000 && list === "fillStyleLst" ? "bgFillStyleLst" : list;
    const one = idx % 1000 ? within(styles?.root, from)?.children[(idx % 1000) - 1] : undefined;
    return one && { one, where: { theme: withColor(theme, colorOf(ref, theme)), links: styles!.links } };
  }
  function lineOf(lines: (Element | undefined)[], ref: Element | undefined, where: Where): Line | undefined {
    const from = themed(ref, "lnStyleLst", where);
    let fill = lines.map((line) => fillIn(line, where)).find((one) => one !== undefined);
    if (fill === undefined && from) fill = fillIn(from.one, from.where);
    if (!fill || fill.kind === "picture") return undefined;
    const every = [...lines, from?.one];
    const said = Object.assign({}, ...every.map(attrs).reverse()) as Record<string, string>;
    const part = (...names: string[]) => every.map((line) => kids(line, ...names)[0]).find(Boolean);
    const dash = part("prstDash", "custDash");
    const tips = ["headEnd", "tailEnd"].map((name) => attrs(part(name))).map(({ type, w, len }) => {
      const size = (value: string | undefined) => ({ sm: 2, lg: 5 })[value as "sm"] ?? 3;
      return type && type !== "none" ? { kind: type, wide: size(w), long: size(len) } : undefined;
    });
    return {
      color: fill.kind === "color" ? fill.color : fill.stops[Math.floor(fill.stops.length / 2)].color,
      alpha: fill.kind === "color" ? fill.alpha : fill.stops[0].alpha,
      thick: said.w === undefined ? 0.75 : emu(said.w),
      dash: dash?.localName === "custDash" ? kids(dash, "ds").map(attrs).flatMap(({ d, sp }) => [share(d), share(sp)]) : (DASHES[attrs(dash).val] ?? []),
      cap: { rnd: 1, sq: 2 }[said.cap] ?? 0,
      join: { miter: 0, bevel: 2 }[part("round", "bevel", "miter")?.localName ?? ""] ?? 1,
      tips,
    };
  }

  // Text
  const classes = new Map<string, string>();
  const classFor = (css: string) => {
    if (!classes.has(css)) classes.set(css, `s${classes.size}`);
    return classes.get(css)!;
  };
  /** Where a link leads: an address, or the number of a slide. */
  function goalOf(one: Element | undefined, { links, page: from }: Where) {
    const { id = "", action = "" } = attrs(one);
    const link = links.get(id);
    const jump = /jump=(\w+)/.exec(action)?.[1];
    const page = jump ? { nextslide: from + 1, previousslide: from - 1, firstslide: 0, lastslide: shown.length - 1 }[jump] : /sldjump/.test(action) ? shown.findIndex(({ path }) => path === link?.target) : undefined;
    if (page !== undefined) return page >= 0 && page < shown.length ? `#slide:${page}` : undefined;
    return link?.outside && !action ? link.target : undefined;
  }

  /** Text as HTML, and where in its box it goes. Missing when there is none. */
  function textOf(body: Element | undefined, styles: Style[], where: Where, { shrink = 1, less = 0, nowrap = false, middle = false } = {}) {
    const { theme, number } = where;
    let some = false;
    const counts: { type: string; count: number }[] = [];
    const fontOf = (name: string | undefined, complex: boolean) => {
      const [, which, script] = /^\+(mj|mn)-(lt|cs)/.exec(name ?? "") ?? [];
      return (which ? theme.fonts[which === "mj" ? "major" : "minor"][script === "cs" ? "cs" : "latin"] : name) || (complex ? "Vrinda" : "Arial");
    };
    const inkOf = ({ parts }: Look): string => {
      const fill = parts.fill && (/Fill$/.test(parts.fill.localName) ? fillOf(parts.fill, where) : { kind: "color" as const, ...(colorOf(parts.fill, theme) ?? { color: "#000000", alpha: 1 }) });
      if (fill === null) return kid(parts.ln, "solidFill") ? inkOf({ said: {}, parts: { fill: kid(parts.ln, "solidFill")! } }) : "transparent";
      const { color, alpha } = !fill || fill.kind === "picture" ? { color: "#000000", alpha: 1 } : fill.kind === "color" ? fill : fill.stops[Math.floor(fill.stops.length / 2)];
      return alpha < 1 ? `rgb(${[1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).join(" ")} / ${alpha})` : color;
    };
    const sizeOf = ({ said }: Look) => ((parseFloat(said.sz ?? "1800") || 1800) / 100) * shrink;
    type Rows = { pct?: number; pts?: number };
    const highOf = (font: string, complex: boolean, size: number, { pct = 1, pts }: Rows) => pts ?? pct * rowOf(font, complex) * size;
    function cssOf(look: Look, complex: boolean, rows: Rows, small = false) {
      const { said, parts } = look;
      const font = standIn(fontOf(complex ? (said.cs ?? "+mn-cs") : (said.latin ?? "+mn-lt"), complex), complex, fonts);
      const full = sizeOf(look);
      const lift = share(said.baseline);
      const linked = !!goalOf(parts.hlinkClick, where);
      const color = linked && !within(parts.hlinkClick, "hlinkClr") ? `#${/^[\da-f]{6}$/i.exec(theme.colors.hlink ?? "") ?? "0000ff"}` : inkOf(look);
      const under = [((said.u && said.u !== "none") || linked) && "underline", /^(sng|dbl)Strike$/.test(said.strike ?? "") && "line-through"].filter(Boolean).join(" ");
      const behind = colorOf(parts.highlight, theme);
      const kern = said.kern !== undefined && parseFloat(said.kern) > 0 && parseFloat(said.kern) / 100 <= full;
      return [
        `font:${isOn(said.i) ? "italic " : ""}${isOn(said.b) ? 700 : 400} ${n(full * (lift ? 2 / 3 : 1) * (small ? 0.8 : 1))}pt/${lift ? 0 : `${n(highOf(font, complex, full, rows))}pt`} '${font.replace(/['"\\;{}<]/g, "")}',${/serif|times|roman|georgia|garamond|book/i.test(font) && !/sans/i.test(font) ? "serif" : "sans-serif"}`,
        `color:${color}`,
        under && `text-decoration:${under}`,
        behind && `background:${behind.color}`,
        said.spc && parseFloat(said.spc) !== 0 && `letter-spacing:${n(parseFloat(said.spc) / 100)}pt`,
        lift && `vertical-align:${n(lift * full)}pt`,
        /^(all|small)$/.test(said.cap ?? "") && "text-transform:uppercase",
        !complex && (kern ? "font-variant-ligatures:none" : "font-kerning:none;font-variant-ligatures:none"),
      ].filter(Boolean).join(";");
    }
    const write = (text: string, look: Look, rows: Rows, to?: string) =>
      (text.match(BY_SCRIPT) ?? []).map((piece) => {
        const complex = isComplex(piece);
        const font = fontOf(look.said.latin ?? "+mn-lt", false);
        const words = isSigns(font) && !complex ? signOf(font, piece) : piece;
        const parts = look.said.cap === "small" ? (words.match(/\p{Ll}[\p{Ll}\s]*|[^\p{Ll}]+/gu) ?? []) : [words];
        return parts.map((part) => `<span class="${classFor(cssOf(look, complex, rows, look.said.cap === "small" && /^\p{Ll}/u.test(part)))}">${to ? `<a href="${safe(to)}">` : ""}${part.split("\t").map(safe).join('<span class="tab"></span>')}${to ? "</a>" : ""}</span>`).join("");
      }).join("");

    const list = kid(body, "lstStyle");
    const every: Style[] = [...(list ? [{ list }] : []), ...styles];
    const paragraphs = kids(body, "p");
    const html = paragraphs.map((one, i) => {
      const own = kid(one, "pPr");
      const level = Math.min(8, parseInt(attrs(own).lvl ?? "0") || 0);
      const said = every.flatMap(({ list }) => kids(list, `lvl${level + 1}pPr`).concat(kids(list, "defPPr")));
      const para = merge([own, ...said].map(lookOf));
      const base = every.flatMap(({ list, look }) => look ?? kids(list, `lvl${level + 1}pPr`).concat(kids(list, "defPPr")).map((from) => lookOf(kid(from, "defRPr"))));
      const spacing = kid(para.parts.lnSpc, "spcPts") ? { pts: (parseFloat(attrs(kid(para.parts.lnSpc, "spcPts")).val) || 0) / 100 } : { pct: Math.max(0.2, share(attrs(kid(para.parts.lnSpc, "spcPct")).val, 1) - less) };

      const looks: Look[] = [];
      let words = "";
      const run = (part: Element) => {
        const name = part.localName;
        if (name === "AlternateContent") return void [...(kids(part, "Choice").find((one) => attrs(one).Requires === "a14") ?? kid(part, "Fallback"))?.children ?? []].forEach(run);
        const look = merge([lookOf(kid(part, "rPr")), ...base]);
        if (name === "m") {
          words += `<span class="${classFor(cssOf(look, false, spacing))}">${[...part.children].map(mathOf).join("")}</span>`;
          looks.push(look);
          some = true;
        } else if (name === "br") {
          words += `<span class="${classFor(cssOf(look, false, spacing))}"><br></span>`;
          looks.push(look);
        } else if (name === "r" || name === "fld") {
          const text = attrs(part).type === "slidenum" ? String(number) : (kid(part, "t")?.textContent ?? "");
          if (!text) return;
          words += write(text, look, spacing, goalOf(look.parts.hlinkClick, where));
          looks.push(look);
          some ||= !!text.trim();
        }
      };
      [...one.children].forEach(run);
      const start = looks[0] ?? merge([lookOf(kid(one, "endParaRPr")), ...base]);
      if (!looks.length || words.endsWith("<br></span>")) words += `<span class="${classFor(cssOf(looks.length ? start : merge([lookOf(kid(one, "endParaRPr")), ...base]), false, spacing))}"><br></span>`;

      // Bullets and numbers
      const [left, indent] = [emu(para.said.marL), emu(para.said.indent)];
      const { bullet, buFont, buClr, buSz } = para.parts;
      let sign = "";
      if (bullet?.localName === "buAutoNum") {
        const { type = "", startAt } = attrs(bullet);
        counts.length = Math.min(counts.length, level + 1);
        if (looks.length) {
          const from = counts[level]?.type === type ? counts[level].count + 1 : parseInt(startAt ?? "1") || 1;
          counts[level] = { type, count: from };
          const text = numberIn(/^roman/.test(type) ? (/Uc/.test(type) ? "upperRoman" : "lowerRoman") : /^alpha/.test(type) ? (/Uc/.test(type) ? "upperLetter" : "lowerLetter") : "decimal", from);
          sign = /Both$/.test(type) ? `(${text})` : text + (/ParenR$/.test(type) ? ")" : /Plain$|^circle/.test(type) ? "" : ".");
        }
      } else counts.length = Math.min(counts.length, level + (looks.length ? 0 : 1)); // an empty row between two numbers doesn't end the list
      if (bullet?.localName === "buChar") sign = attrs(bullet).char ?? "";
      if (bullet?.localName === "buBlip") sign = "•"; // shortcut: pictures as bullets are dots, draw them when someone misses one
      if (sign && looks.length) {
        const face = buFont?.localName === "buFont" ? attrs(buFont).typeface : undefined;
        const size = buSz?.localName === "buSzPts" ? (parseFloat(attrs(buSz).val) || 0) * shrink : parseFloat(start.said.sz ?? "1800") * (buSz?.localName === "buSzPct" ? share(attrs(buSz).val, 1) : 1);
        const { fill, ln } = start.parts;
        const look: Look = { said: { ...start.said, sz: String(size), u: "none", strike: "", baseline: "0", spc: "0", ...(face && { latin: face, cs: face }) }, parts: { ...(ln && { ln }), ...(buClr?.localName === "buClr" ? { fill: buClr } : fill && { fill }) } };
        sign = `<span class="sign" style="min-width:${n(Math.max(0, -indent))}pt">${write(sign, look, { pts: 0 })}</span>`;
      } else sign = "";

      // Space around it. The first and the last have none outside the text.
      const complex = isComplex(one.textContent ?? "");
      const [size, font] = (looks.length ? looks : [start]).map((look) => [sizeOf(look), fontOf(look.said.latin ?? "+mn-lt", false)] as const).reduce((most, one) => (one[0] > most[0] ? one : most));
      const gap = (which: Element | undefined) => (kid(which, "spcPts") ? (parseFloat(attrs(kid(which, "spcPts")).val) || 0) / 100 : share(attrs(kid(which, "spcPct")).val) * size * 1.2);
      // PowerPoint has all space of a row above its letters, and browsers have half of it below them.
      const [letters, below] = complex ? [1.2, 0] : /calibri|carlito|candara|segoe|aptos/i.test(font) ? [1, 0.019] : [1.117, 0];
      const shift = (highOf(font, complex, size, spacing) - letters * size) / 2 - below * size;
      const algn = para.said.algn ?? "l";
      const align = middle && nowrap ? "center" : { ctr: "center", r: "right", just: "justify", dist: "justify" }[algn] ?? "left";
      const side = nowrap ? { center: `0 -${OVER}pt`, right: `0 0 0 -${OVER}pt` }[align as "center"] ?? `0 -${OVER}pt 0 0` : "0";
      const stops = kids(para.parts.tabLst, "tab").map(attrs).map(({ pos, algn: kind }) => `${n(emu(pos))} ${{ ctr: "center", r: "right", dec: "decimal" }[kind] ?? "left"} none`).join(",");
      return `<div style="margin:${side}"><div class="p" data-left="${n(left)}" data-tabs="${stops}" data-usual="${n(emu(para.said.defTabSz) || 72)}" style="margin:${n(shift)}pt 0 ${n(-shift)}pt;padding:${i ? n(gap(para.parts.spcBef)) : 0}pt ${n(emu(para.said.marR))}pt ${i < paragraphs.length - 1 ? n(gap(para.parts.spcAft)) : 0}pt ${n(left)}pt;text-indent:${n(indent)}pt;text-align:${align}">${sign}${words}</div></div>`;
    }).join("");
    return some ? html : undefined;
  }

  /** Words in a box. `room` is where they can go in it: left, top, right, bottom. */
  function wordsOf(body: Element | undefined, parents: Element[], styles: Style[], { x, y, w, h, turn, flip }: At, room: number[], where: Where): Words | undefined {
    const { said, parts } = merge([kid(body, "bodyPr"), ...parents.map((one) => kid(kid(one, "txBody"), "bodyPr"))].map(lookOf));
    const fit = parts.fit?.localName === "normAutofit" ? attrs(parts.fit) : {};
    const nowrap = said.wrap === "none";
    const html = textOf(body, styles, where, { shrink: share(fit.fontScale, 1), less: share(fit.lnSpcReduction), nowrap, middle: isOn(said.anchorCtr) });
    if (!html) return undefined;
    const pad = (name: string, usual: number) => (said[name] === undefined ? usual : emu(said[name]));
    // A mirror moves the place of the words, but they can still be read. Upside down they're turned.
    const [from, to] = flip[0] !== flip[1] ? [w - room[2], w - room[0]] : [room[0], room[2]];
    const [l, t, r, b] = [from + pad("lIns", 7.2), room[1] + pad("tIns", 3.6), to - pad("rIns", 7.2), room[3] - pad("bIns", 3.6)];
    const own = { vert: 90, eaVert: 90, vert270: -90, mongolianVert: 90, wordArtVert: 90, wordArtVertRtl: 90 }[said.vert ?? ""] ?? 0; // shortcut: letters that stand on each other are turned instead, stack them when someone misses it
    const upright = isOn(said.upright);
    const whole = turn + (flip[1] ? 180 : 0);
    const [dx, dy] = [(l + r) / 2 - w / 2, (t + b) / 2 - h / 2];
    const [cos, sin] = [Math.cos(whole * RIGHT), Math.sin(whole * RIGHT)];
    const lies = own !== 0 !== (upright && Math.abs(sin) > 0.7);
    const [wide, high] = lies ? [b - t, r - l] : [r - l, b - t];
    const columns = parseInt(said.numCol ?? "1") || 1;
    return {
      html: columns > 1 ? `<div style="columns:${columns};column-gap:${n(emu(said.spcCol))}pt;column-fill:auto;height:${n(high)}pt">${html}</div>` : isOn(said.anchorCtr) && !nowrap ? `<div style="width:fit-content;margin:auto">${html}</div>` : html,
      x: x + dx * cos - dy * sin,
      y: y + dx * sin + dy * cos,
      w: Math.max(1, wide),
      h: high,
      turn: (upright ? 0 : whole) + own + (parseFloat(said.rot ?? "0") || 0) / 60000,
      anchor: columns > 1 ? "t" : (said.anchor ?? "t"),
      over: nowrap ? OVER : 0,
    };
  }

  // Tables
  function tableOf(table: Element, where: Where) {
    const flags = kid(table, "tblPr");
    const has = (name: string) => isOn(attrs(flags)[name]);
    const id = kid(flags, "tableStyleId")?.textContent ?? "";
    const style = tableStyles.get(id) ?? usualTable(id);
    const widths = kids(kid(table, "tblGrid"), "gridCol").map((one) => emu(attrs(one).w));
    const rows = kids(table, "tr").map((one) => ({ high: emu(attrs(one).h), cells: kids(one, "tc") }));
    const [down, across] = [rows.length, widths.length];

    /** The parts of the style that a cell belongs to, the most special first, and whether it's at their edges. */
    const partsOf = (row: number, col: number) => {
      const [top, left] = [has("firstRow") ? 1 : 0, has("firstCol") ? 1 : 0];
      const [head, foot, start, end] = [has("firstRow") && row === 0, has("lastRow") && row === down - 1, has("firstCol") && col === 0, has("lastCol") && col === across - 1];
      const whole = { top: row === 0, bottom: row === down - 1, left: col === 0, right: col === across - 1 };
      const inRow = { ...whole, top: true, bottom: true };
      const inCol = { ...whole, left: true, right: true };
      const all: [string, boolean, typeof whole][] = [
        ["nwCell", head && start, whole], ["neCell", head && end, whole], ["swCell", foot && start, whole], ["seCell", foot && end, whole],
        ["firstRow", head, inRow], ["lastRow", foot, inRow], ["firstCol", start, inCol], ["lastCol", end, inCol],
        ["band1V", has("bandCol") && (col - left) % 2 === 0, inCol], ["band2V", has("bandCol") && (col - left) % 2 === 1, inCol],
        ["band1H", has("bandRow") && !head && !foot && (row - top) % 2 === 0, inRow], ["band2H", has("bandRow") && !head && !foot && (row - top) % 2 === 1, inRow],
        ["wholeTbl", true, whole],
      ];
      return all.flatMap(([name, applies, edges]) => (applies && kid(style, name) ? [{ one: kid(style, name)!, edges }] : []));
    };
    type Edge = { own: boolean; line?: Line };
    const sideOf = (row: number, col: number, side: "top" | "right" | "bottom" | "left"): Edge | undefined => {
      const cell = rows[row]?.cells[col];
      if (!cell) return undefined;
      const said = kid(kid(cell, "tcPr"), { top: "lnT", right: "lnR", bottom: "lnB", left: "lnL" }[side]);
      if (kids(said, ...FILLS).length) return { own: true, line: lineOf([said], undefined, where) };
      for (const { one, edges } of partsOf(row, col)) {
        const from = kid(kid(kid(one, "tcStyle"), "tcBdr"), edges[side] ? side : /top|bottom/.test(side) ? "insideH" : "insideV");
        if (from) return { own: false, line: lineOf([kid(from, "ln")], kid(from, "lnRef"), where) };
      }
      return undefined;
    };
    const stronger = (one: Edge | undefined, other: Edge | undefined) => (!one || !other ? (one ?? other) : one.own !== other.own ? (one.own ? one : other) : (other.line?.thick ?? 0) > (one.line?.thick ?? 0) ? other : one)?.line;
    /** Whether a cell next to a joined one is only as long as one row or column, so it draws its own part of the line. */
    const isSmall = (row: number, col: number) => {
      const cell = rows[row]?.cells[col];
      const { gridSpan, rowSpan, hMerge, vMerge } = attrs(cell);
      return !!cell && ![hMerge, vMerge].some(isOn) && parseInt(gridSpan ?? "1") < 2 && parseInt(rowSpan ?? "1") < 2;
    };
    const css = (line: Line | undefined) => (line ? `${n(line.thick)}pt ${line.dash.length ? "dashed" : "solid"} ${line.color}` : "none");

    let some = false;
    const html = rows.map(({ high, cells }, row) => {
      const inside = cells.slice(0, across).map((cell, col) => {
        const { gridSpan, rowSpan, hMerge, vMerge } = attrs(cell);
        if (isOn(hMerge) || isOn(vMerge)) return "";
        const [wide, deep] = [Math.min(across - col, parseInt(gridSpan ?? "1") || 1), Math.min(down - row, parseInt(rowSpan ?? "1") || 1)];
        const own = kid(cell, "tcPr");
        const said = attrs(own);
        const parts = partsOf(row, col);
        let fill = fillIn(own, where);
        for (const { one } of parts) {
          if (fill !== undefined) break;
          const ref = themed(kid(kid(one, "tcStyle"), "fillRef"), "fillStyleLst", where);
          fill = fillIn(kid(kid(one, "tcStyle"), "fill"), where) ?? (ref && fillOf(ref.one, ref.where));
        }
        const paint = fill?.kind === "color" ? fill : fill?.kind === "gradient" ? fill.stops[Math.floor(fill.stops.length / 2)] : undefined; // shortcut: one color for a gradient in a cell, draw it when someone misses it
        const looks = parts.map(({ one }): Style => {
          const text = kid(one, "tcTxStyle");
          const { b, i } = attrs(text);
          return { look: { said: { ...(b && b !== "def" && { b }), ...(i && i !== "def" && { i }) }, parts: colorOf(text, where.theme) ? { fill: text! } : {} } };
        });
        const text = textOf(kid(cell, "txBody"), [...looks, ...usual], where);
        some ||= !!text || !!paint;
        const lines = [stronger(sideOf(row, col, "top"), sideOf(row - 1, col, "bottom")), stronger(sideOf(row, col + wide - 1, "right"), sideOf(row, col + wide, "left")), stronger(sideOf(row + deep - 1, col, "bottom"), sideOf(row + deep, col, "top")), stronger(sideOf(row, col, "left"), sideOf(row, col - 1, "right"))];
        some ||= lines.some(Boolean);
        const beside = (long: number, at: (i: number) => [number, number]) => long > 1 && Array.from({ length: long }, (_, i) => at(i)).every((place) => isSmall(...place));
        if (beside(wide, (i) => [row - 1, col + i])) lines[0] = undefined;
        if (beside(deep, (i) => [row + i, col + wide])) lines[1] = undefined;
        if (beside(wide, (i) => [row + deep, col + i])) lines[2] = undefined;
        if (beside(deep, (i) => [row + i, col - 1])) lines[3] = undefined;
        const pads = [["marT", 3.6], ["marR", 7.2], ["marB", 3.6], ["marL", 7.2]].map(([name, usual], i) => Math.max(0, (said[name] === undefined ? Number(usual) : emu(said[name])) - (lines[i]?.thick ?? 0) / 2));
        return `<td${wide > 1 ? ` colspan="${wide}"` : ""}${deep > 1 ? ` rowspan="${deep}"` : ""} style="padding:${pads.map((pad) => `${n(pad)}pt`).join(" ")};vertical-align:${{ ctr: "middle", b: "bottom" }[said.anchor ?? ""] ?? "top"};${paint ? `background:rgb(${[1, 3, 5].map((at) => parseInt(paint.color.slice(at, at + 2), 16)).join(" ")} / ${paint.alpha});` : ""}${["top", "right", "bottom", "left"].map((side, i) => `border-${side}:${css(lines[i])}`).join(";")}">${text ?? ""}</td>`;
      });
      return `<tr style="height:${n(high)}pt">${inside.join("")}</tr>`;
    });
    const width = widths.reduce((sum, one) => sum + one, 0);
    return some ? { width, html: `<table style="width:${n(width)}pt"><colgroup>${widths.map((one) => `<col style="width:${n(one)}pt">`).join("")}</colgroup>${html.join("")}</table>` } : undefined;
  }

  const defaults = kid(root, "defaultTextStyle");
  const usual: Style[] = defaults ? [{ list: defaults }] : [];

  // Shapes
  const boxOf = (frame: Element | undefined): At | undefined => {
    if (!frame) return undefined;
    const { rot, flipH, flipV } = attrs(frame);
    const [{ x, y }, { cx, cy }] = [attrs(kid(frame, "off")), attrs(kid(frame, "ext"))];
    const [w, h] = [emu(cx), emu(cy)];
    return { x: emu(x) + w / 2, y: emu(y) + h / 2, w, h, turn: (parseFloat(rot ?? "0") || 0) / 60000, flip: [isOn(flipH), isOn(flipV)] };
  };
  /** Takes the box of something in a group to where the group is. */
  function intoGroup(frame: Element | undefined): (at: At) => At {
    const group = boxOf(frame);
    if (!group) return (at) => at;
    const [from, room] = [attrs(kid(frame, "chOff")), attrs(kid(frame, "chExt"))];
    const [across, down] = [group.w / (emu(room.cx) || group.w || 1), group.h / (emu(room.cy) || group.h || 1)];
    return ({ x, y, w, h, turn, flip }) => {
      const lies = Math.abs(Math.sin(turn * RIGHT)) > 0.7072;
      let [dx, dy] = [(x - emu(from.x)) * across - group.w / 2, (y - emu(from.y)) * down - group.h / 2];
      if (group.flip[0]) dx = -dx;
      if (group.flip[1]) dy = -dy;
      const mirrored = group.flip[0] !== group.flip[1];
      const [cos, sin] = [Math.cos(group.turn * RIGHT), Math.sin(group.turn * RIGHT)];
      return { x: group.x + dx * cos - dy * sin, y: group.y + dx * sin + dy * cos, w: w * (lies ? down : across), h: h * (lies ? across : down), turn: (mirrored ? -turn : turn) + group.turn, flip: [flip[0] !== group.flip[0], flip[1] !== group.flip[1]] };
    };
  }

  function chartOf(data: Element | undefined, { x, y, w, h }: At, { links, theme }: Where): Item[] {
    const chart = chartIn(office, links, data, w, h, { app: "PowerPoint", theme, fonts });
    if (!chart) return missing.charts++, [];
    const box: At = { x, y, w, h, turn: 0, flip: [false, false] };
    return [
      ...chart.parts.map(({ d, fill, line }): Item => ({ ...box, shape: { parts: [{ d, whole: true }] }, fills: fill ? [{ kind: "color", ...fill }] : [], line: line && { ...line, join: 1, tips: [] } })),
      ...chart.texts.map((text): Item => ({ ...box, fills: [], words: { ...text, x: x - w / 2 + text.x, y: y - h / 2 + text.y, anchor: "t", over: 2 } })),
    ];
  }
  function itemsOf(list: Element | undefined, where: Where): Item[] {
    return [...(list?.children ?? [])].flatMap((one): Item[] => {
      const name = one.localName;
      if (name === "AlternateContent") {
        const [choice, other] = [kids(one, "Choice"), kid(one, "Fallback")];
        const items = itemsOf(choice.find((one) => /^(a14|p14|v)$/.test(attrs(one).Requires ?? "") && !within(one, "contentPart")) ?? other, where);
        if (!items.length && within(choice[0], "chart") && !within(choice[0], "sp")) missing.charts++;
        return items;
      }
      const about = kid([...one.children].find(({ localName }) => /^nv/.test(localName)), "cNvPr");
      if (isOn(attrs(about).hidden)) return [];
      const to = goalOf(kid(about, "hlinkClick"), where);
      if (name === "grpSp") {
        const said = kid(one, "grpSpPr");
        const into = intoGroup(kid(said, "xfrm"));
        const fill = fillIn(said, where);
        return itemsOf(one, { ...where, into: (at) => where.into(into(at)), group: fill === undefined ? where.group : fill });
      }
      if (name === "graphicFrame") {
        const at = boxOf(kid(one, "xfrm"));
        const data = kid(kid(one, "graphic"), "graphicData");
        const box = at && where.into(at);
        if (!box) return [];
        const table = kid(data, "tbl");
        if (table) {
          const made = tableOf(table, where);
          return made ? [{ ...box, to, fills: [], words: { html: made.html, x: box.x - box.w / 2 + made.width / 2, y: box.y, w: made.width, h: box.h, turn: 0, anchor: "t", over: 0 } }] : [];
        }
        if (/chart/.test(attrs(data).uri ?? "")) return chartOf(data, box, where);
        if (/diagram/.test(attrs(data).uri ?? "")) {
          const info = open(where.links.get(attrs(kid(data, "relIds")).dm)?.target);
          const drawing = open(where.links.get(attrs(within(info?.root, "dataModelExt")).relId)?.target);
          if (!drawing) return missing.charts++, [];
          const into = (inner: At) => where.into({ ...inner, x: inner.x + at.x - at.w / 2, y: inner.y + at.y - at.h / 2 });
          return itemsOf(kid(drawing.root, "spTree"), { ...where, links: drawing.links, into });
        }
        const picture = within(data, "pic"); // what an object from another app looks like
        return picture ? itemsOf(picture.parentElement!, where) : [];
      }
      if (!/^(sp|pic|cxnSp)$/.test(name)) return [];

      // What it doesn't say itself comes from the same placeholder in the layout, and then from the master.
      const holder = holderIn(one);
      if (holder && !where.holders) return [];
      const family = holder && familyOf(attrs(holder).type);
      const parents = holder ? parentsOf(holder, where) : [];
      const said = [one, ...parents].map((from) => kid(from, "spPr"));
      const frame = said.map((from) => kid(from, "xfrm")).find(Boolean);
      const at = boxOf(frame);
      if (!at) return [];
      const box = where.into(at);
      const style = kid(one, "style");
      const body = kid(one, "txBody");
      if (holder && name === "sp" && !body?.textContent?.trim() && !kids(said[0], ...FILLS, "ln").length) return []; // PowerPoint shows these only while someone works on the slide

      const form = said.find((from) => kids(from, "prstGeom", "custGeom").length);
      const shape = outlineOf(form, box.w, box.h);
      let fill = said.map((from) => fillIn(from, where)).find((found) => found !== undefined);
      if (fill === undefined) {
        const from = themed(kid(style, "fillRef"), "fillStyleLst", where);
        fill = from && fillOf(from.one, from.where);
      }
      const picture = name === "pic" ? pictureIn(kid(one, "blipFill"), where.links) : undefined;
      const line = lineOf(said.map((from) => kid(from, "ln")), kid(style, "lnRef"), where);

      const ref = kid(style, "fontRef");
      const looks: Style[] = [
        ...parents.flatMap((from) => kids(kid(from, "txBody"), "lstStyle")).map((list) => ({ list })),
        ...(ref ? [{ look: { said: { latin: attrs(ref).idx === "major" ? "+mj-lt" : "+mn-lt" }, parts: colorOf(ref, where.theme) ? { fill: ref } : {} } }] : []),
        ...kids(kid(where.parts.at(-1)?.root, "txStyles"), family === "title" ? "titleStyle" : family === "body" ? "bodyStyle" : family ? "otherStyle" : "").map((list) => ({ list })),
        ...usual,
      ];
      // SmartArt says where its text goes.
      const apart = boxOf(kid(one, "txXfrm"));
      const place = apart ? where.into(apart) : box;
      const words = body && wordsOf(body, parents, looks, place, (!apart && shape?.text) || [0, 0, place.w, place.h], where);
      const fills = [fill, picture].filter((one) => !!one);
      return fills.length || line || words || to ? [{ ...box, shape, fills, line, words, to }] : [];
    });
  }
  const cached = new Map<Element, { type?: string; idx?: string; one: Element }[]>();
  const holdersOf = ({ root }: Part) => {
    if (!cached.has(root)) cached.set(root, [...root.getElementsByTagNameNS("*", "ph")].map((one) => ({ ...attrs(one), one: one.parentElement!.parentElement!.parentElement! })));
    return cached.get(root)!;
  };
  function parentsOf(holder: Element, { parts }: Where) {
    const { type, idx } = attrs(holder);
    const [, layout, master] = parts;
    const same = (part: Part | undefined, kind = type) => (part ? holdersOf(part).find((one) => (one.type ?? "obj") === (kind ?? "obj")) ?? holdersOf(part).find((one) => familyOf(one.type) === familyOf(kind)) : undefined);
    const own = (idx !== undefined && layout && holdersOf(layout).find((one) => one.idx === idx)) || (idx === undefined || familyOf(type) !== "body" ? same(layout) : undefined);
    return [own, same(master, own?.type ?? type)].flatMap((found) => (found ? [found.one] : []));
  }

  function slideOf({ part, place }: (typeof shown)[number], page: number): Slide {
    const layout = open(partOf(part.links, "slideLayout"));
    const master = layout && open(partOf(layout.links, "slideMaster"));
    const parts = [part, layout, master].filter((one) => !!one);
    const styles = open(partOf(master?.links ?? links, "theme"));
    const plain = themeOf(styles?.root);
    const map = [part, layout].map((from) => within(kid(from?.root, "clrMapOvr"), "overrideClrMapping")).find(Boolean) ?? kid(master?.root, "clrMap");
    const theme = { ...plain, colors: { ...plain.colors, ...Object.fromEntries(Object.entries(attrs(map)).map(([name, to]) => [name, plain.colors[to]])) } };
    const sheet: Sheet = { parts, theme, styles, page, number: first + place };

    let back: Fill | null | undefined;
    for (const from of parts) {
      const said = kid(kid(from.root, "cSld"), "bg");
      if (!said) continue;
      const ref = themed(kid(said, "bgRef"), "fillStyleLst", sheet);
      back = fillIn(kid(said, "bgPr"), { theme, links: from.links }) ?? (ref && fillOf(ref.one, ref.where));
      break;
    }
    // The master is at the bottom. A slide or a layout can hide what's below it.
    const hides = parts.findIndex(({ root }) => /^(0|false)$/.test(attrs(root).showMasterSp ?? "1"));
    const drawn = hides < 0 ? parts : parts.slice(0, hides + 1);
    const items = drawn.toReversed().flatMap((from) => itemsOf(kid(kid(from.root, "cSld"), "spTree"), { ...sheet, links: from.links, into: (at) => at, holders: from === part }));
    const heading = holdersOf(part).find(({ type }) => familyOf(type) === "title");
    const title = kids(kid(heading?.one, "txBody"), "p").map((one) => [...one.getElementsByTagNameNS("*", "*")].map(({ localName, textContent }) => (localName === "t" ? textContent : localName === "br" ? " " : "")).join("")).join(" ").replace(/\s+/g, " ").trim();
    return { title, back: back ?? undefined, items };
  }

  const slides: Slide[] = [];
  return {
    width,
    height,
    title,
    count: shown.length,
    /** Reads the next slide. */
    next: () => void slides.push(slideOf(shown[slides.length], slides.length)),
    slides,
    get css() {
      return `body{margin:0}a{color:inherit;text-decoration:none}img,svg{max-width:none!important}.p{white-space:pre-wrap;overflow-wrap:break-word;font-size:0;line-height:0}.zone{box-sizing:border-box;display:flow-root}.tab,.sign{display:inline-block;text-indent:0;white-space:pre}.tab{height:0;line-height:0;text-align:right;overflow:visible}table{border-collapse:collapse;table-layout:fixed}${[...classes].map(([css, name]) => `.${name}{${css}}`).join("")}`;
    },
    get fonts() {
      return replaced(fonts);
    },
    get missing() {
      return { charts: missing.charts, pictures: lost.size, hidden: all.length - shown.length };
    },
  };
}
