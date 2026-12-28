import { endsOf, outline, outlineOf, type Outline, type Part } from "./office-outlines";
import { attrs, kid, kids, safe, type Spot } from "./word-xml";

// Pictures, boxes, lines and turned words in Word and Excel files, as HTML. Lengths are points.
export type Theme = { fonts: Record<string, { latin: string; cs: string }>; colors: Record<string, string> };
export type Paint = { color: string; alpha: number };
export type Shape = { html: string; w: number; h: number; /** Missing when it stands in the text like a letter. */ spot?: { x: Spot; y: Spot; wrap: "none" | "square" | "top"; behind: boolean; /** Space to the text: top, right, bottom, left. */ around: number[] } };
export type Help = { picture: (id: string | undefined) => string | undefined; chart: (/** Its `graphicData`. */ data: Element | undefined, w: number, h: number) => string; /** The paragraphs in a box, with the color of text that has none. */ text: (content: Element, ink?: string) => string };

/** The number in an attribute. Damaged files have some that no color or place can be worked out from. */
const sane = (value: string | undefined) => Math.max(-1e10, Math.min(1e10, parseFloat(value ?? "") || 0));
export const emu = (value: string | undefined) => sane(value) / 12700;
const n = (value: number) => String(Math.round(value * 100) / 100);
export const within = (one: Element | undefined | null, name: string) => (one ? [...one.getElementsByTagNameNS("*", name)][0] : undefined) as Element | undefined;

export function themeOf(root: Element | undefined): Theme {
  const font = (which: string) => {
    const one = within(root, `${which}Font`);
    return { latin: attrs(kid(one, "latin")).typeface ?? "", cs: attrs(kid(one, "cs")).typeface || (attrs(kids(one, "font").find((font) => attrs(font).script === "Beng")).typeface ?? "") };
  };
  const colors = Object.fromEntries([...(within(root, "clrScheme")?.children ?? [])].flatMap((one) => {
    const { lastClr, val = "" } = attrs(one.firstElementChild);
    return /^[\da-f]{6}$/i.test(lastClr ?? val) ? [[one.localName, lastClr ?? val]] : []; // they go into the styles of a page
  }));
  return { fonts: { major: font("major"), minor: font("minor") }, colors: { ...colors, tx1: colors.dk1, bg1: colors.lt1, tx2: colors.dk2, bg2: colors.lt2 } };
}

let pen: CanvasRenderingContext2D | undefined;
/** The colors that Office knows by name have the names of CSS, some of them shorter. */
function named(name: string) {
  pen ??= document.createElement("canvas").getContext("2d")!;
  pen.fillStyle = "#000000";
  pen.fillStyle = name.replace(/^dk/, "dark").replace(/^lt/, "light").replace(/^med(?!ium)/, "medium");
  return String(pen.fillStyle).slice(1);
}
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const hexOf = (parts: number[]) => `#${parts.map((part) => Math.round(clamp(part) * 255).toString(16).padStart(2, "0")).join("")}`;
const partsOf = (hex: string) => [0, 2, 4].map((at) => (parseInt(hex.slice(at, at + 2), 16) || 0) / 255);
/** A color as light, as the eye doesn't see it: shades are worked out in that. */
const toLight = (part: number) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
const fromLight = (part: number) => (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055);
/** Changes hue (in degrees), saturation or lightness. */
function inHsl(parts: number[], change: (hsl: number[]) => number[]) {
  const [most, least] = [Math.max(...parts), Math.min(...parts)];
  const [r, g, b] = parts;
  const [far, light] = [most - least, (most + least) / 2];
  const hue = !far ? 0 : 60 * (most === r ? ((g - b) / far + 6) % 6 : most === g ? (b - r) / far + 2 : (r - g) / far + 4);
  const [h, s, l] = change([hue, far ? far / (1 - Math.abs(2 * light - 1)) : 0, light]);
  const [wide, at] = [clamp(s) * Math.min(clamp(l), 1 - clamp(l)), (k: number) => (k + (((h % 360) + 360) % 360) / 30) % 12];
  return [0, 8, 4].map((k) => clamp(l) - wide * Math.max(-1, Math.min(at(k) - 3, 9 - at(k), 1)));
}
/** Lighter (up to 1) or darker (down to -1). */
export const lit = (color: string, by: number) => hexOf(partsOf(color.slice(1)).map((part) => (by > 0 ? part + (1 - part) * by : part * (1 + by))));

/** The color in an element such as `solidFill`. */
export function colorOf(one: Element | undefined | null, theme: Theme): Paint | undefined {
  const said = [...(one?.children ?? [])].find(({ localName }) => /Clr$/.test(localName));
  if (!said) return undefined;
  const { val = "", lastClr, r, g, b, hue, sat, lum } = attrs(said);
  const share = (value: string | undefined) => sane(value) / 100000;
  let parts =
    said.localName === "scrgbClr" ? [r, g, b].map((part) => fromLight(share(part)))
    : said.localName === "hslClr" ? inHsl([0, 0, 0], () => [(share(hue) * 100000) / 60000, share(sat), share(lum)])
    : partsOf({ srgbClr: val, sysClr: lastClr, schemeClr: theme.colors[val] }[said.localName as "srgbClr"] ?? (said.localName === "prstClr" ? named(val) : "000000"));
  let alpha = 1;
  for (const change of said.children) {
    const by = share(attrs(change).val);
    const [, what, how] = /^(hue|sat|lum)(Mod|Off)?$/.exec(change.localName) ?? [];
    if (what) {
      const at = ["hue", "sat", "lum"].indexOf(what);
      const amount = what === "hue" && how !== "Mod" ? (by * 100000) / 60000 : by;
      parts = inHsl(parts, (hsl) => hsl.map((part, i) => (i !== at ? part : how === "Mod" ? part * amount : how === "Off" ? part + amount : amount)));
    } else if (change.localName === "alpha") alpha = by;
    else if (change.localName === "alphaMod") alpha *= by;
    else if (change.localName === "alphaOff") alpha += by;
    else if (change.localName === "shade") parts = parts.map((part) => fromLight(toLight(part) * by));
    else if (change.localName === "tint") parts = parts.map((part) => fromLight(toLight(part) * by + 1 - by));
    else if (change.localName === "gray") parts = parts.map(() => parts[0] * 0.3 + parts[1] * 0.59 + parts[2] * 0.11);
  }
  return { color: hexOf(parts), alpha: clamp(alpha) };
}
/** One color for a pattern. */
export function patternOf(one: Element, theme: Theme): Paint | undefined {
  const [front, back] = ["fgClr", "bgClr"].map((name) => colorOf(kid(one, name), theme));
  // shortcut: a pattern is one color in between, draw its dots and lines when someone misses them
  const dense = (parseInt(/^pct(\d+)/.exec(attrs(one).prst ?? "")?.[1] ?? "30") || 30) / 100;
  return front && back && { color: hexOf(partsOf(front.color.slice(1)).map((part, i) => part * dense + partsOf(back.color.slice(1))[i] * (1 - dense))), alpha: back.alpha };
}
export function fillOf(one: Element | undefined | null, theme: Theme) {
  if (kid(one, "solidFill")) return colorOf(kid(one, "solidFill"), theme);
  if (kid(one, "pattFill")) return patternOf(kid(one, "pattFill")!, theme);
  const steps = kids(kid(kid(one, "gradFill"), "gsLst"), "gs");
  return steps.length ? colorOf(steps[Math.floor((steps.length - 1) / 2)], theme) : undefined;
}

/** How long the parts of a dashed line are, in widths of the line. */
export const DASHES: Record<string, number[]> = { dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1] };

type Look = { w: number; h: number; shape?: Outline; fill?: Paint; ink?: Paint; thick: number; dash?: boolean; turn: number; flip: [boolean, boolean]; tips?: [boolean, boolean]; round?: number };
/** Draws a shape. `inside` is the HTML of what's in it. */
function draw({ w, h, shape, fill, ink, thick, dash, turn, flip, tips, round }: Look, inside = "") {
  const straight = shape?.parts.every((part) => part.fill === false) && (w < 0.5 || h < 0.5) && !turn && !tips?.some(Boolean);
  const css = (paint: Paint) => `rgb(${[1, 3, 5].map((at) => parseInt(paint.color.slice(at, at + 2), 16)).join(" ")} / ${paint.alpha})`;
  if (straight) return ink ? `<div style="position:absolute;left:0;top:0;width:${n(Math.max(w, thick))}pt;height:${n(Math.max(h, thick))}pt;background:${css(ink)}"></div>` : "";
  let picture = "";
  let box = "";
  if (shape || turn) {
    const parts: Part[] = shape?.parts ?? [{ d: `M0 0L${n(w)} 0L${n(w)} ${n(h)}L0 ${n(h)}Z` }];
    const size = Math.max(3, thick * 3);
    const tip = (end: { x: number; y: number; way: number } | undefined) => (end ? `<path d="M0 0L${n(-size)} ${n(size / 2)}V${n(-size / 2)}Z" fill="${ink?.color}" transform="translate(${n(end.x)} ${n(end.y)}) rotate(${n(end.way)})"/>` : "");
    const ends = tips?.some(Boolean) ? endsOf(parts.at(-1)!.d) : undefined;
    const more = 6 + thick + (turn ? Math.max(w, h) / 2 : 0);
    const moved = [turn && `rotate(${n(turn)} ${n(w / 2)} ${n(h / 2)})`, flip[0] && `translate(${n(w)} 0) scale(-1 1)`, flip[1] && `translate(0 ${n(h)}) scale(1 -1)`].filter(Boolean).join(" ");
    const paths = parts.map((part) => `<path d="${part.d}" fill-rule="evenodd" fill="${fill && part.fill !== false ? lit(fill.color, part.fill ?? 0) : "none"}" fill-opacity="${fill?.alpha ?? 1}" stroke="${(part.line !== false && ink?.color) || "none"}" stroke-width="${n(thick)}"${dash ? ` stroke-dasharray="${n(thick * 3)}"` : ""}/>`);
    picture = `<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:${n(-more)}pt;top:${n(-more)}pt;width:${n(w + more * 2)}pt;height:${n(h + more * 2)}pt" viewBox="${n(-more)} ${n(-more)} ${n(w + more * 2)} ${n(h + more * 2)}"><g transform="${moved}">${paths.join("")}${tips?.[0] ? tip(ends?.start) : ""}${tips?.[1] ? tip(ends?.end) : ""}</g></svg>`;
  } else box = [fill && `background:${css(fill)}`, ink && `border:${n(thick)}pt ${dash ? "dashed" : "solid"} ${css(ink)}`, round && `border-radius:${n(round)}pt`].filter(Boolean).join(";");
  return `<div style="position:relative;box-sizing:border-box;width:${n(w)}pt;height:${n(h)}pt;${box}">${picture}${inside}</div>`;
}
/** Text in a box, at the top, in the middle or at the bottom of it. */
const words = (html: string, pads: number[], at: string | undefined, middle = false) =>
  html && `<div style="position:relative;box-sizing:border-box;width:100%;height:100%;padding:${pads.map((pad) => `${n(pad)}pt`).join(" ")};display:flex;flex-direction:column;justify-content:${{ ctr: "center", middle: "center", b: "flex-end", bottom: "flex-end" }[at ?? ""] ?? "flex-start"}"><div${middle ? ' style="align-self:center"' : ""}>${html}</div></div>`;

/** A picture, cut and turned as Word shows it. */
function image(src: string, w: number, h: number, cut: number[] = [0, 0, 0, 0], turn = 0, flip = [false, false]) {
  const [l, t, r, b] = cut;
  const [wide, high] = [w / Math.max(0.01, 1 - l - r), h / Math.max(0.01, 1 - t - b)];
  if (turn || flip[0] || flip[1]) {
    const more = turn ? Math.max(w, h) / 2 : 0;
    const moved = [turn && `rotate(${n(turn)} ${n(w / 2)} ${n(h / 2)})`, flip[0] && `translate(${n(w)} 0) scale(-1 1)`, flip[1] && `translate(0 ${n(h)}) scale(1 -1)`].filter(Boolean).join(" ");
    return `<div style="position:relative;width:${n(w)}pt;height:${n(h)}pt"><svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:${n(-more)}pt;top:${n(-more)}pt;width:${n(w + more * 2)}pt;height:${n(h + more * 2)}pt" viewBox="${n(-more)} ${n(-more)} ${n(w + more * 2)} ${n(h + more * 2)}"><g transform="${moved}"><svg width="${n(w)}" height="${n(h)}" viewBox="${n(wide * l)} ${n(high * t)} ${n(w)} ${n(h)}"><image href="${src}" width="${n(wide)}" height="${n(high)}" preserveAspectRatio="none"/></svg></g></svg></div>`;
  }
  const picture = `<img src="${src}" style="display:block;width:${n(wide)}pt;height:${n(high)}pt;${cut.some(Boolean) ? `margin:${n(-high * t)}pt 0 0 ${n(-wide * l)}pt` : ""}">`;
  return cut.some(Boolean) ? `<div style="width:${n(w)}pt;height:${n(h)}pt;overflow:hidden">${picture}</div>` : picture;
}

/** What's in a drawing since Office 2007: one thing, or a group of them. */
export function modern(one: Element, w: number, h: number, theme: Theme, help: Help): string {
  const [said, frame] = [kid(one, "spPr") ?? kid(one, "grpSpPr"), within(kid(one, "spPr") ?? kid(one, "grpSpPr"), "xfrm")];
  const { rot, flipH, flipV } = attrs(frame);
  const [turn, flip] = [(parseFloat(rot ?? "0") || 0) / 60000, [flipH === "1", flipV === "1"] as [boolean, boolean]];
  if (one.localName === "pic") {
    const fill = kid(one, "blipFill");
    const src = help.picture(attrs(kid(fill, "blip")).embed);
    const cut = attrs(kid(fill, "srcRect"));
    return src ? image(src, w, h, ["l", "t", "r", "b"].map((side) => (parseFloat(cut[side] ?? "0") || 0) / 100000), turn, flip) : "";
  }
  if (one.localName === "graphicFrame") return help.chart(within(one, "graphicData"), w, h);
  if (one.localName === "wgp" || one.localName === "grpSp") {
    const [from, room] = [attrs(kid(frame, "chOff")), attrs(kid(frame, "chExt"))];
    const [across, down] = [w / (emu(room.cx) || w), h / (emu(room.cy) || h)];
    const inside = [...one.children].map((part) => {
      const its = kid(part, "xfrm") ?? within(kid(part, "spPr") ?? kid(part, "grpSpPr"), "xfrm");
      if (!its) return "";
      const [at, size] = [attrs(kid(its, "off")), attrs(kid(its, "ext"))];
      return `<div style="position:absolute;left:${n((emu(at.x) - emu(from.x)) * across)}pt;top:${n((emu(at.y) - emu(from.y)) * down)}pt">${modern(part, emu(size.cx) * across, emu(size.cy) * down, theme, help)}</div>`;
    });
    return inside.some(Boolean) ? `<div style="position:relative;width:${n(w)}pt;height:${n(h)}pt">${inside.join("")}</div>` : "";
  }
  if (!/^(wsp|sp|cxnSp)$/.test(one.localName)) return "";
  const [style, border] = [kid(one, "style"), kid(said, "ln")];
  const themed = (name: string) => (attrs(kid(style, name)).idx !== "0" ? colorOf(kid(style, name), theme) : undefined);
  const fill = kid(said, "noFill") ? undefined : (fillOf(said, theme) ?? themed("fillRef"));
  const ink = kid(border, "noFill") ? undefined : (fillOf(border, theme) ?? themed("lnRef"));
  const shape = outlineOf(said, w, h);
  const round = attrs(kid(said, "prstGeom")).prst === "roundRect" && !turn ? shape!.text![0] / 0.29289 : undefined; // the browser rounds a box itself
  const body = kid(one, "txBody"); // in Excel
  const about = attrs(kid(body ?? one, "bodyPr"));
  const pad = (side: string, usual: number) => (about[side] === undefined ? usual : emu(about[side]));
  const content = body ?? within(kid(one, "txbx"), "txbxContent");
  const letters = colorOf(kid(style, "fontRef"), theme)?.color;
  const [left, top, right, bottom] = shape?.text ?? [0, 0, w, h];
  const text = content ? words(help.text(content, letters), [pad("tIns", 3.6) + top, pad("rIns", 7.2) + w - right, pad("bIns", 3.6) + h - bottom, pad("lIns", 7.2) + left], about.anchor, about.anchorCtr === "1") : "";
  return draw({ w, h, shape: round === undefined ? shape : undefined, fill, ink, thick: emu(attrs(border).w) || 0.75, dash: /dash|dot/i.test(attrs(kid(border, "prstDash")).val ?? ""), turn, flip, tips: [!/^(|none)$/.test(attrs(kid(border, "headEnd")).type ?? ""), !/^(|none)$/.test(attrs(kid(border, "tailEnd")).type ?? "")], round }, text);
}

/** A color in the drawings of old Word files. */
const oldColor = (value: string | undefined, usual: string) => {
  const said = value?.trim().split(/\s/)[0];
  if (!said) return usual;
  return /^#[0-9a-f]{3}$/i.test(said) ? `#${[...said.slice(1)].map((digit) => digit + digit).join("")}` : /^#[0-9a-f]{6}$/i.test(said) ? said : (({ silver: "#c0c0c0", red: "#ff0000", blue: "#0000ff", green: "#008000", yellow: "#ffff00", gray: "#808080", white: "#ffffff", window: "#ffffff", black: "#000000" } as Record<string, string>)[said] ?? usual);
};
const UNIT: Record<string, number> = { in: 72, cm: 28.3465, mm: 2.83465, px: 0.75, pt: 1, pc: 12 };
const length = (value: string | undefined) => {
  const [, number, unit] = /^(-?[\d.]+)(\w*)$/.exec(value?.trim() ?? "") ?? [];
  return (parseFloat(number ?? "0") || 0) * (UNIT[unit] ?? (unit ? 1 : 1 / 12700));
};
const cssIn = (one: Element) => Object.fromEntries((attrs(one).style ?? "").split(";").map((part) => part.split(/:(.*)/).map((word) => word.trim())).filter(([name]) => name)) as Record<string, string>;

/** What's in a drawing of an older Word. */
function older(one: Element, w: number, h: number, help: Help): string {
  const said = attrs(one);
  const css = cssIn(one);
  const turn = parseFloat(css.rotation ?? "0") * (/fd$/.test(css.rotation ?? "") ? 1 / 65536 : 1) || 0;
  const picture = kid(one, "imagedata");
  if (picture) {
    const { id, cropleft, croptop, cropright, cropbottom } = attrs(picture);
    const src = help.picture(id);
    const part = (value: string | undefined) => (parseFloat(value ?? "0") || 0) / (/f$/.test(value ?? "") ? 65536 : 1);
    return src ? image(src, w, h, [cropleft, croptop, cropright, cropbottom].map(part), turn) : "";
  }
  const { string } = attrs(kid(one, "textpath"));
  if (string) {
    // Large words across the page, such as "DRAFT"
    const { opacity } = attrs(kid(one, "fill"));
    const alpha = opacity ? parseFloat(opacity) / (/f$/.test(opacity) ? 65536 : 1) : 1;
    const more = Math.max(w, h) / 2;
    const font = (cssIn(kid(one, "textpath")!)["font-family"] ?? "sans-serif").replace(/["']/g, "");
    return `<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:${n(-more)}pt;top:${n(-more)}pt;width:${n(w + more * 2)}pt;height:${n(h + more * 2)}pt" viewBox="${n(-more)} ${n(-more)} ${n(w + more * 2)} ${n(h + more * 2)}"><text transform="rotate(${n(turn)} ${n(w / 2)} ${n(h / 2)}) translate(0 ${n(h * 0.86)})" textLength="${n(w)}" lengthAdjust="spacingAndGlyphs" font-family="${safe(font)}, Arial, sans-serif" font-size="${n(h * 1.02)}" fill="${oldColor(said.fillcolor, "#c0c0c0")}" fill-opacity="${alpha}">${safe(string)}</text></svg>`;
  }
  if (one.localName === "group") {
    const [from, room] = [(said.coordorigin ?? "0,0").split(","), (said.coordsize ?? "1000,1000").split(",")].map((pair) => pair.map((value) => parseFloat(value) || 0));
    const [across, down] = [w / (room[0] || 1000), h / (room[1] || 1000)];
    const inside = [...one.children].map((part) => {
      const its = cssIn(part);
      if (!its.width) return "";
      return `<div style="position:absolute;left:${n((parseFloat(its.left ?? "0") - from[0]) * across)}pt;top:${n((parseFloat(its.top ?? "0") - from[1]) * down)}pt">${older(part, parseFloat(its.width) * across, parseFloat(its.height ?? "0") * down, help)}</div>`;
    });
    return inside.some(Boolean) ? `<div style="position:relative;width:${n(w)}pt;height:${n(h)}pt">${inside.join("")}</div>` : "";
  }
  if (!/^(shape|rect|roundrect|oval|line)$/.test(one.localName)) return "";
  const box = kid(one, "textbox");
  const content = within(box, "txbxContent");
  const pads = (attrs(box).inset ?? "").split(",").map((value, i) => (value.trim() ? length(value) : [7.2, 3.6, 7.2, 3.6][i]));
  const [left = 7.2, top = 3.6, right = 7.2, bottom = 3.6] = pads;
  const off = (value: string | undefined) => /^(f|false)$/.test(value ?? "");
  const rule = said.hr === "t"; // a line across the page
  const fill = off(said.filled) || one.localName === "line" ? undefined : { color: oldColor(said.fillcolor, "#ffffff"), alpha: 1 };
  const ink = off(said.stroked) || rule ? undefined : { color: oldColor(said.strokecolor, "#000000"), alpha: 1 };
  if (!content && one.localName === "shape" && !said.type && !said.path && !said.fillcolor && !said.strokecolor) return "";
  return draw({ w, h, shape: outline({ oval: "ellipse", line: "line" }[one.localName] ?? "rect", w, h), fill, ink, thick: length(said.strokeweight) || 0.75, turn: content ? 0 : turn, flip: [/x/.test(css.flip ?? ""), /y/.test(css.flip ?? "")], round: one.localName === "roundrect" ? Math.min(w, h) / 6 : 0 }, content ? words(help.text(content), [top, right, bottom, left], css["v-text-anchor"]) : "");
}

/** A `drawing`, `pict` or `object` of a Word file. */
export function drawShape(one: Element, theme: Theme, help: Help): Shape | undefined {
  if (one.localName === "drawing") {
    const holder = kid(one, "inline") ?? kid(one, "anchor");
    const { cx, cy } = attrs(kid(holder, "extent"));
    const [w, h] = [emu(cx), emu(cy)];
    const data = within(holder, "graphicData");
    if (!holder || !data || attrs(kid(holder, "docPr")).hidden === "1") return undefined;
    const html = /chart|diagram/i.test(attrs(data).uri ?? "") ? help.chart(data, w, h) : [...data.children].map((part) => modern(part, w, h, theme, help)).join("");
    if (!html) return undefined;
    if (holder.localName === "inline") return { html, w, h };
    const spot = (name: string): Spot => {
      const where = kid(holder, name);
      const [align, off] = [kid(where, "align")?.textContent?.trim(), kid(where, "posOffset")?.textContent];
      return { from: attrs(where).relativeFrom ?? "column", align, off: align ? undefined : emu(off ?? "0") };
    };
    const { behindDoc, distT, distR, distB, distL } = attrs(holder);
    const wrap = kid(holder, "wrapTopAndBottom") ? "top" : kid(holder, "wrapSquare") || kid(holder, "wrapTight") || kid(holder, "wrapThrough") ? "square" : "none";
    return { html, w, h, spot: { x: spot("positionH"), y: spot("positionV"), wrap, behind: behindDoc === "1", around: [distT, distR, distB, distL].map(emu) } };
  }
  const shape = kids(one, "shape", "rect", "roundrect", "oval", "line", "group")[0];
  if (!shape) return undefined;
  const css = cssIn(shape);
  let [w, h] = [length(css.width), length(css.height)];
  let [x, y] = [length(css["margin-left"] ?? css.left), length(css["margin-top"] ?? css.top)];
  if (shape.localName === "line") {
    const [[x1, y1], [x2, y2]] = [attrs(shape).from, attrs(shape).to].map((point) => (point ?? "0,0").split(",").map(length));
    [x, y, w, h] = [x + Math.min(x1, x2), y + Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
  }
  if (!w && attrs(shape).hr === "t") w = 451;
  const html = older(shape, w, h, help);
  if (!html) return undefined;
  if (css.position !== "absolute") return { html, w, h };
  const way = (axis: "horizontal" | "vertical", off: number): Spot => {
    const align = css[`mso-position-${axis}`];
    return { from: css[`mso-position-${axis}-relative`] ?? (axis === "vertical" ? "paragraph" : "column"), ...(align && align !== "absolute" ? { align } : { off }) };
  };
  const wrap = attrs(kid(shape, "wrap")).type;
  return { html, w, h, spot: { x: way("horizontal", x), y: way("vertical", y), wrap: wrap === "topAndBottom" ? "top" : wrap && wrap !== "none" ? "square" : "none", behind: parseFloat(css["z-index"] ?? "0") < 0, around: [0, 9, 0, 9] } };
}
