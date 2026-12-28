// The numbers behind charts: scales, dates on an axis, curves and trends.
export type Scale = { low: number; high: number; step: number; /** Each tick is so many times the one before. */ log?: number };
export type Point = [x: number, y: number];
const exact = (value: number) => Number(value.toPrecision(12));

/** A scale with round numbers for values from `low` to `high`, as Excel chooses it. It has at most `most` steps. */
export function scaleFor(low: number, high: number, { min, max, unit, log }: { min?: number; max?: number; unit?: number; log?: number }, most: number): Scale {
  if (log) {
    const power = (value: number, round: (power: number) => number) => log ** clamped(round(exact(Math.log(value) / Math.log(log))), -100, 100);
    const [from, to] = [min && min > 0 ? min : power(low > 0 ? low : 1, Math.floor), max && max > 0 ? max : power(high > 0 ? high : 10, Math.ceil)];
    return { low: from, high: to > from ? to : from * log, step: 1, log };
  }
  if (!(high >= low)) [low, high] = [0, 1];
  if (low === high) [low, high] = low ? [Math.min(0, low), Math.max(0, high)] : [0, 1];
  const whole = high - low;
  const close = whole / Math.max(Math.abs(low), Math.abs(high)) <= 1 / 6; // then it doesn't start at zero
  let from = low >= 0 ? (close ? low - whole / 2 : 0) : low - (high <= 0 && !close ? -low : whole) / 20;
  let to = high <= 0 ? (close ? high + whole / 2 : 0) : high + (low >= 0 && !close ? high : whole) / 20;
  if (min !== undefined) from = min;
  if (max !== undefined) to = max;
  if (to <= from) [from, to] = min !== undefined ? [from, from + (Math.abs(from) || 1)] : [to - (Math.abs(to) || 1), to];
  const made = (step: number): Scale => {
    const start = min ?? exact(Math.floor(exact(from / step)) * step);
    return { low: start, high: max ?? exact(start + Math.ceil(exact((to - start) / step)) * step), step };
  };
  if (unit && unit > 0 && (to - from) / unit < 200) return made(unit);
  for (let power = Math.floor(Math.log10((to - from) / Math.max(1, most))); ; power++) {
    for (const part of [1, 2, 5]) {
      const scale = made(exact(part * 10 ** power));
      if ((scale.high - scale.low) / scale.step <= Math.max(1, most) + 1e-6 || part * 10 ** power > (to - from) * 10) return scale;
    }
  }
}
const clamped = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
export function ticksOf({ low, high, step, log }: Scale) {
  const ticks: number[] = [];
  if (log) for (let value = low; value <= high * 1.000001 && ticks.length < 200; value *= log) ticks.push(exact(value));
  else for (let i = 0; low + i * step <= high + step / 1e6 && i < 1000; i++) ticks.push(exact(low + i * step) || 0);
  return ticks;
}
/** How far along the scale a value is, from 0 to 1. */
export const shareOf = ({ low, high, log }: Scale, value: number) => (log ? Math.log(Math.max(value, 1e-300) / low) / Math.log(high / low) : (value - low) / (high - low));

// Dates are days, as in Excel
export type Unit = "days" | "months" | "years";
const DAY = 864e5;
const start = (since1904: boolean) => (since1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30));
/** The smallest unit that tells the dates apart. */
export function unitOf(dates: number[]): Unit {
  const sorted = [...new Set(dates.map(Math.floor))].sort((a, b) => a - b);
  const least = Math.min(...sorted.slice(1).map((date, i) => date - sorted[i]));
  return least >= 365 && least < Infinity ? "years" : least >= 28 && least < Infinity ? "months" : "days";
}
export function placeOf(date: number, unit: Unit, since1904: boolean) {
  if (unit === "days") return Math.floor(date);
  const day = new Date(start(since1904) + date * DAY);
  return unit === "years" ? day.getUTCFullYear() : day.getUTCFullYear() * 12 + day.getUTCMonth();
}
export const dateAt = (place: number, unit: Unit, since1904: boolean) => (unit === "days" ? place : (Date.UTC(...(unit === "years" ? [place, 0] as const : [Math.floor(place / 12), place % 12] as const)) - start(since1904)) / DAY);
/** The places from `first` to `last` that are `every` so many units apart. */
export function stepsOf(first: number, last: number, unit: Unit, every: number, of: Unit, since1904: boolean) {
  const places: number[] = [];
  const months = { days: 0, months: 1, years: 12 }[of] * every;
  const day = new Date(start(since1904) + dateAt(first, unit, since1904) * DAY);
  for (let i = 0; places.length < 1000; i++) {
    const place = unit === "days" && months ? Math.round((Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + months * i, day.getUTCDate()) - start(since1904)) / DAY) : first + i * Math.max(1, unit === "months" && of === "years" ? every * 12 : every);
    if (!(place <= last)) break;
    places.push(place);
  }
  return places;
}

// Lines
const n = (value: number) => String(Math.round(value * 100) / 100);
export const lineOf = (points: Point[]) => points.map(([x, y], i) => `${i ? "L" : "M"}${n(x)} ${n(y)}`).join("");
/** A curve through all points. */
export const curveOf = (points: Point[]) =>
  points.map(([x, y], i) => {
    if (!i) return `M${n(x)} ${n(y)}`;
    const [before, from, next] = [points[Math.max(0, i - 2)], points[i - 1], points[Math.min(points.length - 1, i + 1)]];
    return `C${[from[0] + (x - before[0]) / 6, from[1] + (y - before[1]) / 6, x - (next[0] - from[0]) / 6, y - (next[1] - from[1]) / 6, x, y].map(n).join(" ")}`;
  }).join("");
/** The same curve as many short lines. */
const flat = (points: Point[]) =>
  points.flatMap(([x, y], i): Point[] => {
    if (!i) return [[x, y]];
    const [before, from, next] = [points[Math.max(0, i - 2)], points[i - 1], points[Math.min(points.length - 1, i + 1)]];
    const at = (t: number, axis: 0 | 1) => {
      const [a, d] = [from[axis], axis ? y : x];
      const [b, c] = [a + (d - before[axis]) / 6, d - (next[axis] - a) / 6];
      return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
    };
    return Array.from({ length: 12 }, (_, k) => [at((k + 1) / 12, 0), at((k + 1) / 12, 1)]);
  });
/** The path of a line, without what's outside a box. */
export function lineIn(points: Point[], box: { x: number; y: number; w: number; h: number }, smooth: boolean) {
  const [left, top, right, bottom] = [box.x, box.y, box.x + box.w, box.y + box.h];
  if (points.every(([x, y]) => x > left - 0.5 && x < right + 0.5 && y > top - 0.5 && y < bottom + 0.5)) return smooth && points.length > 2 ? curveOf(points) : lineOf(points);
  const all = smooth ? flat(points) : points;
  return all.slice(1).map(([x, y], i) => {
    const [a, b] = all[i];
    let [from, to] = [0, 1];
    for (const [way, room] of [[a - x, a - left], [x - a, right - a], [b - y, b - top], [y - b, bottom - b]]) {
      if (!way && room < 0) return "";
      if (way < 0) from = Math.max(from, room / way);
      else if (way > 0) to = Math.min(to, room / way);
    }
    return from < to ? lineOf([[a + from * (x - a), b + from * (y - b)], [a + to * (x - a), b + to * (y - b)]]) : "";
  }).join("");
}

// Trends
export type Trend = { at: (x: number) => number; /** How the line is worked out, with "x" in it. */ equation: string; /** How well it fits, up to 1. */ square: number };
/** The line that fits points best: `linear`, `poly`, `exp`, `log` or `power`. `through`: where it has to cross the upright axis. */
export function trendOf(points: Point[], kind: string, order: number, through?: number): Trend | undefined {
  const [inX, inY] = [/^(log|power)$/.test(kind), /^(exp|power)$/.test(kind)];
  const used = points.filter(([x, y]) => (!inX || x > 0) && (!inY || y > 0)).map(([x, y]): Point => [inX ? Math.log(x) : x, inY ? Math.log(y) : y]);
  const degree = kind === "poly" ? clamped(Math.round(order) || 2, 2, 6) : 1;
  if (new Set(used.map(([x]) => x)).size <= degree) return undefined;
  const fixed = through === undefined || inX ? undefined : inY ? Math.log(through) : through;
  // Around the middle, because large numbers such as dates lose too much when they're multiplied.
  const middle = fixed === undefined ? used.reduce((sum, [x]) => sum + x, 0) / used.length : 0;
  const wide = Math.max(...used.map(([x]) => Math.abs(x - middle))) || 1;
  const powers = Array.from({ length: degree + 1 }, (_, i) => i).filter((i) => i || fixed === undefined);
  const rows = powers.map((row) => [...powers.map((col) => used.reduce((sum, [x]) => sum + ((x - middle) / wide) ** (row + col), 0)), used.reduce((sum, [x, y]) => sum + (y - (fixed ?? 0)) * ((x - middle) / wide) ** row, 0)]);
  for (let i = 0; i < rows.length; i++) {
    const best = rows.slice(i).reduce((most, row, k) => (Math.abs(row[i]) > Math.abs(rows[most][i]) ? i + k : most), i);
    [rows[i], rows[best]] = [rows[best], rows[i]];
    if (Math.abs(rows[i][i]) < 1e-12) return undefined;
    for (const [k, row] of rows.entries()) if (k !== i) for (let c = rows.length, by = row[i] / rows[i][i]; c >= i; c--) row[c] -= by * rows[i][c];
  }
  const parts = rows.map((row, i) => row[rows.length] / row[i]);
  if (fixed !== undefined) parts.unshift(fixed);
  const line = (x: number) => parts.reduceRight((sum, part) => (sum * (x - middle)) / wide + part, 0);
  const at = (x: number) => ((y) => (inY ? Math.exp(y) : y))(line(inX ? Math.log(x) : x));
  // The same line as powers of x itself
  const plain = parts.reduceRight<number[]>((sum, part) => sum.reduce((next, value, i) => ((next[i + 1] += value / wide), (next[i] -= (value * middle) / wide), next), [part, ...sum.map(() => 0)]), []).slice(0, degree + 1);
  const mean = used.reduce((sum, [, y]) => sum + y, 0) / used.length;
  const square = 1 - used.reduce((sum, [x, y]) => sum + (y - line(x)) ** 2, 0) / (used.reduce((sum, [, y]) => sum + (y - mean) ** 2, 0) || 1);
  const say = (value: number) => (Math.abs(value) >= 1e5 || (value && Math.abs(value) < 1e-4) ? value.toExponential(0).replace("e", "E") : String(Number(value.toFixed(Math.abs(value) < 0.01 ? 6 : 4))));
  const [first, second = 0] = plain;
  const plus = (value: number) => (value < 0 ? ` - ${say(-value)}` : ` + ${say(value)}`);
  const RAISED = "⁰¹²³⁴⁵⁶";
  const equation =
    kind === "exp" ? `y = ${say(Math.exp(first))}e^(${say(second)}x)`
    : kind === "power" ? `y = ${say(Math.exp(first))}x^${say(second)}`
    : kind === "log" ? `y = ${say(second)}ln(x)${plus(first)}`
    : `y = ${plain.map((value, i) => ({ value, i })).reverse().filter(({ value, i }) => i || value).map(({ value, i }, k) => `${k ? plus(value) : say(value)}${i ? "x" : ""}${i > 1 ? RAISED[i] : ""}`).join("")}`;
  return { at, equation, square };
}
