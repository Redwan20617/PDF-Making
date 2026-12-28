import { dateAt, lineIn, lineOf, placeOf, scaleFor, shareOf, stepsOf, ticksOf, trendOf, unitOf, type Point, type Scale, type Unit } from "./chart-math";
import { shown } from "./number-format";
import type { App, Links, Office } from "./office-file";
import { BY_SCRIPT, isComplex, rowOf, standIn } from "./office-fonts";
import { pen } from "./office-outlines";
import { familyOf } from "./page-reader";
import { widthOf, wrap, type Style as Face } from "./type";
import { colorOf, DASHES, emu, fillOf, lit, themeOf, within, type Paint, type Theme } from "./word-shapes";
import { attrs, kid, kids, safe } from "./word-xml";

// Draws the charts in Word, Excel and PowerPoint files. Lengths are points, from the top left of the chart. Angles are degrees, clockwise.
export type Stroke = Paint & { thick: number; /** In widths of the line. */ dash: number[]; cap: number };
type Style = { fill?: Paint; line?: Stroke };
export type Chart = {
  /** Paths of M, L, C and Z. */
  parts: (Style & { d: string })[];
  /** `x` and `y` are the middle of a text. */
  texts: { html: string; x: number; y: number; w: number; h: number; turn: number }[];
};
type Cells = (number | string | undefined)[];
export type ChartHelp = { app: App; theme: Theme; /** Collects the fonts that the chart asks for. */ fonts: Set<string>; epoch1904?: boolean; /** What's in the cells of an Excel file, and how it's written there. */ cells?: (range: string) => Data };

type Look = { font: string; size: number; bold: boolean; italic: boolean; color: string; /** Missing when it depends on the room. */ turn?: number };
type Run = { text: string; look: Look; name: string; face: Face };
type Block = { rows: Run[][]; w: number; h: number };
type Box = { x: number; y: number; w: number; h: number };
export type Data = { cells: Cells; /** How numbers are written. */ code: string; /** Names that stand for several categories, from the inside out. */ above: { at: number; text: string }[][] };
type Series = { one: Element; /** Its place in the order of colors. */ index: number; name: string; values: (number | undefined)[]; code: string; cats?: Data; sizes: Cells; auto: Paint; /** From where to where each value goes. */ spans: ([number, number] | undefined)[] };
type Kind = "area" | "bar" | "line" | "scatter" | "bubble" | "radar" | "pie" | "doughnut";
type Group = { kind: Kind; one: Element; series: Series[]; stacked: boolean; percent: boolean; /** Bars lie down. */ lies: boolean; x?: Axis; y?: Axis };
type Axis = {
  one: Element;
  /** The one it crosses. */
  other: Axis;
  upright: boolean;
  /** Has categories, not numbers. */
  cat: boolean;
  dead: boolean;
  flip: boolean;
  groups: Group[];
  look: Look;
  /** Categories: how many places they have, and whether they stand between the ticks. */
  n: number;
  between: boolean;
  dates?: { unit: Unit; first: number };
  scale: Scale;
  /** What its labels say, with the place from 0 to 1. */
  labels: { at: number; block: Block }[];
  turn: number;
};
type Placed = { block: Block; /** The middle, or the edge that `across` names. */ x: number; y: number; across: number; turn: number };

const KINDS: Record<string, Kind> = { areaChart: "area", area3DChart: "area", barChart: "bar", bar3DChart: "bar", lineChart: "line", line3DChart: "line", stockChart: "line", scatterChart: "scatter", bubbleChart: "bubble", radarChart: "radar", pieChart: "pie", pie3DChart: "pie", ofPieChart: "pie", doughnutChart: "doughnut" }; // shortcut: 3-D charts are flat, and a pie of a pie is one pie, draw them as they are when someone misses it
const ORDER: Kind[] = ["area", "bar", "line", "scatter", "bubble"]; // what's drawn first
const MOST = 32000; // points in a series, as in Excel
const GRAY = "#868686";
const RIGHT = Math.PI / 180;
const TICK = 3.5;
const val = (one: Element | undefined, name: string) => attrs(kid(one, name)).val as string | undefined;
const num = (value: string | null | undefined) => {
  const said = parseFloat(value ?? "");
  return Math.abs(said) < 1e100 ? (Math.abs(said) < 1e-100 ? 0 : said) : undefined; // nothing real is larger, and scales can't be worked out
};
/** A switch. In charts, one without a value is on. */
const isOn = (one: Element | undefined, name: string, usual = false) => (kid(one, name) ? !/^(0|false)$/.test(val(one, name) ?? "1") : usual);
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const n = (value: number) => String(Math.round(value * 100) / 100);

const numbersIn = (cells: Cells) => cells.map((value) => (typeof value === "number" ? value : undefined));
/** The x values of points. Without numbers, they're counted. */
const acrossOf = ({ cats, values }: Series) => (cats?.cells.some((cell) => typeof cell === "number") && !cats.cells.some((cell) => typeof cell === "string") ? numbersIn(cats.cells) : values.map((_, i) => i + 1));
/** The space between bars, in widths of a bar. */
const gapOf = (one: Element | undefined) => clamp(num(val(one, "gapWidth")) ?? 150, 0, 500) / 100;
const errorsOf = (one: Series, axis: Axis) => kids(one.one, "errBars").filter((bars) => (val(bars, "errDir") === "x") === (axis === axis.groups[0].x));
const UNITS: Record<string, [number, string]> = { hundreds: [100, "Hundreds"], thousands: [1e3, "Thousands"], tenThousands: [1e4, "x 10000"], hundredThousands: [1e5, "x 100000"], millions: [1e6, "Millions"], tenMillions: [1e7, "x 10000000"], hundredMillions: [1e8, "x 100000000"], billions: [1e9, "Billions"], trillions: [1e12, "Trillions"] };
const unitsOf = (axis: Axis): [number, string] => {
  const said = kid(axis.one, "dispUnits");
  const own = num(val(said, "custUnit"));
  return own ? [own, `x ${own}`] : (UNITS[val(said, "builtInUnit") ?? ""] ?? [1, ""]);
};
const codeOf = (axis: Axis) => {
  const { formatCode, sourceLinked } = attrs(kid(axis.one, "numFmt"));
  const [group] = axis.groups;
  const own = axis === group.x ? group.series.find(({ cats }) => cats)?.cats?.code : group.percent ? "0%" : group.series[0].code;
  return (/^(1|true)$/.test(sourceLinked ?? "1") ? own : formatCode) ?? "General";
};
const boxAt = ([x1, y1]: Point, [x2, y2]: Point) => `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y1)}L${n(x2)} ${n(y2)}L${n(x1)} ${n(y2)}Z`;
const inPlaces = ({ between, n }: Axis, place: number) => (between ? (place + 0.5) / n : n > 1 ? place / (n - 1) : 0.5);

/** Draws a chart `w` by `h`. Missing when it's of a kind that we don't draw, or has no numbers. */
export function drawChart(root: Element, w: number, h: number, help: ChartHelp): Chart | undefined {
  const chart = kid(root, "chart");
  const area = kid(chart, "plotArea");
  const mapped = Object.entries(attrs(kid(root, "clrMapOvr"))).map(([name, to]) => [name, help.theme.colors[to]]);
  const theme = { ...help.theme, colors: { ...help.theme.colors, ...Object.fromEntries(mapped) } };
  const parts: Chart["parts"] = [];
  const texts: Chart["texts"] = [];
  const add = (d: string, { fill, line }: Style) => void (d && (fill || line) && !/[NI]/.test(d) && parts.push({ d, fill, line })); // "NaN" and "Infinity" come from numbers that make no sense
  const ink = (color: string, thick = 0.75): Stroke => ({ color, alpha: 1, thick, dash: [], cap: 0 });

  // Texts
  function lookIn(one: Element | undefined, base: Look): Look {
    const { sz, b, i } = attrs(one);
    const said = attrs(kid(one, "latin")).typeface;
    const font = said?.startsWith("+") ? theme.fonts[said.startsWith("+mj") ? "major" : "minor"].latin : said;
    return { ...base, font: font || base.font, size: sz ? clamp((num(sz) ?? 1000) / 100, 1, 400) : base.size, bold: b ? /^(1|true)$/.test(b) : base.bold, italic: i ? /^(1|true)$/.test(i) : base.italic, color: colorOf(kid(one, "solidFill"), theme)?.color ?? base.color };
  }
  const turnIn = (body: Element | undefined) => {
    const { rot, vert } = attrs(body);
    const said = (num(rot) ?? 0) / 60000;
    return { vert: 90, vert270: -90, eaVert: 90 }[vert as "vert"] ?? (rot === undefined || Math.abs(said) > 90 ? undefined : said);
  };
  const textLook = (one: Element | undefined, base: Look): Look => {
    const said = kid(one, "txPr");
    return said ? { ...lookIn(kid(kid(kid(said, "p"), "pPr"), "defRPr"), base), turn: turnIn(kid(said, "bodyPr")) ?? base.turn } : base;
  };
  const usual: Look = { font: theme.fonts.minor?.latin || "Calibri", size: 10, bold: false, italic: false, color: `#${theme.colors.tx1 ?? "000000"}` };
  const base = textLook(root, usual);
  const runs = (text: string, look: Look): Run[] =>
    (text.match(BY_SCRIPT) ?? []).map((part) => {
      const complex = isComplex(part);
      const name = standIn(complex ? theme.fonts.minor?.cs || "Vrinda" : look.font, complex, help.fonts);
      return { text: part, look, name, face: { family: familyOf(name), bold: look.bold, italic: look.italic } };
    });
  /** Runs in rows no wider than `room`. */
  function blockOf(all: Run[], room = Infinity): Block {
    const text = all.map((run) => run.text).join("");
    const cut = (from: number, to: number) => {
      let at = 0;
      return all.flatMap((run) => {
        const part = run.text.slice(Math.max(0, from - at), Math.max(0, to - at));
        at += run.text.length;
        return part ? [{ ...run, text: part }] : [];
      });
    };
    const wide = (some: Run[]) => some.reduce((sum, { text, face, look }) => sum + widthOf(text, face) * look.size, 0);
    const rows = wrap(text, Math.max(1, room), (from, to) => wide(cut(from, to))).map(([from, to]) => cut(from, from + text.slice(from, to).trimEnd().length));
    return { rows, w: Math.max(0, ...rows.map(wide)), h: rows.reduce((sum, row) => sum + highOf(row, all), 0) };
  }
  const highOf = (row: Run[], all: Run[]) => Math.max(...(row.length ? row : all.slice(0, 1)).map(({ look, name, text }) => look.size * rowOf(name, isComplex(text))), 0);
  const write = (text: string, look: Look, room?: number) => blockOf(runs(text, look), room);
  /** Puts a text at a place: its middle, or an edge of it (-1: left or top, 1: right or bottom). */
  function put(block: Block, x: number, y: number, across = 0, down = 0, turn = 0) {
    if (!block.w || !Number.isFinite(x + y)) return;
    const [cos, sin] = [Math.cos(turn * RIGHT), Math.sin(turn * RIGHT)];
    const [dx, dy] = [(-across * block.w) / 2, (-down * block.h) / 2];
    const rows = block.rows.map((row) => {
      const high = `${n(highOf(row, block.rows.flat()))}pt`;
      const inside = row.map(({ text, look, name }) => `<span style="font:${look.italic ? "italic" : "normal"} ${look.bold ? 700 : 400} ${n(look.size)}pt/${high} '${safe(name.replace(/['"\\;{}<]/g, ""))}';color:${look.color}">${safe(text)}</span>`);
      return `<div style="height:${high};line-height:${high}">${inside.join("") || "<br>"}</div>`;
    });
    // A little wider than its words, so that the browser doesn't have to break them.
    texts.push({ html: `<div style="white-space:pre;text-align:${{ "-1": "left", 0: "center", 1: "right" }[across]}">${rows.join("")}</div>`, x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos, w: block.w, h: block.h, turn });
  }
  /** Text that someone typed, with a look for each part. */
  function typed(rich: Element | undefined, look: Look, field: (type: string) => string | undefined = () => undefined): Run[] {
    return kids(rich, "p").flatMap((one, i) => {
      const own = lookIn(kid(kid(one, "pPr"), "defRPr"), look);
      const found = kids(one, "r", "fld", "br").flatMap((run) => {
        const its = lookIn(kid(run, "rPr"), own);
        return runs(run.localName === "br" ? "\n" : ((run.localName === "fld" ? field(attrs(run).type) : undefined) ?? kid(run, "t")?.textContent ?? ""), its);
      });
      return i ? [...runs("\n", own), ...found] : found;
    });
  }

  // Colors and lines
  function styleIn(one: Element | undefined, auto: Style = {}): Style {
    const said = kid(one, "spPr");
    const border = kid(said, "ln");
    const { w: wide, cap } = attrs(border);
    const color = fillOf(border, theme);
    const dash = val(border, "prstDash");
    return {
      fill: kid(said, "noFill") ? undefined : (fillOf(said, theme) ?? auto.fill),
      line: kid(border, "noFill") || !(color ?? auto.line) ? undefined : { ...(auto.line ?? ink(GRAY)), ...color, ...(wide && { thick: emu(wide) || 0.25 }), ...(dash && { dash: DASHES[dash] ?? [] }), ...(cap && { cap: { rnd: 1, sq: 2 }[cap as "rnd"] ?? 0 }) },
    };
  }
  const said = num(val(root, "style") ?? attrs(within(kid(root, "AlternateContent"), "style")).val) ?? 2;
  const colors = ((said > 100 ? said - 100 : said) - 1) % 8;
  /** The color of a series or a point that says nothing about it. There are `all` of them. */
  function autoColor(index: number, all: number): Paint {
    const theirs = colors === 0 ? ["#1c1c1c", "#737373", "#404040", "#050505", "#b3b3b3", "#666666", "#333333"] : colors === 1 ? [1, 2, 3, 4, 5, 6].map((i) => `#${theme.colors[`accent${i}`] ?? "4472c4"}`) : [`#${theme.colors[`accent${colors - 1}`] ?? "4472c4"}`];
    const rounds = Math.ceil(all / theirs.length);
    const by = rounds > 1 ? ((Math.floor(index / theirs.length) + 1) / (rounds + 1)) * 1.4 - 0.7 : 0;
    return { color: lit(theirs[index % theirs.length], by), alpha: 1 };
  }

  // Numbers
  function dataIn(one: Element | undefined): Data | undefined {
    const from = one?.children[0];
    if (!from) return undefined;
    const range = kid(from, "f")?.textContent;
    const kept = /Lit$/.test(from.localName) ? from : [...from.children].find(({ localName }) => /Cache$/.test(localName));
    const read = (list: Element | undefined): Cells => {
      const cells: Cells = [];
      const isText = /str/i.test(kept?.localName ?? "");
      for (const point of kids(list, "pt")) {
        const [at, text] = [num(attrs(point).idx) ?? 0, kid(point, "v")?.textContent ?? ""];
        if (at < MOST) cells[at] = isText || (text && Number.isNaN(Number(text))) ? text : num(text);
      }
      cells.length = Math.max(cells.length, Math.min(MOST, num(val(kept, "ptCount")) ?? 0));
      return [...cells];
    };
    const live = range ? help.cells?.(range) : undefined;
    if (!kept) return live && { ...live, cells: live.cells.slice(0, MOST) };
    const levels = kids(kept, "lvl").map(read);
    const cells = levels[0] ?? read(kept);
    if (live && kept.localName === "numCache" && cells.some((cell) => typeof cell === "string")) return { ...live, cells: live.cells.slice(0, MOST) }; // LibreOffice keeps dates as text there
    return {
      cells,
      code: [kid(kept, "formatCode")?.textContent, live?.code].find((code) => code && code !== "General") ?? "General",
      above: levels.slice(1).map((level) => level.flatMap((text, at) => (text === undefined ? [] : [{ at, text: String(text) }]))),
    };
  }
  const worded = (value: Cells[number], code: string) => (value === undefined ? "" : shown(value, code, !!help.epoch1904).text.replace(/\u0001/g, ""));

  const groups = [...(area?.children ?? [])].flatMap((one): Group[] => {
    const kind = KINDS[one.localName];
    if (!kind) return [];
    const grouping = val(one, "grouping") ?? "";
    const series = kids(one, "ser").flatMap((ser): Series[] => {
      const data = dataIn(kid(ser, "val") ?? kid(ser, "yVal"));
      if (!data) return [];
      const index = clamp(Math.round(num(val(ser, "idx")) ?? 0), 0, 9999);
      const name = kid(ser, "tx");
      return [{ one: ser, index, name: kid(name, "v")?.textContent ?? (dataIn(name)?.cells.filter((part) => part !== undefined).join(" ") || `Series${index + 1}`), values: numbersIn(data.cells), code: data.code, cats: dataIn(kid(ser, "cat") ?? kid(ser, "xVal")), sizes: dataIn(kid(ser, "bubbleSize"))?.cells ?? [], auto: { color: "#000000", alpha: 1 }, spans: [] }];
    });
    return series.length ? [{ kind, one, series, stacked: /stacked/i.test(grouping), percent: grouping === "percentStacked", lies: val(one, "barDir") === "bar" }] : [];
  });
  const all = groups.flatMap(({ series }) => series);
  if (!all.length) return undefined;
  const most = Math.max(...all.map(({ index }) => index)) + 1;
  for (const one of all) one.auto = autoColor(one.index, most);
  const blanks = val(chart, "dispBlanksAs") ?? "gap";
  const round = /^(pie|doughnut)$/.test(groups[0].kind);
  if (groups.some(({ kind }) => /^(pie|doughnut)$/.test(kind) !== round || (kind === "radar") !== (groups[0].kind === "radar"))) return undefined;
  const catText = (one: Series, i: number) => (one.cats?.cells[i] === undefined ? (one.cats ? "" : String(i + 1)) : worded(one.cats.cells[i], one.cats.code));
  /** Whether each point has a color of its own. */
  const varied = ({ kind, one, series }: Group) => (/^(pie|doughnut)$/.test(kind) ? isOn(one, "varyColors", true) : series.length === 1 && isOn(one, "varyColors") && kind !== "area");
  const pointsIn = new Map(all.map(({ one }) => [one, new Map(kids(one, "dPt").map((point) => [num(val(point, "idx")), point]))]));
  /** What a bar, a slice or a bubble looks like. */
  function fillFor(group: Group, one: Series, i: number): Style {
    const auto: Style = { fill: varied(group) ? autoColor(i, Math.max(...group.series.map(({ values }) => values.length))) : one.auto };
    const own = pointsIn.get(one.one)!.get(i);
    const whole = styleIn(one.one, auto);
    const style = own && kid(own, "spPr") ? styleIn(own, whole) : whole;
    if (group.kind !== "bar" || (one.values[i] ?? 0) >= 0 || !isOn(own && kid(own, "invertIfNegative") ? own : one.one, "invertIfNegative")) return style;
    return { ...style, fill: colorOf(kid(within(kid(one.one, "extLst"), "invertSolidFillFmt"), "spPr") && within(within(kid(one.one, "extLst"), "invertSolidFillFmt"), "solidFill"), theme) ?? { color: "#ffffff", alpha: 1 } };
  }
  function lineFor(group: Group, one: Series, i?: number): Stroke | undefined {
    const whole = styleIn(one.one, { line: { ...ink(one.auto.color, group.kind === "radar" || said > 100 || said < 9 ? 2.25 : 3.75), cap: 1 } }).line;
    const own = i === undefined ? undefined : pointsIn.get(one.one)!.get(i);
    return own && kid(own, "spPr") ? styleIn(own, { line: whole }).line : whole;
  }

  // Markers
  const SIGNS = ["diamond", "square", "triangle", "x", "star", "circle", "plus", "dot", "dash"];
  function signs(group: Group, one: Series, i?: number): (Style & { kind: string; size: number }) | undefined {
    if (group.kind === "line" ? !isOn(group.one, "marker", group.one.localName === "stockChart" || !!kid(one.one, "marker")) : group.kind === "radar" && (val(group.one, "radarStyle") === "filled" || (val(group.one, "radarStyle") !== "marker" && !kid(one.one, "marker")))) return undefined;
    const own = i === undefined ? undefined : kid(pointsIn.get(one.one)!.get(i), "marker");
    const its = [own, kid(one.one, "marker")].filter((marker) => !!marker);
    const kind = its.map((marker) => val(marker, "symbol")).find(Boolean) ?? "auto";
    if (kind === "none") return undefined;
    const color = { ...one.auto };
    const style = its.reduceRight<Style>((auto, marker) => (kid(marker, "spPr") ? styleIn(marker, auto) : auto), { fill: color, line: ink(color.color) });
    return { ...style, kind: kind === "auto" ? SIGNS[one.index % SIGNS.length] : kind, size: its.map((marker) => num(val(marker, "size"))).find(Boolean) ?? (kind === "auto" ? 7 : 5) };
  }
  function sign(kind: string, x: number, y: number, size: number) {
    const r = size / 2;
    const p = pen();
    if (kind === "square") return p.m(x - r, y - r).l(x + r, y - r, x + r, y + r, x - r, y + r).z().d;
    if (kind === "diamond") return p.m(x, y - r).l(x + r, y, x, y + r, x - r, y).z().d;
    if (kind === "triangle") return p.m(x, y - r).l(x + r, y + r, x - r, y + r).z().d;
    if (kind === "dash" || kind === "dot") return p.m(x - (kind === "dot" ? 0 : r), y - r / 4).l(x + r, y - r / 4, x + r, y + r / 4, x - (kind === "dot" ? 0 : r), y + r / 4).z().d;
    if (/^(x|star|plus)$/.test(kind)) {
      if (kind !== "plus") p.m(x - r, y - r).l(x + r, y + r).m(x + r, y - r).l(x - r, y + r);
      if (kind !== "x") p.m(x, y - r).l(x, y + r);
      return kind === "plus" ? p.m(x - r, y).l(x + r, y).d : p.d;
    }
    return p.m(x + r, y).a(r, r, 0, 360).z().d;
  }
  const mark = (style: ReturnType<typeof signs>, places: number[][]) => {
    for (let i = 0; style && i < places.length; i += 300) add(places.slice(i, i + 300).map(([x, y]) => sign(style.kind, x, y, style.size)).join(""), { fill: /^(x|star|plus)$/.test(style.kind) ? undefined : style.fill, line: style.line });
  };

  // The frame, the title and the legend
  const pad = clamp(Math.min(w, h) * 0.03, 4, 10);
  const framed = help.app === "PowerPoint" ? {} : { fill: { color: `#${theme.colors.bg1 ?? "ffffff"}`, alpha: 1 }, line: ink("#d9d9d9") };
  const frame = (box: Box, style: Style, corner = 0) => {
    const p = pen().m(box.x, box.y + corner);
    if (corner) p.a(corner, corner, 180, 90).l(box.x + box.w - corner, box.y).a(corner, corner, 270, 90).l(box.x + box.w, box.y + box.h - corner).a(corner, corner, 0, 90).l(box.x + corner, box.y + box.h).a(corner, corner, 90, 90);
    else p.l(box.x + box.w, box.y, box.x + box.w, box.y + box.h, box.x, box.y + box.h);
    add(p.z().d, style);
  };
  const edge = styleIn(root, framed);
  const half = (edge.line?.thick ?? 0) / 2;
  frame({ x: half, y: half, w: w - half * 2, h: h - half * 2 }, edge, isOn(root, "roundedCorners") ? Math.min(w, h, 100) * 0.08 : 0);
  /** A box that someone moved. */
  function moved(one: Element | undefined, box: Box): Box {
    const said = kid(kid(one, "layout"), "manualLayout");
    const [x, y, wide, high] = ["x", "y", "w", "h"].map((name) => num(val(said, name)));
    const at = (side: "x" | "y", value: number | undefined, whole: number) => (value === undefined ? box[side] : val(said, `${side}Mode`) === "edge" ? value * whole : box[side] + value * whole);
    const [left, top] = [at("x", x, w), at("y", y, h)];
    return { x: left, y: top, w: wide === undefined ? box.w : val(said, "wMode") === "edge" ? wide * w - left : wide * w, h: high === undefined ? box.h : val(said, "hMode") === "edge" ? high * h - top : high * h };
  }
  const isMoved = (one: Element | undefined) => !!kid(kid(one, "layout"), "manualLayout");
  const room: Box = { x: pad, y: pad, w: w - pad * 2, h: h - pad * 2 };
  const take = (side: string, size: number) => {
    if (side === "t") room.y += size;
    if (side === "l") room.x += size;
    if (side === "t" || side === "b") room.h -= size;
    else room.w -= size;
  };
  /** The words of a title, with their look and how they're turned. */
  function titleIn(one: Element, look: Look, auto: string, room: number, turn = 0) {
    const text = kid(one, "tx");
    const its = textLook(one, look);
    const said = typed(kid(text, "rich"), its);
    return { block: blockOf(said.length ? said : runs(dataIn(text)?.cells.map((part) => part ?? "").join(" ") || auto, its), room), turn: turnIn(kid(kid(text, "rich"), "bodyPr")) ?? its.turn ?? turn };
  }
  const title = kid(chart, "title");
  const alone = all.length === 1 && kid(all[0].one, "tx") ? all[0].name : undefined;
  if (title || (alone && !isOn(chart, "autoTitleDeleted"))) {
    const look = { ...base, size: base.size === usual.size ? 18 : base.size * 1.2, bold: true, turn: undefined };
    const { block, turn } = titleIn(title ?? chart!, look, alone ?? "Chart Title", w * 0.8);
    const box = moved(title, { x: (w - block.w) / 2, y: pad, w: block.w, h: block.h });
    frame({ x: box.x - 3, y: box.y - 2, w: block.w + 6, h: block.h + 4 }, styleIn(title));
    put(block, box.x + block.w / 2, box.y + block.h / 2, 0, 0, turn);
    if (!isOn(title, "overlay")) take("t", block.h + pad * 0.8);
  }

  type Entry = { text: string; line: boolean; key: (x: number, y: number, size: number) => void };
  const legend = kid(chart, "legend");
  if (legend) {
    const look = textLook(legend, base);
    const gone = new Set(kids(legend, "legendEntry").filter((one) => isOn(one, "delete")).map((one) => num(val(one, "idx"))));
    const swatch = (style: Style) => (x: number, y: number, size: number) => frame({ x: x - size * 0.28, y: y - size * 0.28, w: size * 0.56, h: size * 0.56 }, style);
    const own = groups.flatMap((group): Entry[] => {
      if (varied(group)) return Array.from({ length: Math.max(...group.series.map(({ values }) => values.length)) }, (_, i) => ({ text: catText(group.series[0], i), line: false, key: swatch(fillFor(group, group.series[0], i)) }));
      return group.series.map((one) => {
        const filled = /^(bar|area|bubble)$/.test(group.kind) || val(group.one, "radarStyle") === "filled";
        if (filled) return { text: one.name, line: false, key: swatch(fillFor(group, one, -1)) };
        const [line, dots] = [lineFor(group, one), signs(group, one)];
        return { text: one.name, line: !!line, key: (x, y, size) => {
          if (line) add(pen().m(x - size * 1.1, y).l(x + size * 1.1, y).d, { line });
          mark(dots && { ...dots, size: Math.min(dots.size, size) }, [[x, y]]);
        } };
      });
    });
    const trends = all.flatMap((one) => kids(one.one, "trendline").map((trend): Entry => ({ text: trendName(trend, one), line: true, key: (x, y, size) => add(pen().m(x - size * 1.1, y).l(x + size * 1.1, y).d, { line: styleIn(trend, { line: ink("#000000") }).line }) })));
    const entries = [...own, ...trends].filter(({ text }, i) => !gone.has(i) && text).slice(0, 300); // more never fit
    const side = val(legend, "legendPos") ?? "r";
    const column = /^(r|l|tr)$/.test(side);
    if (column && groups.length === 1 && groups[0].stacked && !groups[0].lies) entries.reverse(); // as they lie on each other
    const fixed = isMoved(legend) ? moved(legend, { x: room.x, y: room.y, w: NaN, h: NaN }) : undefined;
    const wide = fixed && fixed.w > 0 ? fixed.w : column ? w * 0.4 : room.w;
    const lined = entries.some(({ line }) => line);
    const make = (size: number) => {
      const key = size * (lined ? 2.2 : 0.56);
      return entries.map((entry) => ({ ...entry, key: (x: number, y: number) => entry.key(x + key / 2, y, size), lead: key + size * 0.35, block: write(entry.text, { ...look, size }, Math.max(size * 3, wide - key - size * 0.35)) }));
    };
    let [size, made] = [look.size, make(look.size)];
    const gap = () => size * 0.4;
    const highAll = () => made.reduce((sum, { block }) => sum + block.h + gap(), 0);
    const tall = fixed && fixed.h > 0 ? fixed.h : room.h;
    if (column && highAll() > tall) made = make((size = Math.max(look.size * 0.45, (size * tall) / highAll())));
    while (column && made.length > 1 && highAll() > tall + 1) made.pop();
    // Rows of entries
    const rows: (typeof made)[] = [];
    let across = Infinity;
    for (const one of made) {
      const its = one.lead + one.block.w + size * 0.9;
      if (column || across + its - size * 0.9 > wide + 0.5) rows.push([]), (across = 0);
      rows.at(-1)!.push(one);
      across += its;
    }
    const widths = rows.map((row) => row.reduce((sum, { lead, block }) => sum + lead + block.w + size * 0.9, -size * 0.9));
    const highs = rows.map((row) => Math.max(...row.map(({ block }) => block.h)) + gap());
    const its = { w: Math.max(0, ...widths), h: highs.reduce((sum, high) => sum + high, 0) };
    const auto = { x: column ? (side === "l" ? room.x : room.x + room.w - its.w) : (w - its.w) / 2, y: side === "t" || side === "tr" ? room.y : side === "b" ? room.y + room.h - its.h : Math.max(room.y, (h - its.h) / 2), ...its };
    const place = isMoved(legend) ? moved(legend, auto) : auto;
    if (its.w && its.w < w) {
      frame({ x: place.x - 3, y: place.y - 1, w: place.w + 6, h: place.h + 2 }, styleIn(legend));
      let y = place.y + Math.max(0, (place.h - its.h) / 2);
      rows.forEach((row, i) => {
        let x = place.x + (column ? 0 : Math.max(0, (place.w - widths[i]) / 2));
        for (const { key, lead, block } of row) {
          key(x, y + highs[i] / 2);
          put(block, x + lead, y + highs[i] / 2, -1);
          x += lead + block.w + size * 0.9;
        }
        y += highs[i];
      });
      if (!isOn(legend, "overlay")) take(side === "tr" ? "r" : side, (column ? its.w : its.h) + pad);
    }
  }

  // Labels of points
  const custom = new Map(all.map(({ one }) => [one, new Map(kids(kid(one, "dLbls"), "dLbl").map((label) => [num(val(label, "idx")), label]))]));
  /** The label of a point, and where it goes. */
  function labelOf(group: Group, one: Series, i: number, percent?: number): { block: Block; at?: string; by: number[]; style: Style; turn: number } | undefined {
    const whole = [kid(one.one, "dLbls"), kid(group.one, "dLbls")].find(Boolean);
    const own = custom.get(one.one)!.get(i);
    const value = one.values[i];
    if (i % Math.ceil(one.values.length / 3000)) return undefined; // so many can't be read, and the browser gets slow
    if (!whole || value === undefined || isOn(own, "delete") || (!own && isOn(whole, "delete"))) return undefined;
    const from = own && kids(own, "showVal", "showPercent", "showCatName", "showSerName", "tx").length ? own : whole;
    const has = (name: string) => isOn(from, name);
    const code = kid(from, "numFmt") ?? kid(whole, "numFmt");
    const number = code && attrs(code).sourceLinked !== "1" ? attrs(code).formatCode : undefined;
    const say = {
      SERIESNAME: () => one.name,
      CATEGORYNAME: () => catText(one, i),
      XVALUE: () => catText(one, i),
      VALUE: () => worded(value, number ?? one.code),
      YVALUE: () => worded(value, number ?? one.code),
      BUBBLESIZE: () => worded(one.sizes[i], number ?? "General"),
      PERCENTAGE: () => (percent === undefined ? "" : worded(percent, number && /%/.test(number) ? number : "0%")),
      CELLRANGE: () => kids(within(kid(one.one, "extLst"), "dlblRangeCache"), "pt").find((point) => num(attrs(point).idx) === i)?.textContent?.trim() ?? "",
    };
    const look = textLook(own, textLook(whole, textLook(kid(group.one, "dLbls"), base)));
    const written = typed(kid(kid(own, "tx"), "rich"), look, (type) => say[type as "VALUE"]?.());
    const list = [
      isOn(within(kid(from, "extLst"), "showDataLabelsRange")?.parentElement ?? undefined, "showDataLabelsRange") && say.CELLRANGE(),
      has("showSerName") && say.SERIESNAME(), has("showCatName") && say.CATEGORYNAME(), has("showVal") && say.VALUE(), has("showPercent") && say.PERCENTAGE(), has("showBubbleSize") && say.BUBBLESIZE(),
    ].filter((text) => typeof text === "string" && text);
    if (!written.length && !list.length) return undefined;
    const block = blockOf(written.length ? written : runs(list.join(kid(from, "separator")?.textContent ?? (percent !== undefined && list.length === 2 && has("showPercent") ? "\n" : "; ")), look), w * 0.3);
    const shift = kid(kid(own, "layout"), "manualLayout");
    return { block, at: val(own, "dLblPos") ?? val(whole, "dLblPos"), by: ["x", "y"].map((side, axis) => (num(val(shift, side)) ?? 0) * [w, h][axis]), style: styleIn(own && kid(own, "spPr") ? own : whole), turn: look.turn ?? 0 };
  }
  const later: (() => void)[] = []; // labels go over all series
  function label(found: NonNullable<ReturnType<typeof labelOf>>, x: number, y: number, across = 0, down = 0) {
    later.push(() => {
      const [left, top] = [x + found.by[0], y + found.by[1]];
      const { w: wide, h: high } = found.block;
      frame({ x: left - ((across + 1) * wide) / 2 - 2, y: top - ((down + 1) * high) / 2 - 1, w: wide + 4, h: high + 2 }, found.style);
      put(found.block, left, top, across, down, found.turn);
    });
  }

  const inner = kid(kid(area, "layout"), "manualLayout");
  const given = inner ? moved(area, room) : room;
  let known: Map<string, Axis> | undefined;
  if (!round && groups[0].kind !== "radar") axes(given);
  else {
    frame(given, styleIn(area));
    if (round) for (const group of groups) pies(given, group);
    else radar(given);
  }
  for (const one of later) one();
  return { parts, texts };

  function pies(at: Box, group: Group) {
    const { kind } = group;
    const rings = kind === "pie" ? group.series.slice(0, 1) : group.series;
    const start = (num(val(group.one, "firstSliceAng")) ?? 0) - 90;
    const slices = rings.map((one) => {
      const total = one.values.reduce<number>((sum, value) => sum + Math.abs(value ?? 0), 0) || 1;
      let from = start;
      return one.values.flatMap((value, i) => {
        if (!value) return [];
        const share = Math.abs(value) / total;
        const slice = { i, from, sweep: share * 360, share, label: labelOf(group, one, i, share), out: (num(val(pointsIn.get(one.one)!.get(i), "explosion")) ?? num(val(one.one, "explosion")) ?? 0) / 100 };
        from += slice.sweep;
        return [slice];
      });
    });
    const outside = slices.flat().filter(({ label }) => label && (label.at === "outEnd" || (kind === "pie" && (label.at ?? "bestFit") === "bestFit")));
    const far = Math.max(0, ...slices.flat().map(({ out }) => out));
    const whole = Math.min(at.w, at.h) / 2 / (1 + far);
    /** Whether a label fits in its slice. */
    const fits = ({ sweep, label }: (typeof outside)[number], r: number) => label!.at !== "outEnd" && 2 * r * 0.72 * Math.sin((Math.min(sweep, 180) / 2) * RIGHT) > Math.hypot(label!.block.w, label!.block.h) * 0.95;
    const others = outside.filter((one) => !fits(one, whole * 0.9));
    const r = Math.max(4, inner && !others.length ? whole : Math.min(whole * 0.96, ...others.map(({ label, from, sweep }) => {
      const middle = (from + sweep / 2) * RIGHT;
      const [x, y] = [Math.abs(Math.cos(middle)), Math.abs(Math.sin(middle))];
      return Math.max(whole * 0.35, Math.min((at.w / 2 - label!.block.w - 4) / Math.max(x, 0.01), (at.h / 2 - label!.block.h - 4) / Math.max(y, 0.01)) / (1 + far));
    })));
    const [cx, cy] = [at.x + at.w / 2, at.y + at.h / 2];
    const hole = kind === "pie" ? 0 : r * clamp((num(val(group.one, "holeSize")) ?? 50) / 100, 0.1, 0.9);
    slices.forEach((ring, k) => {
      const [low, high] = [hole + ((r - hole) * k) / rings.length, hole + ((r - hole) * (k + 1)) / rings.length];
      for (const slice of ring) {
        const { i, from, sweep, label: found, out } = slice;
        const middle = (from + sweep / 2) * RIGHT;
        const push = k === rings.length - 1 ? out * r : 0;
        const [x, y] = [cx + Math.cos(middle) * push, cy + Math.sin(middle) * push];
        const on = (angle: number, far: number) => [x + Math.cos(angle * RIGHT) * far, y + Math.sin(angle * RIGHT) * far];
        const p = pen();
        const full = sweep > 359.99;
        if (full) {
          p.m(...on(from, high)).a(high, high, from, 360).z();
          if (low) p.m(...on(from, low)).a(low, low, from, -360).z();
        } else if (low) p.m(...on(from, high)).a(high, high, from, sweep).l(...on(from + sweep, low)).a(low, low, from + sweep, -sweep).z();
        else p.m(x, y).l(...on(from, high)).a(high, high, from, sweep).z();
        add(p.d, fillFor(group, rings[k], i));
        if (!found) continue;
        const [dx, dy] = [Math.cos(middle), Math.sin(middle)];
        const { w: wide, h: tall } = found.block;
        const beside = kind === "pie" && (found.at === "outEnd" || ((found.at ?? "bestFit") === "bestFit" && !fits(slice, r)));
        const reach = kind !== "pie" ? (low + high) / 2 : beside ? high + 3 : found.at === "ctr" ? high / 2 : high - Math.hypot(dx * wide, dy * tall) / 2 - 3;
        label(found, x + dx * reach + (beside ? (dx * wide) / 2 : 0), y + dy * reach + (beside ? (dy * tall) / 2 : 0));
      }
    });
  }

  function radar(at: Box) {
    const group = groups[0]; // shortcut: a filled radar with a line radar over it shows the first one, draw all when someone misses it
    const axis = axesOf(group)[1];
    axis.upright = true;
    spansOf(group);
    const count = Math.max(...group.series.map(({ values, cats }) => Math.max(values.length, cats?.cells.length ?? 0)));
    const sparse = Math.ceil(count / 1000); // with more names, only some are shown
    const [first] = group.series;
    const catLook = textLook(kids(area, "catAx", "dateAx")[0], base);
    const names = Array.from({ length: count }, (_, i) => write(catText(first, i), catLook, at.w * 0.3));
    const [wide, tall] = [Math.max(...names.map((one) => one.w)), Math.max(...names.map((one) => one.h))];
    const r = Math.max(4, Math.min(at.w / 2 - wide - 6, at.h / 2 - tall - 7));
    const [cx, cy] = [at.x + at.w / 2, at.y + at.h / 2];
    scaleOf(axis, r);
    const spot = (i: number, value: number) => {
      const [angle, far] = [(-90 + (360 * i) / count) * RIGHT, clamp(shareOf(axis.scale, value)) * r];
      return [cx + Math.cos(angle) * far, cy + Math.sin(angle) * far];
    };
    const ring = (points: number[][]) => pen().m(...points[0]).l(...points.slice(1).flat()).z().d;
    const grid = kid(axis.one, "majorGridlines");
    const lines = styleIn(grid, { line: ink(GRAY) }).line;
    if (grid) add(ticksOf(axis.scale).slice(1).map((value) => ring(names.map((_, i) => spot(i, value)))).join(""), { line: lines });
    if (!axis.dead) add(names.map((_, i) => i % sparse ? "" : pen().m(cx, cy).l(...spot(i, axis.scale.high)).d).join(""), { line: styleIn(axis.one, { line: ink(GRAY) }).line });
    names.forEach((block, i) => {
      if (i % sparse) return;
      const angle = (-90 + (360 * i) / count) * RIGHT;
      put(block, cx + Math.cos(angle) * (r + 4), cy + Math.sin(angle) * (r + 6), -Math.sign(Math.round(Math.cos(angle) * 100)), Math.abs(Math.cos(angle)) > 0.5 ? 0 : -Math.sign(Math.round(Math.sin(angle) * 100)));
    });
    for (const one of group.series) {
      const places = one.values.flatMap((value, i) => (value === undefined ? [] : [{ i, at: spot(i, value) }]));
      if (!places.length) continue;
      if (val(group.one, "radarStyle") === "filled") add(ring(places.map(({ at }) => at)), fillFor(group, one, -1));
      else add(ring(places.map(({ at }) => at)), { line: lineFor(group, one) });
      mark(signs(group, one), places.map(({ at }) => at));
      for (const { i, at } of places) {
        const found = labelOf(group, one, i);
        if (found) label(found, at[0], at[1] - 5, 0, 1);
      }
    }
    if (!axis.dead && val(axis.one, "tickLblPos") !== "none") for (const value of ticksOf(axis.scale)) put(write(axisText(axis, value), axis.look), cx - 4, cy - clamp(shareOf(axis.scale, value)) * r, 1);
  }

  // Axes
  /** The two axes of a group: the one with its categories (or x values), and the one with its values. */
  function axesOf(group: Group): [Axis, Axis] {
    if (group.x && group.y) return [group.x, group.y];
    known ??= new Map(kids(area, "catAx", "dateAx", "valAx", "serAx").map((one) => [val(one, "axId") ?? "", make(one, one.localName !== "valAx")]));
    const found = kids(group.one, "axId").map((id) => known!.get(attrs(id).val));
    let [x, y] = [found[0] ?? make(undefined, true), found[1] ?? make(undefined, false)];
    if (/^(scatter|bubble)$/.test(group.kind) ? /^[lr]$/.test(val(x.one, "axPos") ?? "") && /^[bt]$/.test(val(y.one, "axPos") ?? "") : !x.cat && y.cat) [x, y] = [y, x];
    [x.other, y.other, x.upright, y.upright, group.x, group.y] = [y, x, group.lies, !group.lies, x, y];
    for (const axis of [x, y]) axis.groups.push(group);
    return [x, y];
  }
  function make(one: Element | undefined, cat: boolean): Axis {
    return { one: one ?? root, other: undefined!, upright: false, cat, dead: !one || isOn(one, "delete"), flip: val(kid(one, "scaling"), "orientation") === "maxMin", groups: [], look: textLook(one, base), n: 1, between: true, scale: { low: 0, high: 1, step: 1 }, labels: [], turn: 0 };
  }
  /** Works out where stacked values begin and end. */
  function spansOf({ kind, series, stacked, percent }: Group) {
    const totals: number[] = [];
    if (percent) for (const { values } of series) values.forEach((value, i) => (totals[i] = (totals[i] ?? 0) + Math.abs(value ?? 0)));
    const [up, down]: number[][] = [[], []];
    for (const one of series) {
      one.spans = Array.from(one.values, (said, i) => {
        const value = said ?? (kind === "area" || (kind === "line" && blanks === "zero") ? 0 : undefined);
        if (value === undefined || !stacked) return value === undefined ? undefined : [0, value];
        const pile = kind === "bar" && value < 0 ? down : up;
        const from = pile[i] ?? 0;
        return [from, (pile[i] = from + (percent ? value / (totals[i] || 1) : value))];
      });
    }
  }
  /** How far error bars go to both sides of a point. */
  function reachOf(bars: Element, values: (number | undefined)[]) {
    const [kind, way, by] = [val(bars, "errValType"), val(bars, "errBarType") ?? "both", num(val(bars, "val")) ?? 0];
    const all = values.filter((value) => value !== undefined);
    const mean = all.reduce((sum, value) => sum + value, 0) / (all.length || 1);
    const spread = Math.sqrt(all.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, all.length - 1));
    const own = ["minus", "plus"].map((side) => dataIn(kid(bars, side))?.cells ?? []);
    return (value: number, i: number) => {
      const [less, more] = kind === "cust" ? own.map((cells) => Number(cells[i] ?? (cells.length === 1 ? cells[0] : 0)) || 0) : Array(2).fill(kind === "percentage" ? (Math.abs(value) * by) / 100 : kind === "stdErr" ? spread / Math.sqrt(all.length) : kind === "stdDev" ? spread * by : by);
      const middle = kind === "stdDev" ? mean : value;
      return [way === "plus" ? middle : middle - less, way === "minus" ? middle : middle + more];
    };
  }
  /** Chooses the numbers of an axis that's `long`. */
  function scaleOf(axis: Axis, long: number) {
    let [low, high] = [Infinity, -Infinity];
    const see = (value: number | undefined) => value !== undefined && ([low, high] = [Math.min(low, value), Math.max(high, value)]);
    let percent = false;
    for (const group of axis.groups) {
      percent ||= group.percent;
      for (const one of group.series) {
        const upward = axis === group.y;
        if (upward) for (const span of one.spans) span && (see(span[1]), group.stacked && see(span[0]));
        else acrossOf(one).forEach(see);
        for (const bars of errorsOf(one, axis)) {
          const values = upward ? one.spans.map((span) => span?.[1]) : acrossOf(one);
          const reach = reachOf(bars, values);
          values.forEach((value, i) => value !== undefined && reach(value, i).forEach(see));
        }
      }
      if (group.kind === "bubble") [low, high] = [low - (high - low) * 0.12, high + (high - low) * 0.12];
    }
    const scaling = kid(axis.one, "scaling");
    const said = { min: num(val(scaling, "min")) ?? (percent && low >= 0 ? 0 : undefined), max: num(val(scaling, "max")) ?? (percent ? 1 : undefined), unit: num(val(axis.one, "majorUnit")), log: num(val(scaling, "logBase")) };
    if (said.log! < 2 || said.log! > 1000) said.log = undefined;
    const row = write("0", axis.look).h;
    axis.scale = scaleFor(low, high, said, clamp(Math.floor(long / (row * 1.3)), 1, 10));
    if (axis.upright || said.unit || said.log) return;
    const widest = Math.max(...ticksOf(axis.scale).map((value) => write(axisText(axis, value), axis.look).w));
    axis.scale = scaleFor(low, high, said, clamp(Math.floor(long / (widest + axis.look.size)), 1, 10));
  }
  function axisText(axis: Axis, value: number) {
    return worded(value / unitsOf(axis)[0], codeOf(axis));
  }

  /** The labels of an axis `long` points long. `room`: how far they may go away from it. */
  function labelsOf(axis: Axis, long: number, room: number) {
    const { look, upright } = axis;
    const row = write("0", look).h;
    axis.turn = look.turn ?? 0;
    if (!axis.cat) {
      scaleOf(axis, long);
      axis.labels = ticksOf(axis.scale).map((value) => ({ at: shareOf(axis.scale, value), block: write(axisText(axis, value), look) }));
      return;
    }
    const slot = long / (axis.between ? axis.n : Math.max(1, axis.n - 1));
    if (axis.dates) {
      const { unit, first } = axis.dates;
      const make = (every: number, of: Unit) => stepsOf(first, first + axis.n - 1, unit, every, of, !!help.epoch1904).map((place) => ({ at: inPlaces(axis, place - first), block: write(worded(dateAt(place, unit, !!help.epoch1904), codeOf(axis)), look) }));
      const every = Math.max(0, Math.round(num(val(axis.one, "majorUnit")) ?? 0));
      const choices: [number, Unit][] = [[1, "days"], [2, "days"], [7, "days"], [14, "days"], [1, "months"], [2, "months"], [3, "months"], [6, "months"], [1, "years"], [2, "years"], [5, "years"], [10, "years"], [20, "years"], [50, "years"]];
      const units = ["days", "months", "years"];
      const said = every ? make(every, (val(axis.one, "majorTimeUnit") as Unit) ?? unit) : undefined;
      const widest = (labels: Axis["labels"]) => Math.max(...labels.map(({ block }) => (upright || axis.turn ? row : block.w + look.size * 0.6)));
      const fits = choices.filter(([, of]) => units.indexOf(of) >= units.indexOf(unit)).map(([many, of]) => [many, of, long / ({ days: 1, months: 30.4, years: 365 }[of] / { days: 1, months: 30.4, years: 365 }[unit]) ] as const);
      axis.labels = said ?? [];
      if (said && widest(said) * said.length <= long * 1.1) return;
      if (said && !look.turn) return void (axis.turn = -45);
      for (const [many, of] of fits) {
        if ((axis.n * row) / long > many * { days: 1, months: 30.4, years: 365 }[of] / { days: 1, months: 30.4, years: 365 }[unit]) continue; // surely too many
        axis.labels = make(many, of);
        if (widest(axis.labels) * axis.labels.length <= long + look.size) return;
      }
      return;
    }
    const one = axis.groups.flatMap(({ series }) => series).find(({ cats }) => cats) ?? axis.groups[0].series[0];
    const { formatCode, sourceLinked } = attrs(kid(axis.one, "numFmt"));
    const code = /^(1|true)$/.test(sourceLinked ?? "1") ? undefined : formatCode;
    const textAt = (i: number) => (code && typeof one.cats?.cells[i] === "number" ? worded(one.cats.cells[i], code) : catText(one, i));
    const make = (every: number, wide: number) => Array.from({ length: Math.ceil(axis.n / every) }, (_, k) => ({ at: inPlaces(axis, k * every), block: write(textAt(k * every), look, wide) }));
    const said = num(val(axis.one, "tickLblSkip"));
    let every = Math.max(1, Math.round(said ?? Math.ceil((row * 0.95) / slot)), Math.ceil(axis.n / 1000));
    if (upright) return void (axis.labels = make(every, axis.turn ? Infinity : room));
    if (look.turn === undefined && slot * every >= row) {
      const wide = slot * every * 0.96;
      const words = Array.from({ length: Math.ceil(axis.n / every) }, (_, k) => textAt(k * every)).flatMap((text) => text.split(/\s+/)).map((word) => write(word, look).w);
      axis.labels = make(every, wide);
      if (Math.max(...words) <= wide && Math.max(...axis.labels.map(({ block }) => block.h)) <= Math.min(room, row * 4)) return;
      axis.labels = make(every, Infinity);
      const widest = Math.max(...axis.labels.map(({ block }) => block.w));
      // Of short ones, such as years, some are left out.
      if (widest < row * 2.2 && !said) return void (axis.labels = make(every * Math.ceil((widest + look.size * 0.6) / (slot * every)), Infinity));
    }
    if (look.turn === undefined) axis.turn = slot * every >= row * 1.35 ? -45 : -90;
    if (!axis.turn) return void (axis.labels = make(every, Math.max(slot * every * 0.96, row)));
    // Turned ones that are too long end in dots.
    const most = room / Math.max(0.3, Math.abs(Math.sin(axis.turn * RIGHT)));
    axis.labels = Array.from({ length: Math.ceil(axis.n / every) }, (_, k) => {
      let text = textAt(k * every);
      let block = write(text, look);
      while (block.w > most && text.length > 3) block = write(`${(text = text.slice(0, Math.max(3, Math.floor((text.length * most) / block.w) - 1))).trimEnd()}…`, look);
      return { at: inPlaces(axis, k * every), block };
    });
  }

  function axes(given: Box) {
    for (const group of groups) axesOf(group), spansOf(group);
    const all = [...new Set(groups.flatMap(({ x, y }) => [x!, y!]))];
    for (const axis of all.filter(({ cat }) => cat)) {
      const series = axis.groups.flatMap((group) => group.series);
      axis.n = Math.max(1, ...series.map(({ values, cats }) => Math.max(values.length, cats?.cells.length ?? 0)));
      axis.between = axis.groups.some(({ kind }) => kind === "bar") || (val(axis.other.one, "crossBetween") ?? (axis.groups[0].kind === "area" ? "midCat" : "between")) === "between";
      const days = series.flatMap(({ cats }) => numbersIn(cats?.cells ?? [])).filter((day) => day !== undefined);
      if (axis.one.localName !== "dateAx" || !days.length || days.some((day) => day < 0 || day > 2958465)) continue;
      const unit = (val(axis.one, "baseTimeUnit") as Unit) ?? unitOf(days);
      const places = [num(val(kid(axis.one, "scaling"), "min")), num(val(kid(axis.one, "scaling"), "max"))].map((edge, i) => placeOf(edge ?? days.reduce((most, day) => (i ? Math.max(most, day) : Math.min(most, day))), unit, !!help.epoch1904));
      axis.dates = { unit, first: places[0] };
      axis.n = clamp(places[1] - places[0] + 1, 1, 1e6);
    }

    // Where the axes and their labels go. These say how much room is left, and that says which labels there are.
    let plot = { ...given };
    const seen = (axis: Axis, share: number) => (axis.flip ? 1 - share : share);
    /** The place of a share of an axis on the page. */
    const spot = (axis: Axis, share: number) => (axis.upright ? plot.y + plot.h * (1 - seen(axis, share)) : plot.x + plot.w * seen(axis, share));
    /** Where an axis crosses the other one, as a share of that. */
    function crossing({ one, other }: Axis) {
      const [how, at] = [val(one, "crosses"), num(val(one, "crossesAt"))];
      if (how === "min" || how === "max") return how === "max" ? 1 : 0;
      if (other.cat) return at === undefined ? 0 : clamp((at - 1) / Math.max(1, other.between ? other.n : other.n - 1));
      return clamp(shareOf(other.scale, at ?? 0));
    }
    const exactly = val(kid(kid(area, "layout"), "manualLayout"), "layoutTarget") === "inner";
    const table = kid(area, "dTable");
    const tableAxis = table && all.find(({ cat, upright, dead, n }) => cat && !upright && !dead && n <= 500);
    let placed: Placed[] = [];
    const boxOf = ({ block, x, y, across, turn }: Placed) => {
      const [cos, sin] = [Math.cos(turn * RIGHT), Math.sin(turn * RIGHT)];
      const [wide, tall] = [Math.abs(block.w * cos) + Math.abs(block.h * sin), Math.abs(block.w * sin) + Math.abs(block.h * cos)];
      const [cx, cy] = [x - ((across * block.w) / 2) * cos, y - ((across * block.w) / 2) * sin];
      return { left: cx - wide / 2, right: cx + wide / 2, top: cy - tall / 2, bottom: cy + tall / 2 };
    };
    /** Places the labels and the title of an axis. */
    function around(axis: Axis): Placed[] {
      if (axis.dead) return [];
      const { upright, other, turn, look, one } = axis;
      const at = seen(other, crossing(axis));
      const where = val(one, "tickLblPos") ?? "nextTo";
      const from = where === "low" || where === "high" ? seen(other, where === "low" ? 0 : 1) : at;
      const side = from > 0.999 ? 1 : -1; // to the right and up, or to the left and down
      const line = upright ? plot.x + plot.w * from : plot.y + plot.h * (1 - from);
      const [cos, sin] = [Math.cos(turn * RIGHT), Math.sin(turn * RIGHT)];
      const gap = TICK + look.size * 0.25;
      const beside = (far: number, block: Block, along: number, turn: number): Placed => {
        const thick = upright ? Math.abs(block.w * Math.cos(turn * RIGHT)) + Math.abs(block.h * Math.sin(turn * RIGHT)) : Math.abs(block.w * Math.sin(turn * RIGHT)) + Math.abs(block.h * Math.cos(turn * RIGHT));
        return upright ? { block, x: line + side * (far + thick / 2), y: along, across: 0, turn } : { block, x: along, y: line - side * (far + thick / 2), across: 0, turn };
      };
      const list: Placed[] = where === "none" || axis === tableAxis ? [] : axis.labels.map(({ at: share, block }) => {
        const along = spot(axis, share);
        if (upright && !turn) return { block, x: line + side * gap, y: along, across: -side, turn: 0 };
        // The end of a turned one is at its place.
        return beside(gap, block, along + (Math.abs(turn) > 5 && Math.abs(cos) > 0.1 && !upright ? -side * Math.sign(sin) * (block.w / 2) * cos : 0), turn);
      });
      const thick = () => Math.max(0, ...list.map(boxOf).map((box) => (upright ? (side < 0 ? line - box.left : box.right - line) : side < 0 ? box.bottom - line : line - box.top)));
      // Names that stand for several categories
      const above = axis.cat && list.length ? (axis.groups[0].series.find(({ cats }) => cats)?.cats?.above ?? []) : [];
      for (const level of above) {
        const far = thick() + 2;
        level.forEach(({ at, text }, i) => {
          const [low, high] = [at / axis.n, (level[i + 1]?.at ?? axis.n) / axis.n];
          const wide = (high - low) * (upright ? plot.h : plot.w);
          list.push(beside(far, write(text, look, wide), spot(axis, (low + high) / 2), upright ? -90 : 0));
        });
      }
      const [, unit] = unitsOf(axis);
      if (unit && kid(kid(one, "dispUnits"), "dispUnitsLbl")) list.push(beside(thick() + 2, write(unit, { ...look, bold: true }), upright ? plot.y + plot.h * 0.15 : plot.x + plot.w * 0.85, upright ? -90 : 0));
      const title = kid(one, "title");
      if (title) {
        const { block, turn } = titleIn(title, { ...base, bold: true, turn: undefined }, "Axis Title", (upright ? plot.h : plot.w) * 0.95, upright ? -90 : 0);
        const out = Math.max(thick(), side < 0 ? (upright ? line - plot.x : plot.y + plot.h - line) : upright ? plot.x + plot.w - line : line - plot.y);
        const its = beside(out + look.size * 0.4, block, upright ? plot.y + plot.h / 2 : plot.x + plot.w / 2, turn);
        const box = boxOf(its);
        const to = moved(title, { x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top });
        list.push(isMoved(title) ? { ...its, x: to.x + to.w / 2, y: to.y + to.h / 2 } : its);
      }
      return list;
    }
    /** A table with the numbers, under the plot. */
    const rows = groups.flatMap(({ series }) => series);
    const tableSize = () => {
      const look = textLook(table, base);
      const names = rows.map(({ name }) => write(name, look, given.w * 0.25));
      const cell = write("0", look).h * 1.25;
      return { look, names, cell, left: Math.max(...names.map(({ w }) => w)) + look.size * 2.4 };
    };
    for (let pass = 0; pass < 4; pass++) {
      for (const axis of all) labelsOf(axis, axis.upright ? plot.h : plot.w, axis.upright ? given.w * 0.35 : given.h * 0.35);
      placed = all.flatMap(around);
      if (exactly || pass === 3) break;
      const boxes = placed.map(boxOf);
      const past = (list: number[]) => Math.max(0, ...list);
      let [left, right, top, bottom] = [past(boxes.map((box) => plot.x - box.left)), past(boxes.map((box) => box.right - plot.x - plot.w)), past(boxes.map((box) => plot.y - box.top)), past(boxes.map((box) => box.bottom - plot.y - plot.h))];
      if (tableAxis) {
        const { cell, left: wide } = tableSize();
        [left, bottom] = [Math.max(left, wide), bottom + cell * (rows.length + 1)];
      }
      // Something is always left for the chart itself.
      const across = Math.min(1, (given.w * 0.8) / (left + right || 1));
      const down = Math.min(1, (given.h * 0.8) / (top + bottom || 1));
      plot = { x: given.x + left * across, y: given.y + top * down, w: given.w - (left + right) * across, h: given.h - (top + bottom) * down };
    }

    frame(plot, styleIn(area));
    const inside = ([x, y]: Point) => x >= plot.x - 1 && x <= plot.x + plot.w + 1 && y >= plot.y - 1 && y <= plot.y + plot.h + 1;
    /** Keeps a point in the plot. */
    const kept = ([x, y]: Point): Point => [clamp(x, plot.x, plot.x + plot.w), clamp(y, plot.y, plot.y + plot.h)];
    /** Lines across the plot. */
    const across = (axis: Axis, shares: number[]) => shares.map((share) => (axis.upright ? `M${n(plot.x)} ${n(spot(axis, share))}L${n(plot.x + plot.w)} ${n(spot(axis, share))}` : `M${n(spot(axis, share))} ${n(plot.y)}L${n(spot(axis, share))} ${n(plot.y + plot.h)}`)).join("");
    /** Where the ticks are. */
    function ticks(axis: Axis, small = false): number[] {
      const { scale, one, cat } = axis;
      if (cat) {
        if (axis.dates) return small ? [] : axis.labels.map(({ at }) => at - (axis.between ? 0.5 / axis.n : 0));
        const slots = axis.between ? axis.n : Math.max(1, axis.n - 1);
        const every = Math.max(1, num(val(one, "tickMarkSkip")) ?? 1, Math.ceil((2 * slots) / (axis.upright ? plot.h : plot.w)));
        return Array.from({ length: Math.floor(slots / every) + 1 }, (_, i) => (small ? (i + 0.5) * every : i * every) / slots).filter((share) => share <= 1);
      }
      if (!small) return ticksOf(scale).map((value) => shareOf(scale, value));
      if (scale.log) return ticksOf(scale).flatMap((value) => Array.from({ length: Math.max(0, Math.floor(scale.log!) - 2) }, (_, i) => shareOf(scale, value * (i + 2)))).filter((share) => share < 1);
      return ticksOf({ ...scale, step: Math.max(num(val(one, "minorUnit")) ?? scale.step / 5, (scale.high - scale.low) / 500) }).map((value) => shareOf(scale, value));
    }
    for (const small of [true, false]) for (const axis of all) {
      const grid = kid(axis.one, small ? "minorGridlines" : "majorGridlines");
      if (grid && !axis.dead) add(across(axis, ticks(axis, small)), { line: styleIn(grid, { line: ink(small ? "#d9d9d9" : GRAY) }).line });
      else if (grid) add(across(axis, ticks(axis, small)), { line: styleIn(grid, { line: ink(GRAY) }).line });
    }

    const drawn = groups.toSorted((a, b) => all.indexOf(a.y!) - all.indexOf(b.y!) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    for (const group of drawn) if (group.kind === "area") areas(group);
    for (const group of drawn) if (group.kind === "bar") bars(group);
    for (const axis of all) if (!axis.dead) {
      const { upright, other, one } = axis;
      const at = seen(other, crossing(axis));
      const side = at > 0.999 ? 1 : -1;
      const line = styleIn(one, { line: ink(GRAY) }).line;
      const place = upright ? plot.x + plot.w * at : plot.y + plot.h * (1 - at);
      let d = upright ? `M${n(place)} ${n(plot.y)}L${n(place)} ${n(plot.y + plot.h)}` : `M${n(plot.x)} ${n(place)}L${n(plot.x + plot.w)} ${n(place)}`;
      for (const [name, usual, long] of [["majorTickMark", "out", TICK], ["minorTickMark", "none", TICK * 0.6]] as const) {
        const kind = val(one, name) ?? usual;
        if (kind === "none") continue;
        const [out, into] = [kind === "in" ? 0 : long * side, kind === "out" ? 0 : -long * side];
        for (const share of ticks(axis, name === "minorTickMark")) d += upright ? `M${n(place + out)} ${n(spot(axis, share))}L${n(place + into)} ${n(spot(axis, share))}` : `M${n(spot(axis, share))} ${n(place - out)}L${n(spot(axis, share))} ${n(place - into)}`;
      }
      // Lines between names that stand for several categories
      const above = axis.cat && axis !== tableAxis && val(one, "tickLblPos") !== "none" ? (axis.groups[0].series.find(({ cats }) => cats)?.cats?.above ?? []) : [];
      const far = above.length ? Math.max(...around(axis).slice(0, axis.labels.length).map(boxOf).map((box) => (upright ? place - box.left : box.bottom - place))) : 0;
      above.forEach((level, k) => {
        const long = far + (k + 1) * axis.look.size * 1.4;
        for (const share of [...level.map(({ at }) => at / axis.n), 1]) d += upright ? `M${n(place)} ${n(spot(axis, share))}L${n(place - long)} ${n(spot(axis, share))}` : `M${n(spot(axis, share))} ${n(place)}L${n(spot(axis, share))} ${n(place + long)}`;
      });
      add(d, { line });
    }
    for (const group of drawn) if (group.kind === "line") lines(group);
    for (const group of drawn) if (group.kind === "scatter") lines(group);
    for (const group of drawn) if (group.kind === "bubble") bubbles(group);
    for (const group of drawn) for (const one of group.series) more(group, one);
    for (const { block, x, y, across, turn } of placed) put(block, x, y, across, 0, turn);
    if (tableAxis) numbers();

    /** Where a value is on the page: along the categories, and at the value. */
    function pointOf({ lies, x, y }: Group, along: number, value: number): Point {
      const [a, b] = [spot(x!, along), spot(y!, clamp(shareOf(y!.scale, value), -9, 10))];
      return lies ? [b, a] : [a, b];
    }
    /** How far along its axis each point of a series is. */
    function alongOf({ kind, x }: Group, one: Series): (number | undefined)[] {
      if (kind === "scatter" || kind === "bubble") return acrossOf(one).map((value) => (value === undefined ? undefined : clamp(shareOf(x!.scale, value), -9, 10)));
      const { dates } = x!;
      if (!dates) return one.values.map((_, i) => inPlaces(x!, i));
      return one.values.map((_, i) => {
        const day = (one.cats ?? groups.flatMap(({ series }) => series).find(({ cats }) => cats)?.cats)?.cells[i];
        return typeof day === "number" ? inPlaces(x!, placeOf(day, dates.unit, !!help.epoch1904) - dates.first) : undefined;
      });
    }
    /** Collects shapes that look the same in one path. */
    function bunch() {
      const looks = new Map<string, { style: Style; d: string }>();
      const all: { style: Style; d: string }[] = [];
      return {
        put(d: string, style: Style) {
          const key = JSON.stringify(style);
          const one = looks.get(key);
          if (one && one.d.length < 2e4) return void (one.d += d); // PDF readers are slow with very long paths
          all.push({ style, d });
          looks.set(key, all.at(-1)!);
        },
        done: () => all.forEach(({ d, style }) => add(d, style)),
      };
    }

    function areas(group: Group) {
      const base = crossing(group.x!);
      const floor = group.y!.scale.log ? group.y!.scale.low * (group.y!.scale.high / group.y!.scale.low) ** base : group.y!.scale.low + base * (group.y!.scale.high - group.y!.scale.low);
      for (const one of group.series) {
        const along = alongOf(group, one);
        const points = one.spans.flatMap((span, i) => (span && along[i] !== undefined ? [{ i, at: along[i], from: group.stacked ? span[0] : floor, to: span[1] }] : [])).sort((a, b) => a.at - b.at);
        if (!points.length) continue;
        const [top, bottom] = [points.map(({ at, to }) => kept(pointOf(group, at, to))), points.map(({ at, from }) => kept(pointOf(group, at, from)))];
        add(`${lineOf([...top, ...bottom.toReversed()])}Z`, fillFor(group, one, -1));
        points.forEach(({ i }, k) => {
          const found = labelOf(group, one, i);
          if (found) label(found, top[k][0], (top[k][1] + bottom[k][1]) / 2);
        });
      }
      drops(group);
    }

    function bars(group: Group) {
      const { series, stacked, lies, one: said, x, y } = group;
      const many = stacked ? 1 : series.length;
      const over = stacked ? 1 : clamp((num(val(said, "overlap")) ?? 0) / 100, -1, 1);
      const slot = 1 / x!.n;
      const wide = Math.max(slot / (many - (many - 1) * over + gapOf(said)), 0.5 / (lies ? plot.h : plot.w)); // very thin bars would look pale
      const base = crossing(x!);
      const joins = bunch();
      series.forEach((one, k) => {
        const shapes = bunch();
        const along = alongOf(group, one);
        const start = stacked ? 0 : k * wide * (1 - over);
        const whole = stacked ? wide : wide * (many - (many - 1) * over);
        let before: { i: number; end: Point } | undefined;
        one.spans.forEach((span, i) => {
          if (!span || along[i] === undefined || along[i] < 0 || along[i] > 1) return;
          const left = along[i] - whole / 2 + start;
          const [from, to] = [stacked ? shareOf(y!.scale, span[0]) : base, shareOf(y!.scale, span[1])].map((share) => clamp(share));
          const at = (share: number, side: number): Point => (lies ? [spot(y!, share), spot(x!, side)] : [spot(x!, side), spot(y!, share)]);
          const [a, b] = [at(from, left), at(to, left + wide)];
          if (from !== to) shapes.put(boxAt(a, b), fillFor(group, one, i));
          const serLines = stacked && kid(said, "serLines");
          if (serLines && before?.i === i - 1) joins.put(pen().m(...before.end).l(...at(to, left)).d, { line: styleIn(serLines, { line: ink(GRAY) }).line });
          before = { i, end: b };
          const found = labelOf(group, one, i);
          if (!found) return;
          const place = found.at ?? (stacked ? "ctr" : "outEnd");
          const [end, foot] = lies ? [b[0], a[0]] : [b[1], a[1]];
          const way = end === foot ? ((span[1] < 0) !== !!y!.flip !== !lies ? -1 : 1) : Math.sign(end - foot);
          const spotAt = place === "ctr" ? (foot + end) / 2 : place === "inBase" ? foot + way * 2 : place === "inEnd" ? end - way * 2 : end + way * 2;
          const edge = place === "ctr" ? 0 : place === "inEnd" ? way : -way;
          const middle = lies ? (a[1] + b[1]) / 2 : (a[0] + b[0]) / 2;
          if (lies) label(found, spotAt, middle, edge, 0);
          else label(found, middle, spotAt, 0, edge);
        });
        shapes.done();
      });
      joins.done();
    }

    /** Lines from points down to the axis, and between the highest and the lowest one. */
    function drops(group: Group) {
      const { one, series, x } = group;
      const [drop, reach, between] = ["dropLines", "hiLowLines", "upDownBars"].map((name) => kid(one, name));
      if (!drop && !reach && !between) return;
      const along = alongOf(group, series[0]);
      const columns = along.flatMap((at, i) => {
        const values = series.flatMap(({ spans }) => (spans[i] ? [spans[i][1]] : []));
        return at === undefined || !values.length ? [] : [{ i, at, values }];
      });
      const line = (one: Element) => ({ line: styleIn(one, { line: ink("#000000") }).line });
      const link = (at: number, from: Point, to: Point) => (at >= 0 && at <= 1 ? lineIn([kept(from), kept(to)], plot, false) : "");
      if (drop) add(columns.map(({ at, values }) => link(at, pointOf(group, at, Math.max(...values)), ((point: Point): Point => [point[0], spot(group.y!, crossing(x!))])(pointOf(group, at, 0)))).join(""), line(drop));
      if (reach) add(columns.map(({ at, values }) => link(at, pointOf(group, at, Math.max(...values)), pointOf(group, at, Math.min(...values)))).join(""), line(reach));
      if (!between || series.length < 2) return;
      const wide = 1 / x!.n / (1 + gapOf(between));
      for (const [name, color, up] of [["upBars", "#ffffff", true], ["downBars", "#404040", false]] as const) {
        const its = columns.flatMap(({ i, at }) => {
          const [from, to] = [series[0].spans[i]?.[1], series.at(-1)!.spans[i]?.[1]];
          return from === undefined || to === undefined || to >= from !== up ? [] : [boxAt(kept(pointOf(group, at - wide / 2, from)), kept(pointOf(group, at + wide / 2, to)))];
        });
        if (kid(between, name)) add(its.join(""), styleIn(kid(between, name), { fill: { color, alpha: 1 }, line: ink("#000000") }));
      }
    }

    function lines(group: Group) {
      drops(group);
      for (const one of group.series) {
        const along = alongOf(group, one);
        const smooth = isOn(one.one, "smooth");
        let points = one.spans.map((span, i) => (span && along[i] !== undefined ? { i, at: pointOf(group, along[i], span[1]) } : undefined));
        if (blanks === "span") points = points.filter(Boolean);
        if (group.x!.dates) points = points.filter((point) => !!point).sort((a, b) => a.at[0] - b.at[0]);
        const line = lineFor(group, one);
        // Parts of a line can have a look of their own.
        const own = pointsIn.get(one.one)!;
        const pieces: Point[][] = [];
        const apart = bunch();
        points.forEach((point, k) => {
          const before = points[k - 1];
          if (!point) return;
          if (!before) return void pieces.push([point.at]);
          if (kid(own.get(point.i), "spPr") && !smooth) {
            apart.put(lineIn([before.at, point.at], plot, false), { line: lineFor(group, one, point.i) });
            pieces.push([point.at]);
          } else pieces.at(-1)!.push(point.at);
        });
        if (line) add(pieces.map((piece) => (piece.length > 1 ? lineIn(piece, plot, smooth) : "")).join(""), { line });
        apart.done();
        const dots = points.filter((point) => !!point && inside(point.at));
        const usual = signs(group, one);
        mark(usual, dots.filter((point) => !own.has(point!.i)).map((point) => point!.at));
        for (const point of dots) {
          const { i, at } = point!;
          if (own.has(i)) mark(signs(group, one, i), [at]);
          const found = labelOf(group, one, i);
          if (!found) continue;
          const far = (usual ? usual.size / 2 : 0) + 3;
          const [dx, dy] = { t: [0, -1], b: [0, 1], l: [-1, 0], ctr: [0, 0] }[found.at as "t"] ?? [1, 0];
          label(found, at[0] + dx * far, at[1] + dy * far, -dx, -dy);
        }
      }
    }

    function bubbles(group: Group) {
      const { one: said, series } = group;
      const sizes = series.flatMap(({ sizes }) => numbersIn(sizes)).map((size) => Math.abs(size ?? 0));
      const most = sizes.reduce((most, size) => Math.max(most, size), 0) || 1;
      const largest = (Math.min(plot.w, plot.h) * 0.25 * (num(val(said, "bubbleScale")) ?? 100)) / 100 / 2;
      for (const one of series) {
        const along = alongOf(group, one);
        const shapes = bunch();
        one.spans.forEach((span, i) => {
          const size = one.sizes.length ? one.sizes[i] : most;
          if (!span || along[i] === undefined || typeof size !== "number" || (size <= 0 && !isOn(said, "showNegBubbles"))) return;
          const at = pointOf(group, along[i], span[1]);
          if (!inside(at)) return;
          const share = Math.abs(size) / most;
          const r = largest * (val(said, "sizeRepresents") === "w" ? share : Math.sqrt(share));
          shapes.put(pen().m(at[0] + r, at[1]).a(r, r, 0, 360).z().d, fillFor(group, one, i));
          const found = labelOf(group, one, i);
          if (!found) return;
          const [dx, dy] = { t: [0, -1], b: [0, 1], l: [-1, 0], ctr: [0, 0] }[found.at as "t"] ?? [1, 0];
          label(found, at[0] + dx * (r + 2), at[1] + dy * (r + 2), -dx, -dy);
        });
        shapes.done();
      }
    }

    /** Error bars and trends. */
    function more(group: Group, one: Series) {
      const along = alongOf(group, one);
      const { x, y, lies, kind } = group;
      const free = kind === "scatter" || kind === "bubble";
      const many = group.stacked || kind !== "bar" ? 1 : group.series.length;
      // The middle of a bar isn't the middle of its place.
      const over = clamp((num(val(group.one, "overlap")) ?? 0) / 100, -1, 1);
      const wide = 1 / x!.n / (many - (many - 1) * over + gapOf(group.one));
      const shift = many > 1 ? (group.series.indexOf(one) - (many - 1) / 2) * wide * (1 - over) : 0;
      for (const bars of kids(one.one, "errBars")) {
        const flat = val(bars, "errDir") === "x" && free;
        const values = flat ? acrossOf(one) : one.spans.map((span) => span?.[1]);
        const reach = reachOf(bars, values);
        let d = "";
        values.forEach((value, i) => {
          const [at, span] = [along[i], one.spans[i]];
          if (value === undefined || at === undefined || !span) return;
          const ends = reach(value, i);
          const [a, b] = ends.map((end) => (flat ? pointOf(group, shareOf(x!.scale, end), span[1]) : pointOf(group, at + shift, end)));
          d += lineIn([a, b], plot, false);
          if (isOn(bars, "noEndCap")) return;
          const level = flat || lies;
          for (const [k, end] of [a, b].entries()) if (ends[k] !== value) d += lineIn(level ? [[end[0], end[1] - 3], [end[0], end[1] + 3]] : [[end[0] - 3, end[1]], [end[0] + 3, end[1]]], plot, false);
        });
        add(d, { line: styleIn(bars, { line: ink("#000000") }).line });
      }
      for (const trend of kids(one.one, "trendline")) {
        const xs = free ? acrossOf(one) : one.values.map((_, i) => (x!.dates && typeof one.cats?.cells[i] === "number" ? (one.cats.cells[i] as number) : i + 1));
        const all = xs.flatMap((at, i): Point[] => (at === undefined || one.values[i] === undefined ? [] : [[at, one.values[i]!]])).sort((a, b) => a[0] - b[0]);
        const shareAt = (at: number) => (free ? shareOf(x!.scale, at) : x!.dates ? inPlaces(x!, placeOf(at, x!.dates.unit, !!help.epoch1904) - x!.dates.first) : inPlaces(x!, at - 1));
        const type = val(trend, "trendlineType") ?? "linear";
        const { line } = styleIn(trend, { line: { ...ink("#000000", 1), cap: 1 } });
        if (type === "movingAvg") {
          const period = clamp(Math.round(num(val(trend, "period")) ?? 2), 2, 255);
          const points = all.slice(period - 1).map(([at], i) => pointOf(group, shareAt(at), all.slice(i, i + period).reduce((sum, [, value]) => sum + value, 0) / period));
          if (points.length > 1) add(lineIn(points, plot, false), { line });
          continue;
        }
        const fit = trendOf(all, type === "linear" ? "linear" : type, num(val(trend, "order")) ?? 2, num(val(trend, "intercept")));
        if (!fit) continue;
        const [from, to] = [all[0][0] - (num(val(trend, "backward")) ?? 0), all.at(-1)![0] + (num(val(trend, "forward")) ?? 0)];
        const steps = type === "linear" ? 1 : 80;
        const points = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps).flatMap((at) => {
          const value = fit.at(at);
          return Number.isFinite(value) ? [pointOf(group, shareAt(at), value)] : [];
        });
        if (points.length > 1) add(lineIn(points, plot, false), { line });
        const text = [isOn(trend, "dispEq") && fit.equation, isOn(trend, "dispRSqr") && `R² = ${Number(fit.square.toFixed(4))}`].filter(Boolean).join("\n");
        if (!text) continue;
        const [px, py] = kept(points.at(-1) ?? [plot.x, plot.y]);
        const block = write(text, textLook(kid(trend, "trendlineLbl"), base));
        const box = moved(kid(trend, "trendlineLbl"), { x: Math.min(px, plot.x + plot.w) - block.w - 4, y: Math.max(plot.y, py - block.h - 6), w: block.w, h: block.h });
        later.push(() => put(block, box.x + block.w / 2, box.y + block.h / 2));
      }
    }

    function numbers() {
      const { look, names, cell, left } = tableSize();
      const all = rows;
      const [top, slot] = [plot.y + plot.h, plot.w / tableAxis!.n];
      const line = styleIn(table, { line: ink(GRAY) }).line;
      const bottom = top + cell * (all.length + 1);
      let d = "";
      if (isOn(table, "showOutline")) d += `M${n(plot.x)} ${n(top)}L${n(plot.x + plot.w)} ${n(top)}L${n(plot.x + plot.w)} ${n(bottom)}L${n(plot.x - left)} ${n(bottom)}L${n(plot.x - left)} ${n(top + cell)}M${n(plot.x)} ${n(top)}L${n(plot.x)} ${n(bottom)}`;
      if (isOn(table, "showHorzBorder")) for (let i = 1; i <= all.length; i++) d += `M${n(plot.x - left)} ${n(top + cell * i)}L${n(plot.x + plot.w)} ${n(top + cell * i)}`;
      if (isOn(table, "showVertBorder")) for (let i = 1; i < tableAxis!.n; i++) d += `M${n(plot.x + slot * i)} ${n(top)}L${n(plot.x + slot * i)} ${n(bottom)}`;
      add(d, { line });
      const fit = (text: string): Block => {
        const block = write(text, look);
        return block.w <= slot * 0.96 ? block : write(text, { ...look, size: Math.max(2, (look.size * slot * 0.96) / block.w) });
      };
      for (let i = 0; i < tableAxis!.n; i++) put(fit(catText(all.find(({ cats }) => cats) ?? all[0], i)), spot(tableAxis!, inPlaces(tableAxis!, i)), top + cell / 2);
      all.forEach((one, k) => {
        const y = top + cell * (k + 1.5);
        const group = groups.find(({ series }) => series.includes(one))!;
        if (isOn(table, "showKeys")) {
          const x = plot.x - left + look.size;
          if (group.kind === "bar" || group.kind === "area") frame({ x: x - look.size * 0.28, y: y - look.size * 0.28, w: look.size * 0.56, h: look.size * 0.56 }, fillFor(group, one, -1));
          else add(pen().m(x - look.size * 0.7, y).l(x + look.size * 0.7, y).d, { line: lineFor(group, one) }), mark(signs(group, one), [[x, y]]);
        }
        put(names[k], plot.x - 3, y, 1);
        one.values.forEach((value, i) => value !== undefined && put(fit(worded(value, one.code)), spot(tableAxis!, inPlaces(tableAxis!, i)), y));
      });
    }
  }

  function trendName(trend: Element, { name }: Series) {
    const said = kid(trend, "name")?.textContent;
    const kind = { exp: "Expon.", log: "Log.", poly: "Poly.", power: "Power", movingAvg: `${val(trend, "period") ?? 2} per. Mov. Avg.` }[val(trend, "trendlineType") as "exp"] ?? "Linear";
    return said || `${kind} (${name})`;
  }
}

// shortcut: shapes that someone drew on top of a chart aren't there, read its `userShapes` when someone misses them
/** Draws the chart that a `graphicData` points to. */
export function chartIn({ xml, linksOf, partOf }: Office, links: Links, data: Element | undefined, w: number, h: number, help: ChartHelp) {
  const link = links.get(attrs(kid(data, "chart")).id);
  const root = link && !link.outside ? xml(link.target) : undefined;
  if (!root || !(w > 0 && h > 0)) return undefined;
  const own = xml(partOf(linksOf(link!.target), "themeOverride"));
  try {
    return drawChart(root, w, h, own ? { ...help, theme: { ...help.theme, colors: { ...help.theme.colors, ...themeOf(own).colors } } } : help);
  } catch (error) {
    console.error(error); // one odd chart doesn't stop the rest of the file
    return undefined;
  }
}

/** A chart as HTML. */
export function chartHtml({ parts, texts }: Chart, w: number, h: number) {
  const inked = (name: string, paint: Paint | undefined) => (paint ? ` ${name}="${paint.color}" ${name}-opacity="${paint.alpha}"` : name === "fill" ? ' fill="none"' : "");
  const paths = parts.map(({ d, fill, line }) => `<path d="${d}"${inked("fill", fill)}${inked("stroke", line)}${line ? ` stroke-width="${n(line.thick)}" stroke-linecap="${["butt", "round", "square"][line.cap]}"${line.dash.length ? ` stroke-dasharray="${line.dash.map((part) => n(part * Math.max(line.thick, 0.5))).join(" ")}"` : ""}` : ""}/>`);
  const words = texts.map(({ html, x, y, w, h, turn }) => `<div data-office-turn="${n(turn)}" style="position:absolute;left:${n(x - w / 2)}pt;top:${n(y - h / 2)}pt;width:${n(w)}pt;height:${n(h)}pt">${html}</div>`);
  return `<div style="position:relative;width:${n(w)}pt;height:${n(h)}pt;text-align:left;text-indent:0;letter-spacing:0;word-spacing:0;direction:ltr"><svg xmlns="http://www.w3.org/2000/svg" data-office-chart viewBox="0 0 ${n(w)} ${n(h)}" style="position:absolute;left:0;top:0;width:${n(w)}pt;height:${n(h)}pt">${paths.join("")}</svg>${words.join("")}</div>`;
}

/** Draws the small chart in a cell. `all`: the values of every chart in its group. */
export function drawSparkline(group: Element, cells: Cells, all: () => Cells[], w: number, h: number, colorIn: (one: Element | undefined) => string | undefined): Chart {
  const parts: Chart["parts"] = [];
  const said = attrs(group);
  const has = (name: string) => /^(1|true)$/.test(said[name] ?? "");
  const color = (name: string, usual = "#376092"): Paint => ({ color: colorIn(kid(group, name)) ?? usual, alpha: 1 });
  const { type = "line", displayEmptyCellsAs: empty = "zero" } = said;
  let points = cells.map((value, i) => ({ i, value: typeof value === "number" ? value : empty === "zero" ? 0 : undefined }));
  if (empty === "span") points = points.filter(({ value }) => value !== undefined);
  const values = (some: Cells) => some.filter((value) => typeof value === "number");
  const own = values(cells);
  if (!own.length) return { parts, texts: [] };
  const edge = (which: "min" | "max") => {
    const kind = said[`${which}AxisType`];
    const most = (list: number[]) => list.reduce((a, b) => Math[which](a, b));
    return kind === "custom" ? (num(said[which === "min" ? "manualMin" : "manualMax"]) ?? 0) : most(kind === "group" ? values(all().flat()) : own);
  };
  const [low, high] = type === "stacked" ? [-1, 1] : [edge("min"), edge("max")];
  const [padX, padY] = [Math.min(3, w * 0.05), Math.min(3, h * 0.12)];
  const [wide, tall] = [w - padX * 2, h - padY * 2];
  const y = (value: number) => padY + tall * (1 - (high > low ? clamp((value - low) / (high - low)) : 0.5));
  const place = (i: number, shift: number) => ((share) => padX + wide * (has("rightToLeft") ? 1 - share : share))((i + shift) / Math.max(1, type === "line" ? cells.length - 1 : cells.length));
  /** Points that stand out have a color of their own. */
  const special = (i: number, value: number) =>
    [["first", "colorFirst", i === cells.findIndex((one) => typeof one === "number")], ["last", "colorLast", i === cells.findLastIndex((one) => typeof one === "number")], ["high", "colorHigh", value === Math.max(...own)], ["low", "colorLow", value === Math.min(...own)], ["negative", "colorNegative", value < 0]]
      .flatMap(([name, look, is]) => (is && has(name as string) ? [color(look as string, "#d00000")] : []))[0];
  const thin = (one: Paint, thick: number) => ({ ...one, thick, dash: [], cap: 1 });
  if (type === "line") {
    const pieces: Point[][] = [[]];
    for (const { i, value } of points) {
      if (value === undefined) pieces.push([]);
      else pieces.at(-1)!.push([place(i, 0), y(value)]);
    }
    parts.push({ d: pieces.map((piece) => (piece.length > 1 ? lineIn(piece, { x: -9, y: -9, w: w + 18, h: h + 18 }, false) : "")).join(""), line: thin(color("colorSeries"), num(said.lineWeight) ?? 0.75) });
    const r = Math.max(1.1, (num(said.lineWeight) ?? 0.75) * 1.3);
    for (const { i, value } of points) {
      const fill = value === undefined ? undefined : (special(i, value) ?? (has("markers") ? color("colorMarkers") : undefined));
      if (fill) parts.push({ d: pen().m(place(i, 0) + r, y(value!)).a(r, r, 0, 360).z().d, fill });
    }
  } else {
    const zero = type === "stacked" ? h / 2 : y(clamp(0, low, high));
    for (const { i, value } of points) {
      if (!value) continue;
      const end = type === "stacked" ? (value > 0 ? padY : h - padY) : value > 0 ? Math.min(y(value), zero - 0.8) : Math.max(y(value), zero + 0.8);
      const [from, to] = [place(i, 0.12), place(i, 0.88)];
      parts.push({ d: `M${n(from)} ${n(zero)}L${n(to)} ${n(zero)}L${n(to)} ${n(end)}L${n(from)} ${n(end)}Z`, fill: special(i, value) ?? color("colorSeries") });
    }
  }
  if (has("displayXAxis") && (type === "stacked" || (low < 0 && high > 0))) {
    const at = type === "stacked" ? h / 2 : y(0);
    parts.push({ d: `M${n(padX)} ${n(at)}L${n(w - padX)} ${n(at)}`, line: thin(color("colorAxis", "#000000"), 0.5) });
  }
  return { parts, texts: [] };
}
