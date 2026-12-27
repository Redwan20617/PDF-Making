// Browsers only write JPGs in red, green and blue. This writes one with shades of gray alone, or with the four inks of a printer, as the JPEG standard (ITU T.81) describes.
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45,
  38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
/** How finely each part of a block is stored at quality 50: the standard's own table. In zigzag order, like all tables in a file. */
const HALF = [16, 11, 12, 14, 12, 10, 16, 14, 13, 14, 18, 17, 16, 19, 24, 40, 26, 24, 22, 22, 24, 49, 35, 37, 29, 40, 58, 51, 61, 60, 57, 51, 56, 55, 64, 72, 92, 78, 64, 68, 87, 69, 55, 56, 80, 109, 81, 87, 95, 98, 103, 104, 103, 62, 77, 113, 121, 112, 100, 120, 92, 101, 103, 99];
/** The same for any quality from 1 to 99, with the sums that most programs use. */
export const stepsAt = (quality: number) => HALF.map((step) => Math.min(255, Math.max(1, Math.floor((step * (quality < 50 ? 5000 / quality : 200 - 2 * quality) + 50) / 100))));

const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** The standard's code tables: how many codes there are of each length, from 1 bit up, and what they stand for. */
const DC = { counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], values: run(0, 11) };
const AC = {
  counts: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125],
  values: [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
    0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, ...run(0x16, 0x1a), ...run(0x25, 0x2a), ...run(0x34, 0x3a), ...[4, 5, 6, 7, 8].flatMap((row) => run(row * 16 + 3, row * 16 + 10)),
    ...run(0x92, 0x9a), ...run(0xa2, 0xaa), ...run(0xb2, 0xba), ...run(0xc2, 0xca), ...run(0xd2, 0xda), ...run(0xe1, 0xea), ...run(0xf1, 0xfa),
  ],
};
function codesOf({ counts, values }: typeof DC) {
  const codes: [code: number, length: number][] = [];
  let [code, at] = [0, 0];
  counts.forEach((count, i) => {
    for (let n = 0; n < count; n++) codes[values[at++]] = [code++, i + 1];
    code <<= 1;
  });
  return codes;
}

/** Row u, column x: how much of wave u is in point x. */
const WAVES = Float32Array.from({ length: 64 }, (_, i) => Math.cos(((2 * (i & 7) + 1) * (i >> 3) * Math.PI) / 16) * (i >> 3 ? 0.5 : Math.SQRT1_2 / 2));

/** The first table of a JPG, which is the one for its light and dark. Stored with the same steps, a picture loses nothing more. */
export function stepsOf(jpeg: Uint8Array) {
  for (let at = 2; at + 4 < jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda; at += 2 + ((jpeg[at + 2] << 8) | jpeg[at + 3])) {
    if (jpeg[at + 1] !== 0xdb) continue;
    const wide = jpeg[at + 4] >> 4;
    return ZIGZAG.map((_, i) => Math.min(255, wide ? (jpeg[at + 5 + i * 2] << 8) | jpeg[at + 6 + i * 2] : jpeg[at + 5 + i]) || 1);
  }
}

/** `planes`: one for gray, or four for inks. Each has one byte for each point of the picture. */
export function jpegOf(planes: Uint8Array[], width: number, height: number, steps = stepsAt(90)) {
  let out = new Uint8Array(4096 + (width * height * planes.length >> 2));
  let size = 0;
  const put = (...bytes: number[]) => {
    if (size + bytes.length > out.length) {
      const larger = new Uint8Array(out.length * 2);
      larger.set(out);
      out = larger;
    }
    for (const byte of bytes) out[size++] = byte;
  };
  const part = (marker: number, bytes: number[]) => put(0xff, marker, (bytes.length + 2) >> 8, (bytes.length + 2) & 255, ...bytes);
  put(0xff, 0xd8);
  if (planes.length === 1) part(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]); // JFIF, which has no inks
  part(0xdb, [0, ...steps]);
  part(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, planes.length, ...planes.flatMap((_, i) => [i + 1, 0x11, 0])]);
  part(0xc4, [0, ...DC.counts, ...DC.values, 0x10, ...AC.counts, ...AC.values]);
  part(0xda, [planes.length, ...planes.flatMap((_, i) => [i + 1, 0]), 0, 63, 0]);

  const [dc, ac] = [codesOf(DC), codesOf(AC)];
  let [bits, held] = [0, 0];
  const write = (value: number, length: number) => {
    bits = (bits << length) | value;
    for (held += length; held >= 8; held -= 8) {
      const byte = (bits >> (held - 8)) & 255;
      if (byte === 255) put(255, 0);
      else put(byte);
    }
    bits &= (1 << held) - 1;
  };
  const writeNumber = (codes: typeof dc, zeros: number, value: number) => {
    const length = 32 - Math.clz32(Math.abs(value));
    write(...codes[zeros * 16 + length]);
    if (length) write(value < 0 ? value + (1 << length) - 1 : value, length);
  };

  const [half, block] = [new Float32Array(64), new Int32Array(64)];
  const last = planes.map(() => 0);
  for (let top = 0; top < height; top += 8) {
    for (let left = 0; left < width; left += 8) for (const [plane, pixels] of planes.entries()) {
      for (let y = 0; y < 8; y++) {
        const row = Math.min(top + y, height - 1) * width;
        for (let u = 0; u < 8; u++) {
          let sum = 0;
          for (let x = 0; x < 8; x++) sum += (pixels[row + Math.min(left + x, width - 1)] - 128) * WAVES[u * 8 + x];
          half[y * 8 + u] = sum;
        }
      }
      let end = 0;
      for (let i = 0; i < 64; i++) {
        const at = ZIGZAG[i];
        let sum = 0;
        for (let y = 0; y < 8; y++) sum += half[y * 8 + (at & 7)] * WAVES[(at & 56) + y];
        block[i] = Math.round(sum / steps[i]);
        if (block[i]) end = i;
      }
      writeNumber(dc, 0, block[0] - last[plane]);
      last[plane] = block[0];
      let zeros = 0;
      for (let i = 1; i <= end; i++) {
        if (!block[i]) zeros++;
        else {
          for (; zeros > 15; zeros -= 16) write(...ac[0xf0]);
          writeNumber(ac, zeros, block[i]);
          zeros = 0;
        }
      }
      if (end < 63) write(...ac[0]);
    }
  }
  if (held) write((1 << (8 - held)) - 1, 8 - held);
  put(0xff, 0xd9);
  return out.slice(0, size);
}
