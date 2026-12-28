import { PdfError } from "./pdf/error";

/** A text in the letters it was stored with. Without a hint that's UTF-8, or the one older files from Windows use. */
function decode(bytes: Uint8Array, hint?: string) {
  try {
    return new TextDecoder(hint || "utf-8", { fatal: !hint }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
const plainBytes = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

/** The HTML of a saved web page. A page saved as one file (MHTML) gets its pictures and styles put where they belong. */
export async function openWebPage(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const start = new TextDecoder("windows-1252").decode(bytes.subarray(0, 4096));
  if (/^(from|mime-version|snapshot-content-location|content-type|date|subject):/im.test(start) && /multipart\/related/i.test(start)) return openArchive(bytes);
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : undefined;
  if (!wide && bytes.subarray(0, 1000).includes(0)) throw new PdfError("This isn't a web page.");
  const html = decode(bytes, wide ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1]);
  if (!/<[a-z!][^>]*>/i.test(html)) throw new PdfError("This isn't a web page.");
  return html;
}

type Part = { type: string; letters?: string; place: string; id: string; bytes: Uint8Array };

function openArchive(bytes: Uint8Array) {
  const all = new TextDecoder("windows-1252").decode(bytes).replace(/\r\n/g, "\n");
  const border = /boundary="?([^"\n;]+)"?/i.exec(all)?.[1];
  const parts = (border ? all.split(`\n--${border}`).slice(1, -1) : []).map((part): Part => {
    const end = part.indexOf("\n\n");
    const head = part.slice(0, end).replace(/\n[ \t]+/g, " ");
    const body = part.slice(end + 2);
    const said = (name: string) => new RegExp(`^${name}:\\s*(.*)$`, "im").exec(head)?.[1].trim() ?? "";
    const type = said("content-type");
    const how = said("content-transfer-encoding").toLowerCase();
    return {
      type: type.split(";")[0].toLowerCase(),
      letters: /charset="?([\w-]+)/i.exec(type)?.[1],
      place: said("content-location"),
      id: said("content-id").replace(/^<|>$/g, ""),
      bytes: how === "base64" ? plainBytes(atob(body.replace(/[^A-Za-z\d+/=]/g, ""))) : plainBytes(how === "quoted-printable" ? body.replace(/=\n/g, "").replace(/=([\dA-F]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16))) : body),
    };
  });
  const main = parts.find(({ type }) => type === "text/html" || type === "application/xhtml+xml");
  if (!main) throw new PdfError("There's no web page in this file.");

  const known = new Map(parts.flatMap((part) => [[part.place, part], [`cid:${part.id}`, part]] as const));
  const find = (address: string, base: string) => known.get(address) ?? (URL.canParse(address, base) ? known.get(new URL(address, base).href) : undefined);
  const inside = new Map<Part, string>();
  const asData = (part: Part) => {
    if (!inside.has(part)) inside.set(part, `data:${part.type};base64,${btoa(Array.from(part.bytes, (byte) => String.fromCharCode(byte)).join(""))}`);
    return inside.get(part)!;
  };
  const withPictures = (css: string, base: string) =>
    css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (whole, _, address: string) => {
      const part = find(address, base);
      return part?.type.startsWith("image/") ? `url("${asData(part)}")` : whole;
    });
  const styles = (part: Part, seen: Part[] = []): string =>
    withPictures(
      decode(part.bytes, part.letters).replace(/@import\s+(?:url\()?["']?([^"');]+)["']?\)?([^;]*);/g, (_, address: string, media: string) => {
        const other = find(address, part.place);
        return !other || seen.includes(other) ? "" : media.trim() ? `@media ${media}{${styles(other, [...seen, part])}}` : styles(other, [...seen, part]);
      }),
      part.place,
    );

  const page = new DOMParser().parseFromString(decode(main.bytes, main.letters), "text/html");
  for (const link of page.querySelectorAll<HTMLLinkElement>("link[rel~=stylesheet]")) {
    const part = find(link.getAttribute("href") ?? "", main.place);
    if (!part) continue;
    const style = page.createElement("style");
    style.media = link.media;
    style.textContent = styles(part);
    link.replaceWith(style);
  }
  for (const style of page.querySelectorAll("style")) style.textContent = withPictures(style.textContent ?? "", main.place);
  for (const one of page.querySelectorAll("[style*='url(']")) one.setAttribute("style", withPictures(one.getAttribute("style")!, main.place));
  for (const image of page.querySelectorAll("img")) {
    const part = find(image.getAttribute("src") ?? "", main.place);
    if (part) image.setAttribute("src", asData(part));
  }
  return `${page.compatMode === "CSS1Compat" ? "<!doctype html>" : ""}${page.documentElement.outerHTML}`;
}
