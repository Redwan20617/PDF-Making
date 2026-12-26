/** Distances from the edges of a page: top, right, bottom, left. */
export type Margins = [top: number, right: number, bottom: number, left: number];
export const LEAST = 20; // points that must be left of a page, both ways

export type Pull = "move" | "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw";

/** Moves the frame on a page, or one of its sides or corners, without leaving the page. */
export function pulled([top, right, bottom, left]: Margins, by: Pull, dx: number, dy: number, [width, height]: [number, number]): Margins {
  const within = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
  if (by === "move") {
    const [x, y] = [within(dx, -left, right), within(dy, -top, bottom)];
    return [top + y, right - x, bottom - y, left + x];
  }
  return [
    by.includes("n") ? within(top + dy, 0, height - bottom - LEAST) : top,
    by.includes("e") ? within(right - dx, 0, width - left - LEAST) : right,
    by.includes("s") ? within(bottom - dy, 0, height - top - LEAST) : bottom,
    by.includes("w") ? within(left + dx, 0, width - right - LEAST) : left,
  ];
}

/** The empty space around what's on a page, in parts of its size. Nothing for an empty page. */
export function emptyMargins({ data, width, height }: Pick<ImageData, "data" | "width" | "height">): Margins | undefined {
  const light = new Uint8Array(width * height);
  const seen = new Uint32Array(256);
  for (let i = 0; i < light.length; i++) seen[(light[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10)]++;
  const paper = seen.indexOf(Math.max(...seen)); // a scan isn't pure white
  const rows = new Uint32Array(height);
  const columns = new Uint32Array(width);
  light.forEach((one, i) => {
    if (Math.abs(one - paper) < 32) return;
    rows[Math.floor(i / width)]++;
    columns[i % width]++;
  });
  const inked = (count: number) => count > 2; // less is dust on a scan
  const [top, left] = [rows.findIndex(inked), columns.findIndex(inked)];
  if (top < 0 || left < 0) return undefined;
  return [top / height, 1 - (columns.findLastIndex(inked) + 1) / width, 1 - (rows.findLastIndex(inked) + 1) / height, left / width];
}
