const toPng = async (canvas: HTMLCanvasElement) => {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  if (!blob) throw new Error("The picture couldn't be made.");
  return new Uint8Array(await blob.arrayBuffer());
};

/**
 * Draws text as a picture with a clear background. The browser shapes the letters, so Bangla conjuncts and other
 * scripts come out right, which the PDF library can't do. `descent` is how far the picture reaches below the baseline.
 */
export async function textPicture(text: string, pixels: number, color = "#000000", style = "600", families = getComputedStyle(document.body).fontFamily) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = `${style} ${pixels}px ${families}`;
  // One at a time: a fallback font that this device doesn't have must not stop the others from loading.
  await Promise.allSettled(families.split(",").map((family) => document.fonts.load(`${style} ${pixels}px ${family}`, text)));
  context.font = font;
  const size = context.measureText(text);
  const ascent = Math.ceil(Math.max(size.fontBoundingBoxAscent, size.actualBoundingBoxAscent));
  const descent = Math.ceil(Math.max(size.fontBoundingBoxDescent, size.actualBoundingBoxDescent));
  const left = Math.ceil(Math.max(0, size.actualBoundingBoxLeft));
  canvas.width = left + Math.ceil(Math.max(size.width, size.actualBoundingBoxRight));
  canvas.height = ascent + descent;
  context.font = font; // resizing a canvas resets it
  context.fillStyle = color;
  context.fillText(text, left, ascent);
  return { png: await toPng(canvas), width: canvas.width, height: canvas.height, descent };
}

/** Any image the browser can open, as a PNG no larger than a watermark needs. */
export async function imageAsPng(file: Blob) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return toPng(canvas);
}
