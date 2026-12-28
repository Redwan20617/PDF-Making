import { attrs, kids } from "./word-xml";

// The outlines of the shapes in Office files, by the names and measures of the file format (ECMA-376, part 1, 20.1.10.56).
/** One of the areas or lines of a shape, as an SVG path of M, L, C and Z. */
export type Part = { d: string; /** Parts of it that lie on each other don't make holes. */ whole?: true; /** How much lighter (up to 1) or darker (down to -1) it is than the shape. */ fill?: number | false; line?: false };
export type Outline = { parts: Part[]; /** Where text goes: left, top, right, bottom. Everywhere when missing. */ text?: number[] };

const n = (value: number) => String(Math.round(value * 100) / 100);
const RIGHT = Math.PI / 180;

/** Draws a path. Angles are degrees, clockwise from the right. */
export function pen() {
  let d = "";
  let [x, y] = [0, 0];
  const self = {
    m: (...at: number[]) => ((d += `M${at.map(n).join(" ")}`), ([x, y] = at), self),
    l: (...points: number[]) => {
      for (let i = 0; i < points.length; i += 2) (d += `L${n(points[i])} ${n(points[i + 1])}`), ([x, y] = points.slice(i));
      return self;
    },
    c: (...at: number[]) => ((d += `C${at.map(n).join(" ")}`), ([x, y] = at.slice(4)), self),
    q: (a: number, b: number, to: number, down: number) => self.c(x + (2 / 3) * (a - x), y + (2 / 3) * (b - y), to + (2 / 3) * (a - to), down + (2 / 3) * (b - down), to, down),
    /** A part of an ellipse, from where the pen is. */
    a: (rx: number, ry: number, start: number, sweep: number) => {
      // The angles are the ones someone sees, also when the ellipse is wide.
      const real = (angle: number) => Math.atan2(rx * Math.sin(angle * RIGHT), ry * Math.cos(angle * RIGHT)) + 2 * Math.PI * Math.round((angle * RIGHT - Math.atan2(rx * Math.sin(angle * RIGHT), ry * Math.cos(angle * RIGHT))) / (2 * Math.PI));
      if (!rx || !ry || !sweep) return self;
      const [from, to] = [real(start), real(start + sweep)];
      const [cx, cy] = [x - rx * Math.cos(from), y - ry * Math.sin(from)];
      const steps = Math.ceil(Math.abs(to - from) / (Math.PI / 2) - 1e-6);
      const step = (to - from) / steps;
      const reach = (4 / 3) * Math.tan(step / 4);
      for (let i = 0; i < steps; i++) {
        const [a, b] = [from + i * step, from + (i + 1) * step];
        self.c(cx + rx * (Math.cos(a) - reach * Math.sin(a)), cy + ry * (Math.sin(a) + reach * Math.cos(a)), cx + rx * (Math.cos(b) + reach * Math.sin(b)), cy + ry * (Math.sin(b) - reach * Math.cos(b)), cx + rx * Math.cos(b), cy + ry * Math.sin(b));
      }
      return self;
    },
    z: () => ((d += "Z"), self),
    get d() {
      return d;
    },
  };
  return self;
}
const poly = (...points: number[]) => pen().m(points[0], points[1]).l(...points.slice(2)).z().d;
const open = (...points: number[]) => pen().m(points[0], points[1]).l(...points.slice(2)).d;
const oval = (cx: number, cy: number, rx: number, ry: number, back = false) => pen().m(cx - rx, cy).a(rx, ry, 180, back ? -360 : 360).z().d;
/** The same path elsewhere, such as in a mirror. */
const moved = (d: string, to: (x: number, y: number) => number[]) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => to(Number(x), Number(y)).map(n).join(" "));

const LIGHT = 0.2;
const DARK = -0.2;
/** Points on a grid of `size` by `size`. */
const GRID: Record<string, [size: number, points: number[]]> = {
  rtTriangle: [1, [0, 0, 1, 1, 0, 1]],
  diamond: [2, [1, 0, 2, 1, 1, 2, 0, 1]],
  flowChartDecision: [2, [1, 0, 2, 1, 1, 2, 0, 1]],
  flowChartExtract: [2, [1, 0, 2, 2, 0, 2]],
  flowChartMerge: [2, [0, 0, 2, 0, 1, 2]],
  flowChartCollate: [2, [0, 0, 2, 0, 1, 1, 2, 2, 0, 2, 1, 1]],
  flowChartInputOutput: [5, [1, 0, 5, 0, 4, 5, 0, 5]],
  flowChartManualInput: [5, [0, 1, 5, 0, 5, 5, 0, 5]],
  flowChartManualOperation: [5, [0, 0, 5, 0, 4, 5, 1, 5]],
  flowChartPunchedCard: [5, [0, 1, 1, 0, 5, 0, 5, 5, 0, 5]],
  flowChartPreparation: [10, [0, 5, 2, 0, 8, 0, 10, 5, 8, 10, 2, 10]],
  flowChartOffpageConnector: [10, [0, 0, 10, 0, 10, 8, 5, 10, 0, 8]],
  dodecagon: [21600, [0, 7906, 2894, 2894, 7906, 0, 13694, 0, 18706, 2894, 21600, 7906, 21600, 13694, 18706, 18706, 13694, 21600, 7906, 21600, 2894, 18706, 0, 13694]],
  irregularSeal1: [21600, [10800, 5800, 14522, 0, 14155, 5325, 18380, 4457, 16702, 7315, 21097, 8137, 17607, 10475, 21600, 13290, 16837, 12942, 18145, 18095, 14020, 14457, 13247, 19737, 10532, 14935, 8485, 21600, 7715, 15627, 4762, 17617, 5667, 13937, 135, 14587, 3722, 11775, 0, 8615, 4627, 7617, 370, 2295, 7312, 6320, 8352, 2295]],
  irregularSeal2: [21600, [11462, 4342, 14790, 0, 14525, 5777, 18007, 3172, 16380, 6532, 21600, 6645, 16985, 9402, 18270, 11290, 16380, 12310, 18877, 15632, 14640, 14350, 14942, 17370, 12180, 15935, 11612, 18842, 9872, 17370, 8700, 19712, 7527, 18125, 4917, 21600, 4805, 18240, 1285, 17825, 3330, 15370, 0, 12877, 3935, 11592, 1172, 8270, 5372, 7817, 4502, 3625, 8550, 6382, 9722, 1887]],
  lightningBolt: [21600, [8472, 0, 12860, 6080, 11050, 6797, 16577, 12007, 14767, 12877, 21600, 21600, 10012, 14915, 12222, 13987, 5022, 9705, 7602, 8382, 0, 3890]],
};
/** Where text goes in some shapes, as shares of the width and the height. */
const TEXT: Record<string, number[]> = {
  rtTriangle: [1 / 12, 7 / 12, 7 / 12, 11 / 12],
  diamond: [0.25, 0.25, 0.75, 0.75],
  flowChartDecision: [0.25, 0.25, 0.75, 0.75],
  flowChartExtract: [0.25, 0.5, 0.75, 1],
  flowChartMerge: [0.25, 0, 0.75, 0.5],
  flowChartCollate: [0.25, 0.25, 0.75, 0.75],
  flowChartInputOutput: [0.2, 0, 0.8, 1],
  flowChartManualInput: [0, 0.2, 1, 1],
  flowChartManualOperation: [0.2, 0, 0.8, 1],
  flowChartPunchedCard: [0, 0.2, 1, 1],
  flowChartPreparation: [0.2, 0, 0.8, 1],
  flowChartOffpageConnector: [0, 0, 1, 0.8],
  dodecagon: [0.134, 0.134, 0.866, 0.866],
  irregularSeal1: [0.214, 0.293, 0.773, 0.645],
  irregularSeal2: [0.249, 0.295, 0.678, 0.738],
  lightningBolt: [0.41, 0.31, 0.73, 0.65],
};
/** Many-sided shapes and stars: points, where the inner points are, and how much wider and higher their circle is than the shape. */
const ROUND: Record<string, [points: number, inner?: number, wide?: number, high?: number]> = {
  pentagon: [5, undefined, 1.05146, 1.10557],
  heptagon: [7, undefined, 1.02572, 1.0521],
  star4: [4, 12500],
  star5: [5, 19098, 1.05146, 1.10557],
  star6: [6, 28868, 1.1547],
  star7: [7, 34601, 1.02572, 1.0521],
  star8: [8, 37500],
  star10: [10, 42533, 1.05146],
  star12: [12, 37500],
  star16: [16, 37500],
  star24: [24, 37500],
  star32: [32, 37500],
};
const CLOUD = [6753, 9190, -11429249, 7426832, 5333, 7267, -8646143, 5396714, 4365, 5945, -8748475, 5983381, 4857, 6595, -7859164, 7034504, 5333, 7273, -4722533, 6541615, 6775, 9220, -2776035, 7816140, 5785, 7867, 37501, 6842000, 6752, 9215, 1347096, 6910353, 7720, 10543, 3974558, 4542661, 4360, 5918, -16496525, 8804134, 4345, 5945, -14809710, 9151131];

/** The outline of a shape `w` by `h`. Missing for a rectangle, and for shapes that we don't know. `given` are the places of its yellow handles. */
export function outline(kind: string, w: number, h: number, given: Record<string, number> = {}): Outline | undefined {
  const [cx, cy, ss] = [w / 2, h / 2, Math.min(w, h)];
  /** A handle, as a number from 0 to 1 (or an angle in degrees). */
  const adj = (at: number, usual: number, least = 0, most = Infinity) => Math.min(most, Math.max(least, (given[`adj${at}`] ?? (at === 1 ? given.adj : undefined) ?? usual) / 100000));
  const angle = (at: number, usual: number) => (given[`adj${at}`] ?? usual) / 60000;
  const one = (d: string, text?: number[]): Outline => ({ parts: [{ d }], text });
  const inOval = [cx * 0.29289, cy * 0.29289, w - cx * 0.29289, h - cy * 0.29289];
  const inside = (by: number, down = by) => [by, down, w - by, h - down];
  /** A point of an ellipse in the middle, at an angle that someone sees. */
  const onOval = (degrees: number, rx = cx, ry = cy) => {
    const real = Math.atan2(rx * Math.sin(degrees * RIGHT), ry * Math.cos(degrees * RIGHT));
    return [cx + rx * Math.cos(real), cy + ry * Math.sin(real)];
  };
  const sweep = (from: number, to: number) => (((to - from) % 360) + 360) % 360;
  /** A line that's filled, but not closed. */
  const edge = (d: string): Part[] => [{ d: `${d}Z`, line: false }, { d, fill: false }];
  /** A rectangle with its corners round (r > 0) or cut (r < 0): top left, top right, bottom right, bottom left. */
  const corners = (...[tl, tr, br, bl]: number[]) => {
    const p = pen().m(0, Math.abs(tl));
    const turn = (r: number, start: number, x: number, y: number) => (r > 0 ? p.a(r, r, start, 90) : p.l(x, y));
    turn(tl, 180, Math.abs(tl), 0).l(w - Math.abs(tr), 0);
    turn(tr, 270, w, Math.abs(tr)).l(w, h - Math.abs(br));
    turn(br, 0, w - Math.abs(br), h).l(Math.abs(bl), h);
    return turn(bl, 90, 0, h - Math.abs(bl)).z().d;
  };
  /** The shape that points to the right, turned to where `kind` says. */
  const pointing = (name: string): Outline | undefined => {
    const [, way] = /^(?:curved)?(left|up|down)/i.exec(kind) ?? [];
    const lies = !/up|down/i.test(way ?? "");
    const right = outline(name, lies ? w : h, lies ? h : w, given);
    const to = { left: (x: number, y: number) => [w - x, y], down: (x: number, y: number) => [y, x], up: (x: number, y: number) => [y, h - x] }[way!.toLowerCase()]!;
    const text = right?.text && [...to(right.text[0], right.text[1]), ...to(right.text[2], right.text[3])];
    return right && { parts: right.parts.map((part) => ({ ...part, d: moved(part.d, to) })), text: text && [Math.min(text[0], text[2]), Math.min(text[1], text[3]), Math.max(text[0], text[2]), Math.max(text[1], text[3])] };
  };

  if (GRID[kind]) {
    const [size, points] = GRID[kind];
    return one(poly(...points.map((value, i) => (value / size) * (i % 2 ? h : w))), TEXT[kind].map((share, i) => share * (i % 2 ? h : w)));
  }
  if (ROUND[kind]) {
    const [points, inner, wide = 1, high = 1] = ROUND[kind];
    const share = inner === undefined ? 1 : adj(1, inner, 0, 0.5) * 2;
    const all = Array.from({ length: points * (inner === undefined ? 1 : 2) }, (_, i) => {
      const at = (-90 + (i * 180) / (inner === undefined ? points / 2 : points)) * RIGHT;
      const far = inner !== undefined && i % 2 ? share : 1;
      return [cx + cx * wide * far * Math.cos(at), cy * high + cy * high * far * Math.sin(at)];
    });
    const room = inner === undefined ? 0.75 : share * 0.7071;
    return one(poly(...all.flat()), [cx - cx * room * wide, cy * high - cy * room * high, cx + cx * room * wide, Math.min(h, cy * high + cy * room * high)]);
  }

  switch (kind) {
    case "ellipse":
    case "flowChartConnector":
      return one(oval(cx, cy, cx, cy), inOval);
    case "roundRect":
    case "flowChartAlternateProcess": {
      const r = ss * adj(1, 16667, 0, 0.5);
      return one(corners(r, r, r, r), inside(r * 0.29289));
    }
    case "round1Rect":
      return one(corners(0, ss * adj(1, 16667, 0, 0.5), 0, 0));
    case "round2SameRect": {
      const [a, b] = [ss * adj(1, 16667, 0, 0.5), ss * adj(2, 0, 0, 0.5)];
      return one(corners(a, a, b, b), [Math.max(a, b) * 0.29289, a * 0.29289, w - Math.max(a, b) * 0.29289, h - b * 0.29289]);
    }
    case "round2DiagRect": {
      const [a, b] = [ss * adj(1, 16667, 0, 0.5), ss * adj(2, 0, 0, 0.5)];
      return one(corners(a, b, a, b), inside(Math.max(a, b) * 0.29289));
    }
    case "snip1Rect":
      return one(corners(0, -ss * adj(1, 16667, 0, 0.5), 0, 0));
    case "snip2SameRect": {
      const [a, b] = [ss * adj(1, 16667, 0, 0.5), ss * adj(2, 0, 0, 0.5)];
      return one(corners(-a, -a, -b, -b), inside(Math.max(a, b) / 2, 0));
    }
    case "snip2DiagRect": {
      const [a, b] = [ss * adj(1, 0, 0, 0.5), ss * adj(2, 16667, 0, 0.5)];
      return one(corners(-a, -b, -a, -b), inside(Math.max(a, b) / 2));
    }
    case "snipRoundRect":
      return one(corners(ss * adj(1, 16667, 0, 0.5), -ss * adj(2, 16667, 0, 0.5), 0, 0));
    case "triangle": {
      const x = w * adj(1, 50000, 0, 1);
      return one(poly(x, 0, w, h, 0, h), [x / 2, cy, x / 2 + cx, h]);
    }
    case "parallelogram": {
      const x = ss * adj(1, 25000, 0, w / ss);
      const share = (1 + (5 * x) / w) / 12;
      return one(poly(x, 0, w, 0, w - x, h, 0, h), inside(share * w, share * h));
    }
    case "trapezoid": {
      const x = ss * adj(1, 25000, 0, w / ss / 2);
      return one(poly(x, 0, w - x, 0, w, h, 0, h), [(x * 2) / 3, (h * x * 2) / w / 3, w - (x * 2) / 3, h]);
    }
    case "nonIsoscelesTrapezoid": {
      const [x, end] = [ss * adj(1, 25000, 0, w / ss / 2), w - ss * adj(2, 25000, 0, w / ss / 2)];
      return one(poly(x, 0, end, 0, w, h, 0, h), [(x * 2) / 3, (h * Math.max(x, w - end)) / w, end + (w - end) / 3, h]);
    }
    case "pieWedge":
      return one(pen().m(0, h).a(w, h, 180, 90).l(w, h).z().d, [w * 0.29289, h * 0.29289, w, h]);
    case "funnel":
      return one(pen().m(0, h / 4).a(cx, h / 4, 180, 180).l(w * 0.625, (h * 15) / 16).a(w / 8, h / 16, 0, 180).z().d + oval(cx, h / 4, cx - ss / 20, h / 4 - ss / 20, true));
    case "horizontalScroll":
    case "verticalScroll": {
      if (kind === "verticalScroll") {
        const { parts, text } = outline("horizontalScroll", h, w, given)!;
        return { parts: parts.map((part) => ({ ...part, d: moved(part.d, (x, y) => [y, x]) })), text: [text![1], text![0], text![3], text![2]] };
      }
      const y = ss * adj(1, 12500, 0, 0.25);
      const r = y / 2;
      const sheet = pen().m(0, y + r).a(r, r, 180, 90).l(w - y, y, w - y, r).a(r, r, 180, 180).l(w, h - y - r).a(r, r, 0, 90).l(y, h - y, y, h - r).a(r, r, 0, 180).z().d;
      const rolls = pen().m(w - y, y).l(w - r, y).a(r, r, 90, -90).m(w - r, y).l(w - r, r).a(r / 2, r / 2, 0, 180).m(r, y * 2).l(r, y + r).a(r / 2, r / 2, 180, 180).a(r, r, 0, 180).m(y, y + r).l(y, h - y).d;
      return { parts: [{ d: sheet }, { d: rolls, fill: false }], text: [y, y, w - r, h - y] };
    }
    case "hexagon": {
      const x = ss * adj(1, 25000, 0, w / ss / 2);
      const share = x > w / 4 ? (4 - 3 * (2 - (4 * x) / w)) / 24 + 0.125 : (2 + (8 * x) / w) / 24;
      return one(poly(0, cy, x, 0, w - x, 0, w, cy, w - x, h, x, h), inside(share * w, share * h));
    }
    case "octagon": {
      const x = ss * adj(1, 29289, 0, 0.5);
      return one(corners(-x, -x, -x, -x), inside(x / 2));
    }
    case "decagon":
      return one(poly(...Array.from({ length: 10 }, (_, i) => (180 + i * 36) * RIGHT).flatMap((at) => [cx + cx * Math.cos(at), cy + cy * 1.05146 * Math.sin(at)])), inside(w * 0.1));
    case "pie":
    case "chord":
    case "arc": {
      const [from, to] = [angle(1, { pie: 0, chord: 2700000, arc: 16200000 }[kind]), angle(2, kind === "arc" ? 0 : 16200000)];
      const p = pen().m(...onOval(from)).a(cx, cy, from, sweep(from, to));
      if (kind === "chord") return one(p.z().d, inOval);
      const line = p.d;
      const full = p.l(cx, cy).z().d;
      return kind === "pie" ? one(full, inOval) : { parts: [{ d: full, line: false }, { d: line, fill: false }], text: inOval };
    }
    case "teardrop": {
      const more = adj(1, 100000, 0, 2);
      const [x, y] = [cx + cx * more, cy - cy * more];
      return one(pen().m(0, cy).a(cx, cy, 180, 90).q((cx + x) / 2, 0, x, y).q(w, (cy + y) / 2, w, cy).a(cx, cy, 0, 90).a(cx, cy, 90, 90).z().d, inOval);
    }
    case "frame": {
      const x = ss * adj(1, 12500, 0, 0.5);
      return one(poly(0, 0, w, 0, w, h, 0, h) + poly(x, x, x, h - x, w - x, h - x, w - x, x), inside(x));
    }
    case "halfFrame": {
      const x = ss * adj(2, 33333, 0, w / ss);
      const y = Math.min(ss * adj(1, 33333), h - (h * x) / w);
      return one(poly(0, 0, w, 0, w - (y * w) / h, y, x, y, x, h - (x * h) / w, 0, h));
    }
    case "corner": {
      const [x, y] = [ss * adj(2, 50000, 0, w / ss), h - ss * adj(1, 50000, 0, h / ss)];
      return one(poly(0, 0, x, 0, x, y, w, y, w, h, 0, h), w >= h ? [0, y, w, h] : [0, 0, x, h]);
    }
    case "diagStripe": {
      const share = adj(1, 50000, 0, 1);
      return one(poly(0, h * share, w * share, 0, w, 0, 0, h), [0, 0, (w * (1 + share)) / 2, (h * (1 + share)) / 2]);
    }
    case "plus": {
      const x = ss * adj(1, 25000, 0, 0.5);
      return one(poly(0, x, x, x, x, 0, w - x, 0, w - x, x, w, x, w, h - x, w - x, h - x, w - x, h, x, h, x, h - x, 0, h - x), w > h ? [0, x, w, h - x] : [x, 0, w - x, h]);
    }
    case "plaque": {
      const r = ss * adj(1, 16667, 0, 0.5);
      return one(pen().m(0, r).a(r, r, 90, -90).l(w - r, 0).a(r, r, 180, -90).l(w, h - r).a(r, r, 270, -90).l(r, h).a(r, r, 0, -90).z().d, inside(r * 0.7071));
    }
    case "can":
    case "flowChartMagneticDisk": {
      const y = kind === "can" ? (ss * adj(1, 25000, 0, (h / ss) * 0.5)) / 2 : h / 6;
      const side = pen().m(0, y).a(cx, y, 180, 180).l(w, h - y).a(cx, y, 0, 180).z().d;
      return { parts: [{ d: side }, { d: oval(cx, y, cx, y), fill: LIGHT }], text: [0, y * 2, w, h - y] };
    }
    case "flowChartMagneticDrum":
      return { parts: [{ d: pen().m(w / 6, 0).l((w * 5) / 6, 0).a(w / 6, cy, 270, 180).l(w / 6, h).a(w / 6, cy, 90, 180).z().d }, { d: pen().m((w * 5) / 6, h).a(w / 6, cy, 90, 180).d, fill: false }], text: [w / 6, 0, (w * 2) / 3, h] };
    case "cube": {
      const y = ss * adj(1, 25000, 0, 1);
      const x = w - y;
      return { parts: [{ d: poly(0, y, x, y, x, h, 0, h) }, { d: poly(x, y, w, 0, w, h - y, x, h), fill: DARK }, { d: poly(0, y, y, 0, w, 0, x, y), fill: LIGHT }], text: [0, y, x, h] };
    }
    case "bevel": {
      const x = ss * adj(1, 12500, 0, 0.5);
      const [r, b] = [w - x, h - x];
      return { parts: [{ d: poly(x, x, r, x, r, b, x, b) }, { d: poly(0, 0, w, 0, r, x, x, x), fill: LIGHT }, { d: poly(0, h, x, b, r, b, w, h), fill: DARK }, { d: poly(0, 0, x, x, x, b, 0, h), fill: LIGHT * 2 }, { d: poly(w, 0, w, h, r, b, r, x), fill: DARK * 2 }], text: inside(x) };
    }
    case "donut": {
      const r = ss * adj(1, 25000, 0, 0.5);
      return one(oval(cx, cy, cx, cy) + oval(cx, cy, cx - r, cy - r, true), inOval);
    }
    case "noSmoking": {
      const r = ss * adj(1, 18750, 0, 0.5);
      const [rx, ry] = [cx - r, cy - r];
      const slope = Math.atan2(h, w) / RIGHT;
      const far = (rx * ry) / Math.hypot(ry * Math.cos(slope * RIGHT), rx * Math.sin(slope * RIGHT));
      const off = Math.atan2(r / 2, far) / RIGHT;
      const piece = (from: number) => pen().m(...onOval(from, rx, ry)).a(rx, ry, from, -180 + off * 2).z().d;
      return one(oval(cx, cy, cx, cy) + piece(slope - off) + piece(slope - off - 180), inOval);
    }
    case "blockArc": {
      const [from, to, r] = [angle(1, 10800000), angle(2, 0), ss * adj(3, 25000, 0, 0.5)];
      const by = sweep(from, to) || 360;
      return one(pen().m(...onOval(from)).a(cx, cy, from, by).l(...onOval(to, cx - r, cy - r)).a(cx - r, cy - r, to, -by).z().d);
    }
    case "circularArrow":
    case "leftCircularArrow": {
      // From adj4 to adj3, with a tip that is adj2 long.
      const back = kind !== "circularArrow";
      const [th, tip, to, from, wide] = [ss * adj(1, 12500, 0, 0.25), angle(2, 1142319), angle(3, back ? 1142319 : 20457681), angle(4, 10800000), ss * adj(5, 12500, 0, 0.25)];
      const [rx, ry] = [cx + th / 2 - wide, cy + th / 2 - wide];
      const by = back ? -sweep(to, from) : sweep(from, to);
      const middle = (more: number) => [rx - th / 2 + more, ry - th / 2 + more] as const;
      return one(pen().m(...onOval(from, rx, ry)).a(rx, ry, from, by).l(...onOval(to, ...middle(wide)), ...onOval(to + (back ? -Math.abs(tip) : tip), ...middle(0)), ...onOval(to, ...middle(-wide)), ...onOval(to, rx - th, ry - th)).a(rx - th, ry - th, to, -by).z().d);
    }
    case "foldedCorner": {
      const y = ss * adj(1, 16667, 0, 0.5);
      return { parts: [{ d: poly(0, 0, w, 0, w, h - y, w - y, h, 0, h) }, { d: poly(w - y, h, w - y * 0.8, h - y * 0.8, w, h - y), fill: DARK }], text: [0, 0, w, h - y] };
    }
    case "smileyFace": {
      const [y, down] = [(h * 16515) / 21600, h * adj(1, 4653, -0.04653, 0.04653)];
      const eye = (x: number) => ({ d: oval(w * x, (h * 7570) / 21600, w * 0.052, h * 0.052), fill: DARK });
      return { parts: [{ d: oval(cx, cy, cx, cy) }, eye(0.34), eye(0.66), { d: pen().m(w * 0.23, y - down).q(cx, y + down * 3, w * 0.77, y - down).d, fill: false }], text: inOval };
    }
    case "heart":
      return one(pen().m(cx, h / 4).c(cx + (w * 10) / 48, -h / 3, cx + (w * 49) / 48, h / 4, cx, h).c(cx - (w * 49) / 48, h / 4, cx - (w * 10) / 48, -h / 3, cx, h / 4).z().d, [w / 6, h / 4, (w * 5) / 6, (h * 2) / 3]);
    case "sun": {
      const r = 0.5 - adj(1, 25000, 0.125, 0.46875);
      const [a, b] = [(0.5 - r * 0.9239) * 0.75, (0.5 - r * 0.3827) * 0.75];
      const rays = [[1, 0.5, 1 - a, 0.875 - b, 1 - a, 0.125 + b], [0.8536, 0.1464, 0.96338 - a, 0.6338 - b, 0.3662 + b, a + 0.03662]];
      const all = [0, 1, 2, 3].flatMap((turn) => rays.map((ray) => poly(...[0, 2, 4].flatMap((i) => {
        let [x, y] = [ray[i] - 0.5, ray[i + 1] - 0.5];
        for (let k = 0; k < turn; k++) [x, y] = [-y, x];
        return [(x + 0.5) * w, (y + 0.5) * h];
      }))));
      return one(all.join("") + oval(cx, cy, w * r, h * r), [cx - w * r * 0.7, cy - h * r * 0.7, cx + w * r * 0.7, cy + h * r * 0.7]);
    }
    case "moon": {
      const x = w * adj(1, 50000, 0, 0.875);
      const gap = 1 - x / w;
      const r = (1 + gap * gap) / (2 * gap); // of the inner side, in radii of the outer one
      const half = Math.atan2(cy, (r - gap) * w) / RIGHT;
      return one(pen().m(w, h).a(w, cy, 90, 180).a(r * w, r * cy, 180 + half, -half * 2).z().d, [w * 0.29, h * 0.15, x, h * 0.85]);
    }
    case "cloud":
    case "cloudCallout": {
      const [across, down] = [w / 43200, h / 43200];
      const p = pen().m(3900 * across, 14370 * down);
      for (let i = 0; i < CLOUD.length; i += 4) p.a(CLOUD[i] * across, CLOUD[i + 1] * down, CLOUD[i + 2] / 60000, CLOUD[i + 3] / 60000);
      const parts: Part[] = [{ d: p.z().d }];
      if (kind === "cloudCallout") {
        const [x, y] = [cx + (w * (given.adj1 ?? -20833)) / 100000, cy + (h * (given.adj2 ?? 62500)) / 100000];
        const [edge, below] = onOval(Math.atan2(y - cy, x - cx) / RIGHT);
        for (const [share, size] of [[0.25, 1800], [0.65, 1200], [1, 600]]) parts.push({ d: oval(edge + (x - edge) * share, below + (y - below) * share, (ss * size) / 21600, (ss * size) / 21600) });
      }
      return { parts, text: [w * 0.138, h * 0.151, w * 0.791, h * 0.803] };
    }
    case "bracketPair": {
      const r = ss * adj(1, 16667, 0, 0.5);
      return { parts: [{ d: corners(r, r, r, r), line: false }, { d: pen().m(r, h).a(r, r, 90, 90).l(0, r).a(r, r, 180, 90).m(w - r, 0).a(r, r, 270, 90).l(w, h - r).a(r, r, 0, 90).d, fill: false }], text: inside(r * 0.29289) };
    }
    case "bracePair": {
      const r = ss * adj(1, 8333, 0, 0.25);
      const p = pen().m(r * 2, h).a(r, r, 90, 90).l(r, cy + r).a(r, r, 0, -90).a(r, r, 90, -90).l(r, r).a(r, r, 180, 90);
      const left = p.d;
      const all = p.l(w - r * 2, 0).a(r, r, 270, 90).l(w - r, cy - r).a(r, r, 180, -90).a(r, r, 270, -90).l(w - r, h - r).a(r, r, 0, 90).z().d;
      return { parts: [{ d: all, line: false }, { d: left + moved(left, (x, y) => [w - x, y]), fill: false }], text: inside(r * 1.29289, r * 0.29289) };
    }
    case "leftBracket":
    case "rightBracket": {
      const y = ss * adj(1, 8333, 0, (h / ss) * 0.5);
      const left = pen().m(w, h).a(w, y, 90, 90).l(0, y).a(w, y, 180, 90).d;
      return kind === "leftBracket" ? { parts: edge(left), text: [w * 0.29289, y * 0.29289, w, h - y * 0.29289] } : { parts: edge(moved(left, (x, y) => [w - x, y])), text: [0, y * 0.29289, w * 0.7071, h - y * 0.29289] };
    }
    case "leftBrace":
    case "rightBrace": {
      const middle = h * adj(2, 50000, 0, 1);
      const y = Math.min(ss * adj(1, 8333), Math.min(middle, h - middle) / 2);
      const left = pen().m(w, h).a(cx, y, 90, 90).l(cx, middle + y).a(cx, y, 0, -90).a(cx, y, 90, -90).l(cx, y).a(cx, y, 180, 90).d;
      return kind === "leftBrace" ? { parts: edge(left), text: [w * 0.65, y * 0.29289, w, h - y * 0.29289] } : { parts: edge(moved(left, (x, y) => [w - x, y])), text: [0, y * 0.29289, w * 0.35, h - y * 0.29289] };
    }

    // Arrows
    case "rightArrow":
    case "notchedRightArrow":
    case "stripedRightArrow": {
      const start = kind === "stripedRightArrow" ? (ss * 5) / 32 : 0;
      const [half, tip] = [(h * adj(1, 50000, 0, 1)) / 2, ss * adj(2, 50000, 0, (w - start) / ss)];
      const x = w - tip;
      const notch = kind === "notchedRightArrow" ? (half * tip) / cy : 0;
      const stripe = (from: number, to: number) => poly(from, cy - half, to, cy - half, to, cy + half, from, cy + half);
      return one(poly(start, cy - half, x, cy - half, x, 0, w, cy, x, h, x, cy + half, start, cy + half, start + notch, cy) + (start ? stripe(0, ss / 32) + stripe(ss / 16, ss / 8) : ""), [start + notch, cy - half, x + (half * tip) / cy, cy + half]);
    }
    case "leftArrow":
    case "upArrow":
    case "downArrow":
      return pointing("rightArrow");
    case "leftRightArrow": {
      const [half, tip] = [(h * adj(1, 50000, 0, 1)) / 2, ss * adj(2, 50000, 0, w / ss / 2)];
      const more = (half * tip) / cy;
      return one(poly(0, cy, tip, 0, tip, cy - half, w - tip, cy - half, w - tip, 0, w, cy, w - tip, h, w - tip, cy + half, tip, cy + half, tip, h), [tip - more, cy - half, w - tip + more, cy + half]);
    }
    case "upDownArrow":
      return pointing("leftRightArrow");
    case "quadArrow":
    case "leftRightUpArrow":
    case "leftUpArrow": {
      const usual = kind === "quadArrow" ? 22500 : 25000;
      const head = ss * adj(2, usual, 0, 0.5);
      const [shaft, tip] = [Math.min(head, (ss * adj(1, usual)) / 2), Math.min(ss * adj(3, usual), kind === "quadArrow" ? ss / 2 - head : Infinity, w - head * 2, h - head * 2)];
      const low = kind === "quadArrow" ? cy : h - head;
      const mid = kind === "leftUpArrow" ? w - head : cx;
      const left = [0, low, tip, low - head, tip, low - shaft, mid - shaft, low - shaft, mid - shaft, tip, mid - head, tip, mid, 0, mid + head, tip, mid + shaft, tip];
      const right = kind === "leftUpArrow" ? [mid + shaft, low + shaft] : [mid + shaft, low - shaft, w - tip, low - shaft, w - tip, low - head, w, low, w - tip, low + head, w - tip, low + shaft];
      const down = kind === "quadArrow" ? [mid + shaft, low + shaft, mid + shaft, h - tip, mid + head, h - tip, mid, h, mid - head, h - tip, mid - shaft, h - tip, mid - shaft, low + shaft] : [];
      return one(poly(...left, ...right, ...down, tip, low + shaft, tip, low + head), [tip, low - shaft, kind === "leftUpArrow" ? mid : w - tip, low + shaft]);
    }
    case "bentUpArrow": {
      const [shaft, head, tip] = [(ss * adj(1, 25000)) / 2, ss * adj(2, 25000, 0, 0.5), ss * adj(3, 25000, 0, 0.5)];
      const [mid, y] = [w - head, h - shaft * 2];
      return one(poly(0, y, mid - shaft, y, mid - shaft, tip, mid - head, tip, mid, 0, w, tip, mid + shaft, tip, mid + shaft, h, 0, h), [0, y, mid + shaft, h]);
    }
    case "bentArrow": {
      const [th, head, tip] = [ss * adj(1, 25000), ss * adj(2, 25000, 0, 0.5), ss * adj(3, 25000, 0, 0.5)];
      const y = head - th / 2;
      const r = Math.min(ss * adj(4, 43750), w - tip, h - y);
      const inner = Math.max(0, r - th);
      return one(pen().m(0, h).l(0, y + r).a(r, r, 180, 90).l(w - tip, y, w - tip, 0, w, head, w - tip, head * 2, w - tip, y + th, th + inner, y + th).a(inner, inner, 270, -90).l(th, h).z().d);
    }
    case "uturnArrow": {
      const [th, head, tip, low] = [ss * adj(1, 25000), ss * adj(2, 25000, 0, 0.5), ss * adj(3, 25000), h * adj(5, 75000, 0, 1)];
      const [y, out] = [low - tip, w - head + th / 2];
      const r = Math.min(ss * adj(4, 43750), out / 2, Math.max(0, y));
      const inner = Math.max(0, r - th);
      return one(pen().m(0, h).l(0, r).a(r, r, 180, 90).l(out - r, 0).a(r, r, 270, 90).l(out, y, w, y, w - head, low, w - head * 2, y, out - th, y, out - th, th + inner).a(inner, inner, 0, -90).l(th + inner, th).a(inner, inner, 270, -90).l(th, h).z().d);
    }
    case "curvedRightArrow": {
      const wide = ss * adj(2, 50000, 0, h / ss / 2);
      const th = Math.min(ss * adj(1, 25000), wide);
      const ry = cy - (th + wide) / 4;
      const inner = (Math.sqrt(Math.max(0, 4 * ry * ry - th * th)) * w) / (2 * ry);
      const tip = Math.min(ss * adj(3, 25000), inner);
      const down = (Math.sqrt(w * w - tip * tip) * ry) / w;
      const [x, by] = [w - tip, Math.atan2(down, tip) / RIGHT];
      const more = (wide - th) / 2;
      const body = pen().m(0, ry).a(w, ry, 180, -by).l(x, ry + down - more, w, h - wide / 2, x, ry + th + down + more, x, ry + th + down).a(w, ry, 180 - by, by).z().d;
      const off = Math.atan2(th / 2, inner) / RIGHT;
      return { parts: [{ d: body }, { d: pen().m(w, th).a(w, ry, 270, off - 90).a(w, ry, 180 - off, 90 + off).z().d, fill: DARK }], text: [0, 0, w, h] };
    }
    case "curvedLeftArrow":
    case "curvedDownArrow":
    case "curvedUpArrow":
      return pointing("curvedRightArrow");
    case "homePlate":
    case "chevron": {
      const x = ss * adj(1, 50000, 0, w / ss);
      return kind === "homePlate" ? one(poly(0, 0, w - x, 0, w, cy, w - x, h, 0, h), [0, 0, w - x / 2, h]) : one(poly(0, 0, w - x, 0, w, cy, w - x, h, 0, h, x, cy), w - x > x ? [x, 0, w - x, h] : undefined);
    }
    case "rightArrowCallout":
    case "leftRightArrowCallout": {
      const both = kind === "leftRightArrowCallout";
      const [shaft, head, tip] = [(ss * adj(1, 25000)) / 2, ss * adj(2, 25000, 0, 0.5), ss * adj(3, 25000)];
      const room = Math.min(w * adj(4, both ? 48123 : 64977, 0, 1), w - tip * (both ? 2 : 1));
      const [from, to] = both ? [cx - room / 2, cx + room / 2] : [0, room];
      const right = [to, 0, to, cy - shaft, w - tip, cy - shaft, w - tip, cy - head, w, cy, w - tip, cy + head, w - tip, cy + shaft, to, cy + shaft, to, h];
      return one(poly(from, 0, ...right, from, h, ...(both ? [from, cy + shaft, tip, cy + shaft, tip, cy + head, 0, cy, tip, cy - head, tip, cy - shaft, from, cy - shaft] : [])), [from, 0, to, h]);
    }
    case "quadArrowCallout": {
      const [shaft, head, tip] = [(ss * adj(1, 18515)) / 2, ss * adj(2, 18515, 0, 0.5), ss * adj(3, 18515, 0, 0.5)];
      const [x, y] = [Math.min((w * adj(4, 48123, 0, 1)) / 2, cx - tip), Math.min((h * adj(4, 48123, 0, 1)) / 2, cy - tip)];
      const side = [[-x, -shaft], [-cx + tip, -shaft], [-cx + tip, -head], [-cx, 0], [-cx + tip, head], [-cx + tip, shaft], [-x, shaft], [-x, y]];
      const foot = [[-shaft, y], [-shaft, cy - tip], [-head, cy - tip], [0, cy], [head, cy - tip], [shaft, cy - tip], [shaft, y], [x, y]];
      const half = [...side, ...foot];
      return one(poly(...[...half, ...half.map(([a, b]) => [-a, -b])].flatMap(([a, b]) => [cx + a, cy + b])), [cx - x, cy - y, cx + x, cy + y]);
    }
    case "leftArrowCallout":
    case "upArrowCallout":
    case "downArrowCallout":
      return pointing("rightArrowCallout");
    case "upDownArrowCallout":
      return pointing("leftRightArrowCallout");

    // Signs
    case "mathPlus": {
      const [x, y, half] = [w * 0.36745, h * 0.36745, (ss * adj(1, 23520, 0, 0.7349)) / 2];
      return one(poly(cx - x, cy - half, cx - half, cy - half, cx - half, cy - y, cx + half, cy - y, cx + half, cy - half, cx + x, cy - half, cx + x, cy + half, cx + half, cy + half, cx + half, cy + y, cx - half, cy + y, cx - half, cy + half, cx - x, cy + half), [cx - x, cy - half, cx + x, cy + half]);
    }
    case "mathMinus": {
      const [x, half] = [w * 0.36745, (h * adj(1, 23520, 0, 1)) / 2];
      return one(poly(cx - x, cy - half, cx + x, cy - half, cx + x, cy + half, cx - x, cy + half), [cx - x, cy - half, cx + x, cy + half]);
    }
    case "mathMultiply": {
      const [slope, long] = [Math.atan2(h, w), Math.hypot(w, h)];
      const [sin, cos] = [Math.sin(slope), Math.cos(slope)];
      const [far, th] = [(long * 0.48035) / 2, (ss * adj(1, 23520, 0, 0.51965)) / 2];
      const [xa, ya, xb, yb] = [cos * far - sin * th, sin * far + cos * th, cos * far + sin * th, sin * far - cos * th];
      const [yc, xl] = [(cx - xb) * Math.tan(slope) + yb, xa + (cy - ya) / Math.tan(slope)];
      return one(poly(xa, ya, xb, yb, cx, yc, w - xb, yb, w - xa, ya, w - xl, cy, w - xa, h - ya, w - xb, h - yb, cx, h - yc, xb, h - yb, xa, h - ya, xl, cy), [xa, yb, w - xa, h - yb]);
    }
    case "mathDivide": {
      const [half, gap, r, x] = [(h * adj(1, 23520, 0, 0.3675)) / 2, h * adj(2, 5880), h * adj(3, 11760), w * 0.36745];
      const up = half + gap + r;
      return one(oval(cx, cy - up, r, r) + oval(cx, cy + up, r, r) + poly(cx - x, cy - half, cx + x, cy - half, cx + x, cy + half, cx - x, cy + half), [cx - x, cy - half, cx + x, cy + half]);
    }
    case "mathEqual":
    case "mathNotEqual": {
      const second = kind === "mathEqual" ? 2 : 3;
      const [th, gap, x] = [h * adj(1, 23520, 0, 0.36745), (h * adj(second, 11760)) / 2, w * 0.36745];
      const bar = (y: number) => poly(cx - x, y, cx + x, y, cx + x, y + th, cx - x, y + th);
      const [cos, sin] = [Math.cos, Math.sin].map((of) => of((Math.min(110, Math.max(70, angle(2, 6600000))) - 90) * RIGHT));
      const long = (cy - (th / 2) * Math.abs(sin)) / cos;
      const slash = poly(...[[1, -1], [1, 1], [-1, 1], [-1, -1]].flatMap(([up, side]) => [cx + up * long * sin + (side * th * cos) / 2, cy - up * long * cos + (side * th * sin) / 2]));
      return { parts: [{ d: bar(cy - gap - th) + bar(cy + gap) }, ...(kind === "mathEqual" ? [] : [{ d: slash }])], text: [cx - x, cy - gap - th, cx + x, cy + gap + th] };
    }

    // Flow charts
    case "flowChartPredefinedProcess":
      return { parts: [{ d: poly(0, 0, w, 0, w, h, 0, h) }, { d: open(w / 8, 0, w / 8, h) + open((w * 7) / 8, 0, (w * 7) / 8, h), fill: false }], text: inside(w / 8, 0) };
    case "flowChartInternalStorage":
      return { parts: [{ d: poly(0, 0, w, 0, w, h, 0, h) }, { d: open(w / 8, 0, w / 8, h) + open(0, h / 8, w, h / 8), fill: false }], text: [w / 8, h / 8, w, h] };
    case "flowChartSummingJunction":
    case "flowChartOr": {
      const lines = kind === "flowChartOr" ? open(cx, 0, cx, h) + open(0, cy, w, cy) : open(inOval[0], inOval[1], inOval[2], inOval[3]) + open(inOval[2], inOval[1], inOval[0], inOval[3]);
      return { parts: [{ d: oval(cx, cy, cx, cy) }, { d: lines, fill: false }], text: inOval };
    }
    case "flowChartSort":
      return { parts: [{ d: poly(cx, 0, w, cy, cx, h, 0, cy) }, { d: open(0, cy, w, cy), fill: false }], text: inside(w / 4, h / 4) };
    case "flowChartOfflineStorage":
      return { parts: [{ d: poly(0, 0, w, 0, cx, h) }, { d: open(w * 0.4, h * 0.8, w * 0.6, h * 0.8), fill: false }], text: [w / 4, 0, w * 0.75, cy] };
    case "chartPlus":
    case "chartX":
    case "chartStar": {
      const lines = (kind === "chartX" ? "" : open(cx, 0, cx, h)) + (kind === "chartPlus" ? open(0, cy, w, cy) : open(0, 0, w, h) + open(0, h, w, 0));
      return { parts: [{ d: poly(0, 0, w, 0, w, h, 0, h), line: false }, { d: lines, fill: false }] };
    }
    case "flowChartTerminator":
      return one(pen().m(w * 0.16088, 0).l(w * 0.83912, 0).a(w * 0.16088, cy, 270, 180).l(w * 0.16088, h).a(w * 0.16088, cy, 90, 180).z().d, inside(w * 0.0471, h * 0.1464));
    case "flowChartDocument":
      return one(pen().m(0, 0).l(w, 0, w, h * 0.80194).c(cx, h * 0.80194, cx, h * 1.1075, 0, h * 0.93389).z().d, [0, 0, w, h * 0.80194]);
    case "flowChartMultidocument": {
      const [across, down] = [w / 21600, h / 21600];
      const at = (...points: number[]) => points.map((value, i) => value * (i % 2 ? down : across));
      const sheet = (from: number[], curve: number[], to: number[]) => pen().m(...at(...from.slice(0, 2))).l(...at(...from.slice(2))).c(...at(...curve)).l(...at(...to)).z().d;
      return {
        parts: [
          { d: sheet([2972, 1815, 2972, 0, 21600, 0, 21600, 14392], [20800, 14392, 20000, 14467, 20000, 14467], [20000, 1815]) },
          { d: sheet([1532, 3675, 1532, 1815, 20000, 1815, 20000, 16252], [19298, 16252, 18595, 16352, 18595, 16352], [18595, 3675]) },
          { d: sheet([0, 3675, 0, 20782], [9298, 23542, 9298, 18022, 18595, 18022], [18595, 3675]) },
        ],
        text: at(0, 3675, 18595, 18022),
      };
    }
    case "flowChartPunchedTape":
      return one(pen().m(0, h / 10).a(w / 4, h / 10, 180, -180).a(w / 4, h / 10, 180, 180).l(w, h * 0.9).a(w / 4, h / 10, 0, -180).a(w / 4, h / 10, 0, 180).z().d, inside(0, h / 5));
    case "flowChartOnlineStorage":
      return one(pen().m(w / 6, 0).l(w, 0).a(w / 6, cy, 270, -180).l(w / 6, h).a(w / 6, cy, 90, 180).z().d, inside(w / 6, 0));
    case "flowChartDelay":
      return one(pen().m(0, 0).l(cx, 0).a(cx, cy, 270, 180).l(0, h).z().d, [0, inOval[1], inOval[2], inOval[3]]);
    case "flowChartMagneticTape":
      return one(pen().m(cx, h).a(cx, cy, 90, 270).a(cx, cy, 0, Math.atan2(h, w) / RIGHT).l(w, inOval[3], w, h).z().d, inOval);
    case "flowChartDisplay":
      return one(pen().m(0, cy).l(w / 6, 0, (w * 5) / 6, 0).a(w / 6, cy, 270, 180).l(w / 6, h).z().d, inside(w / 6, 0));

    // Banners and callouts
    case "wave":
    case "doubleWave": {
      const y = h * adj(1, kind === "wave" ? 12500 : 6250, 0, 0.2);
      const off = (w * Math.max(-10000, Math.min(10000, given.adj2 ?? 0))) / 50000;
      const [from, to] = [Math.max(0, -off), Math.min(w, w - off)];
      const long = (to - from) / (kind === "wave" ? 1 : 2);
      const p = pen().m(from, y);
      const row = (start: number, step: number, at: number, up: number) => {
        for (let i = 0; i < (kind === "wave" ? 1 : 2); i++) p.c(start + step * (i + 1 / 3), at - up, start + step * (i + 2 / 3), at + up, start + step * (i + 1), at);
      };
      row(from, long, y, (y * 10) / 3);
      p.l(to + off, h - y);
      row(to + off, -long, h - y, (-y * 10) / 3);
      return one(p.z().d, inside(Math.abs(off), y * 2));
    }
    case "ribbon":
    case "ribbon2":
    case "ellipseRibbon":
    case "ellipseRibbon2": {
      // shortcut: the band has straight ends and no bow, draw its curls when someone misses them
      const [y, half] = [h * adj(1, /^ellipse/.test(kind) ? 25000 : 16667, 0, 0.33333), (w * adj(2, 50000, 0.25, 0.75)) / 2];
      const [from, to] = [cx - half, cx + half];
      const tail = (x: number, into: number) => poly(x, y, x + (into - x > 0 ? w / 8 : -w / 8), (y + h) / 2, x, h, into, h, into, y);
      const parts = [{ d: tail(0, from + w / 8) + tail(w, to - w / 8) }, { d: poly(from, h - y, from + w / 8, h - y, from + w / 8, h) + poly(to, h - y, to - w / 8, h - y, to - w / 8, h), fill: DARK }, { d: poly(from, 0, to, 0, to, h - y, from, h - y) }];
      const up = kind.endsWith("2");
      return { parts: up ? parts : parts.map((part) => ({ ...part, d: moved(part.d, (x, y) => [x, h - y]) })), text: up ? [from, 0, to, h - y] : [from, y, to, h] };
    }
    case "wedgeRectCallout":
    case "wedgeRoundRectCallout": {
      const [dx, dy] = [(w * (given.adj1 ?? -20833)) / 100000, (h * (given.adj2 ?? 62500)) / 100000];
      const r = kind === "wedgeRectCallout" ? 0 : ss * adj(3, 16667, 0, 0.5);
      const upright = Math.abs(dy) > Math.abs((dx * h) / w);
      const side = upright ? (dy > 0 ? 2 : 0) : dx > 0 ? 1 : 3;
      const [a, b] = (upright ? dx : dy) > 0 ? [7 / 12, 10 / 12] : [2 / 12, 5 / 12];
      const tip = [cx + dx, cy + dy];
      const p = pen().m(0, r);
      const edges = [[a * w, 0, ...tip, b * w, 0, w - r, 0], [w, a * h, ...tip, w, b * h, w, h - r], [b * w, h, ...tip, a * w, h, r, h], [0, b * h, ...tip, 0, a * h, 0, r]];
      edges.forEach((edge, i) => p.a(r, r, [180, 270, 0, 90][i], 90).l(...(side === i ? edge : edge.slice(-2))));
      return one(p.z().d, inside(r * 0.29289));
    }
    case "wedgeEllipseCallout": {
      const [dx, dy] = [(w * (given.adj1 ?? -20833)) / 100000, (h * (given.adj2 ?? 62500)) / 100000];
      const at = Math.atan2(dy * w, dx * h);
      const seen = (off: number) => Math.atan2(cy * Math.sin(at + off * RIGHT), cx * Math.cos(at + off * RIGHT)) / RIGHT;
      return one(pen().m(cx + dx, cy + dy).l(...onOval(seen(11))).a(cx, cy, seen(11), sweep(seen(11), seen(-11))).z().d, inOval);
    }
    case "gear6":
    case "gear9": {
      const teeth = kind === "gear6" ? 6 : 9;
      const step = 360 / teeth;
      const ring = [[-0.28, 0.76], [-0.17, 1], [0.17, 1], [0.28, 0.76]];
      return one(poly(...Array.from({ length: teeth }, (_, i) => ring.flatMap(([off, far]) => onOval(-90 + (i + off) * step, cx * far, cy * far))).flat()), inside(w * 0.22, h * 0.22));
    }

    // Lines between shapes
    case "line":
    case "lineInv":
    case "straightConnector1":
      return { parts: [{ d: kind === "lineInv" ? open(0, h, w, 0) : open(0, 0, w, h), fill: false }] };
    case "bentConnector2":
      return { parts: [{ d: open(0, 0, w, 0, w, h), fill: false }] };
    case "bentConnector3":
    case "bentConnector4":
    case "bentConnector5": {
      const [x, y, more] = [1, 2, 3].map((at) => ((given[`adj${at}`] ?? 50000) / 100000) * (at === 2 ? h : w));
      return { parts: [{ d: open(0, 0, x, 0, ...{ bentConnector3: [x, h, w, h], bentConnector4: [x, y, w, y, w, h], bentConnector5: [x, y, more, y, more, h, w, h] }[kind]), fill: false }] };
    }
    case "curvedConnector2":
      return { parts: [{ d: pen().m(0, 0).c(cx, 0, w, cy, w, h).d, fill: false }] };
    case "curvedConnector3":
    case "curvedConnector4":
    case "curvedConnector5": {
      const [x, y, more] = [1, 2, 3].map((at) => ((given[`adj${at}`] ?? 50000) / 100000) * (at === 2 ? h : w));
      // Through the middles of the pieces that the bent one has.
      const corners = { curvedConnector3: [0, 0, x, 0, x, h, w, h], curvedConnector4: [0, 0, x, 0, x, y, w, y, w, h], curvedConnector5: [0, 0, x, 0, x, y, more, y, more, h, w, h] }[kind];
      const points = Array.from({ length: corners.length / 2 }, (_, i) => corners.slice(i * 2, i * 2 + 2));
      const p = pen().m(0, 0);
      let from = points[0];
      points.slice(1, -1).forEach((corner, i) => {
        const next = points[i + 2];
        const to = i === points.length - 3 ? next : [(corner[0] + next[0]) / 2, (corner[1] + next[1]) / 2];
        p.c((from[0] + corner[0]) / 2, (from[1] + corner[1]) / 2, (corner[0] + to[0]) / 2, (corner[1] + to[1]) / 2, to[0], to[1]);
        from = to;
      });
      return { parts: [{ d: p.d, fill: false }] };
    }
  }

  const button = /^actionButton(ForwardNext|BackPrevious|Beginning|End|Home|Information|Return|Document|Movie|Sound|Help|Blank)$/.exec(kind)?.[1];
  if (button) {
    // shortcut: film, sound and question mark have no sign, draw those when someone misses them
    const r = ss * 0.375;
    const sign = (points: number[]) => poly(...points.map((value, i) => (i % 2 ? cy : cx) + value * r));
    const signs: Record<string, string> = {
      ForwardNext: sign([-0.75, -1, 0.75, 0, -0.75, 1]),
      BackPrevious: sign([0.75, -1, 0.75, 1, -0.75, 0]),
      Beginning: sign([1, -1, 1, 1, -0.5, 0]) + sign([-1, -1, -0.75, -1, -0.75, 1, -1, 1]),
      End: sign([-1, -1, 0.5, 0, -1, 1]) + sign([1, -1, 0.75, -1, 0.75, 1, 1, 1]),
      Home: sign([0, -1, 1, 0, 0.75, 0, 0.75, 1, 0.15, 1, 0.15, 0.4, -0.15, 0.4, -0.15, 1, -0.75, 1, -0.75, 0, -1, 0]),
      Information: oval(cx, cy, r, r) + oval(cx, cy - r * 0.6, r * 0.16, r * 0.16) + sign([-0.35, -0.3, 0.2, -0.3, 0.2, 0.55, 0.35, 0.55, 0.35, 0.7, -0.35, 0.7, -0.35, 0.55, -0.2, 0.55, -0.2, -0.15, -0.35, -0.15]),
      Return: sign([1, -0.5, 0.5, -1, 0, -0.5, 0.25, -0.5, 0.25, 0.5, -0.5, 0.5, -0.5, -0.5, -1, -0.5, -1, 1, 0.75, 1, 0.75, -0.5]),
      Document: sign([-0.7, -1, 0.35, -1, 0.7, -0.6, 0.7, 1, -0.7, 1]),
    };
    return { parts: [{ d: poly(0, 0, w, 0, w, h, 0, h) }, ...(signs[button] ? [{ d: signs[button], fill: DARK * 2 }] : [])] };
  }

  // Boxes with a line that points to something
  const [, name, count] = /^(callout|accentCallout|borderCallout|accentBorderCallout)([1-3])$/.exec(kind) ?? [];
  if (name) {
    const usual = { 1: [18750, -8333, 112500, -38333], 2: [18750, -8333, 18750, -16667, 112500, -46667], 3: [18750, -8333, 18750, -16667, 100000, -16667, 112963, -8333] }[count as "1"];
    const all = usual.map((value, i) => (given[`adj${i + 1}`] ?? value) / 100000);
    const line = Array.from({ length: all.length / 2 }, (_, i) => [w * all[i * 2 + 1], h * all[i * 2]]).flat();
    return { parts: [{ d: poly(0, 0, w, 0, w, h, 0, h), ...(!/border/i.test(name) && { line: false as const }) }, { d: open(...line) + (/^accent/.test(name) ? open(line[0], 0, line[0], h) : ""), fill: false }] };
  }
  return undefined;
}

/** An outline that someone drew, from `custGeom`. */
function drawnBy(one: Element | undefined, w: number, h: number): Outline | undefined {
  const number = (value: string | undefined) => parseFloat(value ?? "") || 0;
  const parts = kids(kids(one, "pathLst")[0], "path").map((path): Part => {
    const { w: wide, h: high, fill, stroke } = attrs(path);
    const [across, down] = [w / (number(wide) || w * 12700 || 1), h / (number(high) || h * 12700 || 1)];
    const p = pen();
    for (const step of path.children) {
      const points = kids(step, "pt").map(attrs).flatMap(({ x, y }) => [number(x) * across, number(y) * down]);
      if (step.localName === "moveTo") p.m(...points);
      else if (step.localName === "lnTo") p.l(...points);
      else if (step.localName === "cubicBezTo") p.c(...points);
      else if (step.localName === "quadBezTo") p.q(...(points as [number, number, number, number]));
      else if (step.localName === "close") p.z();
      else if (step.localName === "arcTo") {
        const { wR, hR, stAng, swAng } = attrs(step);
        p.a(number(wR) * across, number(hR) * down, number(stAng) / 60000, number(swAng) / 60000);
      }
    }
    return { d: p.d, ...(fill === "none" && { fill: false as const }), ...(/^(0|false)$/.test(stroke ?? "") && { line: false as const }) };
  });
  return parts.some(({ d }) => d) ? { parts } : undefined;
}

/** Where an open line starts and ends, and the ways it points there, in degrees. */
export function endsOf(d: string) {
  if (/Z|.M/.test(d)) return undefined;
  const all = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
  const end = (points: number[][]) => {
    const [x, y] = points[0];
    const [a, b] = points.find((point) => Math.hypot(point[0] - x, point[1] - y) > 0.01) ?? [x - 1, y];
    return { x, y, way: Math.atan2(y - b, x - a) / RIGHT };
  };
  return all.length > 1 ? { start: end(all), end: end(all.toReversed()) } : undefined;
}

/** The shape in `spPr`. Missing for a rectangle. */
export function outlineOf(said: Element | undefined, wide: number, high: number): Outline | undefined {
  const [w, h] = [Math.max(wide, 0.01), Math.max(high, 0.01)]; // lines can have no height
  const [preset, own] = [kids(said, "prstGeom")[0], kids(said, "custGeom")[0]];
  if (own) return drawnBy(own, w, h);
  const given = Object.fromEntries(kids(kids(preset, "avLst")[0], "gd").map(attrs).map(({ name, fmla }) => [name, parseFloat(/^val\s+(-?[\d.]+)/.exec(fmla ?? "")?.[1] ?? "0")]));
  return outline(attrs(preset).prst ?? "rect", w, h, given);
}
