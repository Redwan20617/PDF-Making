import { smooth, type Point } from "./editor";
import { PdfError } from "./pdf/error";
import { textPicture } from "./picture";
import { even } from "./scan-picture";

/** Handwriting for a typed name. Galada has the Bangla letters that the others lack. */
export const HANDS = ["Dancing Script", "Great Vibes", "Caveat", "Galada"].map((name) => ({ name, families: `"${name}", "Galada", cursive` }));

const pngFile = (blob: Blob) => new File([blob], "signature.png", { type: "image/png" });

/** Cuts off everything around the ink, and saves the rest. */
async function trimmed(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 40) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  if (right < 0) throw new PdfError("No ink was found in this picture. Use a dark pen on white paper, in good light.");
  const result = document.createElement("canvas");
  [result.width, result.height] = [right - left + 1, bottom - top + 1];
  result.getContext("2d")!.drawImage(canvas, -left, -top);
  const blob = await new Promise<Blob | null>((resolve) => result.toBlob(resolve));
  if (!blob) throw new Error("The picture couldn't be made.");
  return pngFile(blob);
}

export function strokePath(points: Point[]) {
  const { start, curves } = smooth(points);
  return `M${start.join(" ")}${curves.length ? curves.map((curve) => `C${curve.flat().join(" ")}`).join("") : "h0.01"}`; // a dot
}

/** Strokes on a pad of this size, drawn large enough to stay sharp in print. */
export function drawnSignature(strokes: Point[][], [width, height]: [number, number], thick: number, color: string) {
  const canvas = document.createElement("canvas");
  const scale = 1600 / width;
  [canvas.width, canvas.height] = [1600, Math.round(height * scale)];
  const context = canvas.getContext("2d")!;
  context.scale(scale, scale);
  Object.assign(context, { strokeStyle: color, lineWidth: thick, lineCap: "round", lineJoin: "round" });
  for (const stroke of strokes) context.stroke(new Path2D(strokePath(stroke)));
  return trimmed(canvas);
}

export async function typedSignature(name: string, families: string, color: string) {
  const { png } = await textPicture(name, 200, color, "400", families);
  return pngFile(new Blob([png as Uint8Array<ArrayBuffer>]));
}

/** A picture of a signature. `clear` makes the paper around the ink see-through, also where a shadow falls on it. */
export async function photoSignature(file: File, clear: boolean) {
  const picture = await createImageBitmap(file).catch(() => {
    throw new PdfError(`${file.name} isn't a picture that can be opened.`);
  });
  const scale = Math.min(1, 1600 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [picture.width, picture.height].map((side) => Math.max(1, Math.round(side * scale)));
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data, width, height } = image;
  const already = data.some((value, i) => i % 4 === 3 && value < 200); // it has no paper
  if (clear && !already) {
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    const { data: flat } = even({ data: gray, width, height }); // white paper everywhere
    for (let i = 0; i < flat.length; i++) {
      const ink = Math.min(1, Math.max(0, (225 - flat[i]) / 100));
      data[i * 4 + 3] = ink * 255;
      // At the edge of a stroke, the camera mixed the ink with the paper.
      if (ink) for (let part = 0; part < 3; part++) data[i * 4 + part] = Math.max(0, 255 - (255 - data[i * 4 + part]) / Math.max(0.35, ink));
    }
    context.putImageData(image, 0, 0);
  }
  return trimmed(canvas);
}
