/** A picture in shades of gray, 0 for black. */
export type Gray = { data: Uint8Array; width: number; height: number };

/** Each square of `by` points as one, with their middle shade. */
function reduced({ data, width, height }: Gray, by: number): Gray {
  const [w, h] = [Math.ceil(width / by), Math.ceil(height / by)];
  const small = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sums = new Float64Array(w);
    const [top, bottom] = [y * by, Math.min(height, (y + 1) * by)];
    for (let row = top; row < bottom; row++) for (let x = 0; x < width; x++) sums[Math.floor(x / by)] += data[row * width + x];
    for (let x = 0; x < w; x++) small[y * w + x] = Math.round(sums[x] / ((bottom - top) * (Math.min(width, (x + 1) * by) - x * by)));
  }
  return { data: small, width: w, height: h };
}

/** Replaces each point by what `mix` makes of its neighbors, first along the rows and then along the columns. */
function filter(values: Float32Array, width: number, height: number, mix: (get: (away: number) => number) => number) {
  for (const [step, count, other, lines] of [[1, width, width, height], [width, height, 1, width]]) {
    const before = values.slice();
    for (let line = 0; line < lines; line++) for (let i = 0; i < count; i++) values[line * other + i * step] = mix((away) => before[line * other + Math.min(count - 1, Math.max(0, i + away)) * step]);
  }
}

const WEIGHTS = Array.from({ length: 25 }, (_, i) => Math.exp(-((i - 12) ** 2) / 32));
const ALL = WEIGHTS.reduce((sum, weight) => sum + weight);

/** Makes the paper white everywhere. Shadows, colored paper and gray scans can otherwise hide a whole page of text. */
export function even(picture: Gray): Gray {
  const { data, width, height } = picture;
  const { data: small, width: w, height: h } = reduced(picture, 8);
  const paper = Float32Array.from(small);
  filter(paper, w, h, (get) => Math.max(get(-3), get(-2), get(-1), get(0), get(1), get(2), get(3)));
  filter(paper, w, h, (get) => WEIGHTS.reduce((sum, weight, i) => sum + weight * get(i - 12), 0) / ALL);
  const result = new Uint8Array(data.length);
  const row = new Float32Array(w);
  for (let y = 0; y < height; y++) {
    const at = Math.min(h - 1, Math.max(0, (y + 0.5) / 8 - 0.5));
    const [above, part] = [Math.floor(at), at % 1];
    const below = Math.min(h - 1, above + 1);
    for (let x = 0; x < w; x++) row[x] = paper[above * w + x] * (1 - part) + paper[below * w + x] * part;
    for (let x = 0; x < width; x++) {
      const at = Math.min(w - 1, Math.max(0, (x + 0.5) / 8 - 0.5));
      const left = Math.floor(at);
      const white = row[left] + (row[Math.min(w - 1, left + 1)] - row[left]) * (at - left);
      result[y * width + x] = Math.min(255, (data[y * width + x] * 255) / Math.max(1, white));
    }
  }
  return { data: result, width, height };
}

/** Where a point of a turned picture was before. Both are measured from the top left corner. */
export function before(angle: number, from: Omit<Gray, "data">, to: Omit<Gray, "data">, x: number, y: number): [number, number] {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  [x, y] = [x - to.width / 2, y - to.height / 2];
  return [cos * x - sin * y + from.width / 2, sin * x + cos * y + from.height / 2];
}

/** The picture turned to the left, in degrees. It grows so that nothing is cut off, and the new corners are white. */
export function turned(picture: Gray, angle: number): Gray {
  if (!angle) return picture;
  const { data, width, height } = picture;
  const [cos, sin] = [Math.abs(Math.cos((angle * Math.PI) / 180)), Math.abs(Math.sin((angle * Math.PI) / 180))];
  const size = { width: Math.round(width * cos + height * sin), height: Math.round(width * sin + height * cos) };
  const result = new Uint8Array(size.width * size.height).fill(255);
  const shade = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 255 : data[y * width + x]);
  const [start, next] = [before(angle, picture, size, 0, 0), before(angle, picture, size, 1, 0)];
  const [across, down] = [next[0] - start[0], next[1] - start[1]]; // one point to the right
  for (let y = 0; y < size.height; y++) {
    let [u, v] = before(angle, picture, size, 0.5, y + 0.5);
    [u, v] = [u - 0.5, v - 0.5];
    for (let x = 0; x < size.width; x++, u += across, v += down) {
      const [left, top] = [Math.floor(u), Math.floor(v)];
      if (left < -1 || top < -1 || left >= width || top >= height) continue;
      const [a, b] = [u - left, v - top];
      const at = top * width + left;
      const inside = left >= 0 && top >= 0 && left + 1 < width && top + 1 < height;
      const above = inside ? data[at] * (1 - a) + data[at + 1] * a : shade(left, top) * (1 - a) + shade(left + 1, top) * a;
      const below = inside ? data[at + width] * (1 - a) + data[at + width + 1] * a : shade(left, top + 1) * (1 - a) + shade(left + 1, top + 1) * a;
      result[y * size.width + x] = above * (1 - b) + below * b + 0.5;
    }
  }
  return { data: result, ...size };
}

/** How far to turn a crooked page to the left to make it upright, and whether its lines run up and down. Bangla that's tilted by two degrees is read badly. */
export function tiltOf(picture: Gray) {
  let small = reduced(picture, Math.max(1, Math.round(Math.max(picture.width, picture.height) / 750)));
  small.data.forEach((value, i) => (small.data[i] = value > 235 ? 0 : 255 - value)); // blank paper costs no time
  const { width, height, data } = small;
  const dark = (from: number, step: number, to: number, count: number) => {
    let sum = 0;
    for (let line = 0; line < 3; line++) for (let i = 0; i < count; i++) sum += data[from + line * step + i * to];
    return sum / count / 3 > 100;
  };
  if (dark(0, width, 1, width) || dark((height - 3) * width, width, 1, width) || dark(0, 1, width, height) || dark(width - 3, 1, width, height)) {
    const cut = Math.round(0.08 * Math.min(width, height)); // the dark edge that a copier adds isn't as crooked as the text
    const [w, h] = [width - 2 * cut, height - 2 * cut];
    small = { data: Uint8Array.from({ length: w * h }, (_, i) => data[(Math.floor(i / w) + cut) * width + cut + (i % w)]), width: w, height: h };
  }

  /** How much rows and columns of the turned picture differ from the next one: most when lines of text run along them. */
  const known = new Map<number, [number, number]>();
  const stripes = (angle: number) => {
    const key = Math.round(angle * 100);
    if (known.has(key)) return known.get(key)!;
    const { data, width, height } = small;
    const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
    const reach = Math.ceil(Math.hypot(width, height) / 2) + 2;
    const [rows, columns] = [new Float64Array(reach * 2), new Float64Array(reach * 2)];
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const shade = data[i];
        if (!shade) continue;
        const [across, down] = [x - width / 2, y - height / 2];
        const [column, row] = [cos * across + sin * down + reach, cos * down - sin * across + reach];
        const [left, top] = [Math.floor(column), Math.floor(row)];
        columns[left] += shade * (left + 1 - column);
        columns[left + 1] += shade * (column - left);
        rows[top] += shade * (top + 1 - row);
        rows[top + 1] += shade * (row - top);
      }
    }
    const sum = (list: Float64Array, along: number) => list.reduce((sum, value, i) => sum + (i ? ((value - list[i - 1]) / along) ** 2 : 0), 0);
    known.set(key, [sum(rows, width), sum(columns, height)]);
    return known.get(key)!;
  };
  const best = (angles: number[]) => angles.reduce((a, b) => (Math.max(...stripes(b)) > Math.max(...stripes(a)) ? b : a));
  let tilt = best(Array.from({ length: 21 }, (_, i) => i - 10));
  for (const step of [0.5, 0.25, 0.1]) tilt = best([tilt, tilt - step, tilt + step]);
  const [rows, columns] = stripes(tilt);
  return { tilt, sideways: columns > rows };
}
