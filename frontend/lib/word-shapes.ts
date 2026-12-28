import { attrs, kid, kids, safe, type Spot } from "./word-xml";

// Pictures, boxes, lines and turned words in Word and Excel files, as HTML. Lengths are points.
export type Theme = { fonts: Record<string, { latin: string; cs: string }>; colors: Record<string, string> };
type Paint = { color: string; alpha: number };
export type Shape = { html: string; w: number; h: number; /** Missing when it stands in the text like a letter. */ spot?: { x: Spot; y: Spot; wrap: "none" | "square" | "top"; behind: boolean; /** Space to the text: top, right, bottom, left. */ around: number[] } };
export type Help = { picture: (id: string | undefined) => string | undefined; chart: () => void; /** The paragraphs in a box, with the color of text that has none. */ text: (content: Element, ink?: string) => string };

const emu = (value: string | undefined) => (parseFloat(value ?? "") || 0) / 12700;
const n = (value: number) => String(Math.round(value * 100) / 100);
export const within = (one: Element | undefined | null, name: string) => (one ? [...one.getElementsByTagNameNS("*", name)][0] : undefined) as Element | undefined;

export function themeOf(root: Element | undefined): Theme {
  const font = (which: string) => {
    const one = within(root, `${which}Font`);
    return { latin: attrs(kid(one, "latin")).typeface ?? "", cs: attrs(kid(one, "cs")).typeface || (attrs(kids(one, "font").find((font) => attrs(font).script === "Beng")).typeface ?? "") };
  };
  const colors = Object.fromEntries([...(within(root, "clrScheme")?.children ?? [])].map((one) => [one.localName, attrs(one.firstElementChild).lastClr ?? attrs(one.firstElementChild).val]));
  return { fonts: { major: font("major"), minor: font("minor") }, colors: { ...colors, tx1: colors.dk1, bg1: colors.lt1, tx2: colors.dk2, bg2: colors.lt2 } };
}

/** The color in an element such as `solidFill`. */
export function colorOf(one: Element | undefined | null, theme: Theme): Paint | undefined {
  const said = [...(one?.children ?? [])].find(({ localName }) => /Clr$/.test(localName));
  if (!said) return undefined;
  const { val = "", lastClr } = attrs(said);
  const hex = { srgbClr: val, sysClr: lastClr, schemeClr: theme.colors[val], prstClr: ({ white: "ffffff", red: "ff0000", blue: "0000ff", green: "008000", yellow: "ffff00", gray: "808080" } as Record<string, string>)[val] ?? "000000" }[said.localName] ?? "000000";
  let parts = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) || 0);
  let alpha = 1;
  for (const change of said.children) {
    const share = parseFloat(attrs(change).val) / 100000;
    if (change.localName === "alpha") alpha = share;
    if (change.localName === "lumMod" || change.localName === "shade") parts = parts.map((part) => part * share);
    if (change.localName === "lumOff") parts = parts.map((part) => part + 255 * share);
    if (change.localName === "tint") parts = parts.map((part) => part * share + 255 * (1 - share));
  }
  return { color: `#${parts.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, "0")).join("")}`, alpha };
}
function fillOf(one: Element | undefined | null, theme: Theme) {
  if (kid(one, "solidFill")) return colorOf(kid(one, "solidFill"), theme);
  const steps = kids(kid(kid(one, "gradFill"), "gsLst"), "gs");
  return steps.length ? colorOf(steps[Math.floor((steps.length - 1) / 2)], theme) : undefined;
}

/** The outline of a shape `w` by `h`. Missing for a rectangle, and for shapes that we don't know. */
function outline(kind: string, w: number, h: number): string | undefined {
  const path = (...points: number[][]) => `M${points.map(([x, y]) => `${n(x * w)} ${n(y * h)}`).join("L")}Z`;
  const tip = Math.min(0.5, (h / w) * 0.5); // of an arrow to the right
  const side = Math.min(0.5, (w / h) * 0.5);
  return {
    ellipse: `M0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 1 ${n(w)} ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 1 0 ${n(h / 2)}Z`,
    line: `M0 0L${n(w)} ${n(h)}`,
    triangle: path([0.5, 0], [1, 1], [0, 1]),
    rtTriangle: path([0, 0], [1, 1], [0, 1]),
    diamond: path([0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]),
    parallelogram: path([0.25, 0], [1, 0], [0.75, 1], [0, 1]),
    trapezoid: path([0.25, 0], [0.75, 0], [1, 1], [0, 1]),
    hexagon: path([0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]),
    pentagon: path([0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]),
    homePlate: path([0, 0], [1 - tip, 0], [1, 0.5], [1 - tip, 1], [0, 1]),
    chevron: path([0, 0], [1 - tip, 0], [1, 0.5], [1 - tip, 1], [0, 1], [tip, 0.5]),
    rightArrow: path([0, 0.25], [1 - tip, 0.25], [1 - tip, 0], [1, 0.5], [1 - tip, 1], [1 - tip, 0.75], [0, 0.75]),
    leftArrow: path([1, 0.25], [tip, 0.25], [tip, 0], [0, 0.5], [tip, 1], [tip, 0.75], [1, 0.75]),
    downArrow: path([0.25, 0], [0.25, 1 - side], [0, 1 - side], [0.5, 1], [1, 1 - side], [0.75, 1 - side], [0.75, 0]),
    upArrow: path([0.25, 1], [0.25, side], [0, side], [0.5, 0], [1, side], [0.75, side], [0.75, 1]),
    star5: path([0.5, 0], [0.618, 0.382], [1, 0.382], [0.691, 0.618], [0.809, 1], [0.5, 0.764], [0.191, 1], [0.309, 0.618], [0, 0.382], [0.382, 0.382]),
  }[({ straightConnector1: "line", flowChartDecision: "diamond", flowChartConnector: "ellipse" } as Record<string, string>)[kind] ?? kind];
}
/** An outline that someone drew. */
function drawnBy(one: Element | undefined, w: number, h: number) {
  const path = within(one, "path");
  if (!path) return undefined;
  const { w: wide, h: high } = attrs(path);
  const [across, down] = [w / (parseFloat(wide) || 1), h / (parseFloat(high) || 1)];
  return [...path.children].map((step) => {
    const points = kids(step, "pt").map(attrs).map(({ x, y }) => `${n(parseFloat(x) * across)} ${n(parseFloat(y) * down)}`);
    return ({ moveTo: "M", lnTo: "L", cubicBezTo: "C", quadBezTo: "Q", close: "Z" }[step.localName] ?? "") + points.join(" ");
  }).join("");
}

type Look = { w: number; h: number; kind: string; own?: string; fill?: Paint; ink?: Paint; thick: number; dash?: boolean; turn: number; flip: [boolean, boolean]; tips?: [boolean, boolean]; round?: number };
/** Draws a shape. `inside` is the HTML of what's in it. */
function draw({ w, h, kind, own, fill, ink, thick, dash, turn, flip, tips, round }: Look, inside = "") {
  const shape = own ?? outline(kind, w, h);
  const straight = shape && /line|straight/i.test(kind) && (w < 0.5 || h < 0.5) && !turn && !tips?.some(Boolean);
  const css = (paint: Paint) => `rgb(${[1, 3, 5].map((at) => parseInt(paint.color.slice(at, at + 2), 16)).join(" ")} / ${paint.alpha})`;
  if (straight) return ink ? `<div style="position:absolute;left:0;top:0;width:${n(Math.max(w, thick))}pt;height:${n(Math.max(h, thick))}pt;background:${css(ink)}"></div>` : "";
  let picture = "";
  let box = "";
  if (shape || turn) {
    const path = shape ?? `M0 0H${n(w)}V${n(h)}H0Z`;
    const angle = tips?.some(Boolean) ? (Math.atan2(h, w) * 180) / Math.PI : 0;
    const size = Math.max(3, thick * 3);
    const tip = (x: number, y: number, way: number) => `<path d="M0 0L${n(-size)} ${n(size / 2)}V${n(-size / 2)}Z" fill="${ink?.color}" transform="translate(${n(x)} ${n(y)}) rotate(${n(way)})"/>`;
    const more = 6 + thick + (turn ? Math.max(w, h) / 2 : 0);
    const moved = [turn && `rotate(${n(turn)} ${n(w / 2)} ${n(h / 2)})`, flip[0] && `translate(${n(w)} 0) scale(-1 1)`, flip[1] && `translate(0 ${n(h)}) scale(1 -1)`].filter(Boolean).join(" ");
    picture = `<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:${n(-more)}pt;top:${n(-more)}pt;width:${n(w + more * 2)}pt;height:${n(h + more * 2)}pt" viewBox="${n(-more)} ${n(-more)} ${n(w + more * 2)} ${n(h + more * 2)}"><g transform="${moved}"><path d="${path}" fill="${fill && !/^line$|onnector/i.test(kind) ? fill.color : "none"}" fill-opacity="${fill?.alpha ?? 1}" stroke="${ink?.color ?? "none"}" stroke-width="${n(thick)}"${dash ? ` stroke-dasharray="${n(thick * 3)}"` : ""}/>${tips?.[0] ? tip(0, 0, angle + 180) : ""}${tips?.[1] ? tip(w, h, angle) : ""}</g></svg>`;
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
  if (one.localName === "wgp" || one.localName === "grpSp") {
    const [from, room] = [attrs(kid(frame, "chOff")), attrs(kid(frame, "chExt"))];
    const [across, down] = [w / (emu(room.cx) || w), h / (emu(room.cy) || h)];
    const inside = [...one.children].map((part) => {
      const its = within(kid(part, "spPr") ?? kid(part, "grpSpPr"), "xfrm");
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
  const kind = attrs(kid(said, "prstGeom")).prst ?? "rect";
  const body = kid(one, "txBody"); // in Excel
  const about = attrs(kid(body ?? one, "bodyPr"));
  const pad = (side: string, usual: number) => (about[side] === undefined ? usual : emu(about[side]));
  const content = body ?? within(kid(one, "txbx"), "txbxContent");
  const letters = colorOf(kid(style, "fontRef"), theme)?.color;
  const text = content ? words(help.text(content, letters), [pad("tIns", 3.6), pad("rIns", 7.2), pad("bIns", 3.6), pad("lIns", 7.2)], about.anchor, about.anchorCtr === "1") : "";
  return draw({ w, h, kind, own: drawnBy(kid(said, "custGeom"), w, h), fill, ink, thick: emu(attrs(border).w) || 0.75, dash: /dash|dot/i.test(attrs(kid(border, "prstDash")).val ?? ""), turn, flip, tips: [!/^(|none)$/.test(attrs(kid(border, "headEnd")).type ?? ""), !/^(|none)$/.test(attrs(kid(border, "tailEnd")).type ?? "")], round: kind === "roundRect" ? Math.min(w, h) / 6 : 0 }, text);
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
  return draw({ w, h, kind: { oval: "ellipse", line: "line" }[one.localName] ?? "rect", fill, ink, thick: length(said.strokeweight) || 0.75, turn: content ? 0 : turn, flip: [/x/.test(css.flip ?? ""), /y/.test(css.flip ?? "")], round: one.localName === "roundrect" ? Math.min(w, h) / 6 : 0 }, content ? words(help.text(content), [top, right, bottom, left], css["v-text-anchor"]) : "");
}

/** A `drawing`, `pict` or `object` of a Word file. */
export function drawShape(one: Element, theme: Theme, help: Help): Shape | undefined {
  if (one.localName === "drawing") {
    const holder = kid(one, "inline") ?? kid(one, "anchor");
    const { cx, cy } = attrs(kid(holder, "extent"));
    const [w, h] = [emu(cx), emu(cy)];
    const data = within(holder, "graphicData");
    if (!holder || !data || attrs(kid(holder, "docPr")).hidden === "1") return undefined;
    if (/chart|diagram/i.test(attrs(data).uri ?? "")) return void help.chart();
    const html = [...data.children].map((part) => modern(part, w, h, theme, help)).join("");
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
